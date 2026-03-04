import { BotConfig } from "../config.js";
import { EventOrderState, ReconcileAction } from "../types.js";

function compareByCreatedAt(a: { createdAt?: string }, b: { createdAt?: string }): number {
  const ta = a.createdAt ? Date.parse(a.createdAt) : Number.MAX_SAFE_INTEGER;
  const tb = b.createdAt ? Date.parse(b.createdAt) : Number.MAX_SAFE_INTEGER;
  return ta - tb;
}

function clientOrderId(eventId: string, side: "up" | "down"): string {
  return `btc5m:${eventId}:${side}:p40:v1`;
}

export function reconcileEventState(state: EventOrderState, config: BotConfig): ReconcileAction[] {
  const actions: ReconcileAction[] = [];
  const upOrders = [...state.up].sort(compareByCreatedAt);
  const downOrders = [...state.down].sort(compareByCreatedAt);

  if (!state.event.tradable) {
    for (const order of upOrders) {
      actions.push({ type: "CANCEL_ORDER", orderId: order.orderId, reason: "market_not_tradable" });
    }
    for (const order of downOrders) {
      actions.push({ type: "CANCEL_ORDER", orderId: order.orderId, reason: "market_not_tradable" });
    }
    if (actions.length === 0) {
      actions.push({ type: "NOOP", reason: "market_not_tradable_no_open_orders" });
    }
    return actions;
  }

  for (let i = 1; i < upOrders.length; i += 1) {
    const duplicate = upOrders[i];
    if (duplicate) {
      actions.push({ type: "CANCEL_ORDER", orderId: duplicate.orderId, reason: "duplicate_up_order" });
    }
  }
  for (let i = 1; i < downOrders.length; i += 1) {
    const duplicate = downOrders[i];
    if (duplicate) {
      actions.push({ type: "CANCEL_ORDER", orderId: duplicate.orderId, reason: "duplicate_down_order" });
    }
  }

  const mergeSize = Math.min(state.upPositionSize, state.downPositionSize);
  if (mergeSize > 0) {
    actions.push({
      type: "MERGE_POSITIONS",
      conditionId: state.event.eventId,
      upTokenId: state.event.upTokenId,
      downTokenId: state.event.downTokenId,
      mergeSize,
      reason: "complementary_positions_held",
    });
  }

  // Use the pre-merge position size: if we hold (or held) a token this cycle,
  // the side has already been entered and must not be re-ordered.
  const hasUp = upOrders.length > 0 || state.upPositionSize > 0 || state.upTraded;
  const hasDown = downOrders.length > 0 || state.downPositionSize > 0 || state.downTraded;
  if (!hasUp) {
    actions.push({
      type: "PLACE_UP",
      tokenId: state.event.upTokenId,
      clientOrderId: clientOrderId(state.event.eventId, "up"),
      reason: "missing_up_order_and_position"
    });
  }
  if (!hasDown) {
    actions.push({
      type: "PLACE_DOWN",
      tokenId: state.event.downTokenId,
      clientOrderId: clientOrderId(state.event.eventId, "down"),
      reason: "missing_down_order_and_position"
    });
  }
  if (actions.length === 0) {
    actions.push({ type: "NOOP", reason: "pair_invariant_satisfied" });
  }
  return actions;
}
