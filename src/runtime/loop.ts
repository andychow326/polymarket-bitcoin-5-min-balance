import { BotConfig } from "../config.js";
import { Logger } from "../log.js";
import { PolymarketClient } from "../polymarket/client.js";
import { discoverBtc5MinEvents } from "../strategy/marketSelector.js";
import { enforceActions } from "../strategy/enforcer.js";
import { reconcileEventState } from "../strategy/reconciler.js";
import { EligibleEvent, HealthStatus, OpenOrder } from "../types.js";

interface LoopDeps {
  config: BotConfig;
  logger: Logger;
  client: PolymarketClient;
  health: HealthStatus;
}

function nearEqual(a: number, b: number, epsilon = 1e-6): boolean {
  return Math.abs(a - b) <= epsilon;
}

function groupOrdersByEvent(
  events: EligibleEvent[],
  orders: OpenOrder[],
  targetPrice: number,
): Map<string, { up: OpenOrder[]; down: OpenOrder[] }> {
  const byToken = new Map<string, { eventId: string; side: "UP" | "DOWN" }>();
  for (const event of events) {
    byToken.set(event.upTokenId, { eventId: event.eventId, side: "UP" });
    byToken.set(event.downTokenId, { eventId: event.eventId, side: "DOWN" });
  }
  const grouped = new Map<string, { up: OpenOrder[]; down: OpenOrder[] }>();
  for (const event of events) {
    grouped.set(event.eventId, { up: [], down: [] });
  }
  for (const order of orders) {
    const match = byToken.get(order.tokenId);
    if (!match) {
      continue;
    }
    if (!nearEqual(order.price, targetPrice)) {
      continue;
    }
    const bucket = grouped.get(match.eventId);
    if (!bucket) {
      continue;
    }
    if (match.side === "UP") {
      bucket.up.push(order);
    } else {
      bucket.down.push(order);
    }
  }
  return grouped;
}

export async function runDaemonLoop({
  config,
  logger,
  client,
  health,
}: LoopDeps): Promise<void> {
  let running = false;

  const runCycle = async (): Promise<void> => {
    if (running) {
      logger.warn("skip cycle because previous cycle still running");
      return;
    }
    running = true;
    try {
      const events = await discoverBtc5MinEvents(client, config, logger);
      logger.info("events_discovered", { events: events.length });
      const [orders, positions] = await Promise.all([
        client.fetchOpenOrders(),
        client.fetchPositions(),
      ]);
      const grouped = groupOrdersByEvent(events, orders, config.orderPrice);
      const positionsByToken = new Map<string, number>();
      for (const pos of positions) {
        positionsByToken.set(pos.tokenId, pos.size);
      }
      let ordersPlacedUp = 0;
      let ordersPlacedDown = 0;
      let ordersCancelled = 0;
      let positionsMerged = 0;

      for (const event of events) {
        const bucket = grouped.get(event.eventId) ?? { up: [], down: [] };
        const actions = reconcileEventState(
          {
            event,
            up: bucket.up,
            down: bucket.down,
            upPositionSize: positionsByToken.get(event.upTokenId) ?? 0,
            downPositionSize: positionsByToken.get(event.downTokenId) ?? 0,
          },
          config,
        );
        const counters = await enforceActions(actions, client, config, logger);
        ordersPlacedUp += counters.ordersPlacedUp;
        ordersPlacedDown += counters.ordersPlacedDown;
        ordersCancelled += counters.ordersCancelled;
        positionsMerged += counters.positionsMerged;
      }

      health.lastSyncOkAt = new Date().toISOString();
      health.consecutiveFailures = 0;
      logger.info("reconcile_cycle_complete", {
        events_scanned: events.length,
        open_orders_scanned: orders.length,
        positions_scanned: positions.length,
        orders_placed_up: ordersPlacedUp,
        orders_placed_down: ordersPlacedDown,
        orders_cancelled: ordersCancelled,
        positions_merged: positionsMerged,
      });
    } catch (error) {
      health.consecutiveFailures += 1;
      logger.error("reconcile_cycle_failed", {
        error: error instanceof Error ? error.message : String(error),
        consecutive_failures: health.consecutiveFailures,
      });
    } finally {
      running = false;
    }
  };

  await runCycle();
  setInterval(() => {
    void runCycle();
  }, config.scanIntervalSeconds * 1000);

  setInterval(() => {
    void client.sendHeartbeat();
  }, 5_000);
}
