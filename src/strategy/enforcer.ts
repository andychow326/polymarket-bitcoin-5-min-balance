import { BotConfig } from "../config.js";
import { Logger } from "../log.js";
import { PolymarketClient } from "../polymarket/client.js";
import { ReconcileAction } from "../types.js";

export interface EnforcementCounters {
  ordersPlacedUp: number;
  ordersPlacedDown: number;
  ordersCancelled: number;
  positionsMerged: number;
}

function sleep(ms: number): Promise<void> {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export async function enforceActions(
  actions: ReconcileAction[],
  client: PolymarketClient,
  config: BotConfig,
  logger: Logger
): Promise<EnforcementCounters> {
  const counters: EnforcementCounters = {
    ordersPlacedUp: 0,
    ordersPlacedDown: 0,
    ordersCancelled: 0,
    positionsMerged: 0,
  };
  for (const action of actions) {
    if (action.type === "NOOP") {
      continue;
    }
    if (action.type === "CANCEL_ORDER") {
      await client.cancelOrder(action.orderId);
      counters.ordersCancelled += 1;
      logger.info("order_cancelled", { orderId: action.orderId, reason: action.reason });
      await sleep(120);
      continue;
    }
    if (action.type === "MERGE_POSITIONS") {
      await client.mergePositions(action.conditionId, action.upTokenId, action.downTokenId, action.mergeSize);
      counters.positionsMerged += 1;
      logger.info("positions_merged", {
        conditionId: action.conditionId,
        mergeSize: action.mergeSize,
        reason: action.reason,
      });
      await sleep(120);
      continue;
    }
    if (action.type === "PLACE_UP" || action.type === "PLACE_DOWN") {
      const side = action.type === "PLACE_UP" ? "UP" : "DOWN";
      try {
        await client.placeOrder({
          tokenId: action.tokenId,
          price: config.orderPrice,
          size: config.orderSizeShares,
          side: "BUY",
          clientOrderId: action.clientOrderId,
        });
        if (action.type === "PLACE_UP") {
          counters.ordersPlacedUp += 1;
        } else {
          counters.ordersPlacedDown += 1;
        }
        logger.info("order_placed", {
          side,
          tokenId: action.tokenId,
          price: config.orderPrice,
          size: config.orderSizeShares,
          reason: action.reason,
        });
      } catch (err) {
        logger.error("order_place_failed", {
          side,
          tokenId: action.tokenId,
          reason: action.reason,
          error: err instanceof Error ? err.message : String(err),
        });
      }
      await sleep(120);
    }
  }
  return counters;
}
