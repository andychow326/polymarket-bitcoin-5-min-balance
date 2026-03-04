export type SideLabel = "UP" | "DOWN";

export interface EligibleEvent {
  eventId: string;
  marketId: string;
  title: string;
  upTokenId: string;
  downTokenId: string;
  startTime?: string;
  endTime?: string;
  tradable: boolean;
}

export interface OpenOrder {
  orderId: string;
  tokenId: string;
  price: number;
  originalSize: number;
  remainingSize: number;
  status: string;
  createdAt?: string;
  clientOrderId?: string;
}

export interface Position {
  tokenId: string;
  size: number;
}

export interface RedeemablePosition {
  tokenId: string;
  conditionId: string;
  size: number;
}

export interface EventOrderState {
  event: EligibleEvent;
  up: OpenOrder[];
  down: OpenOrder[];
  upPositionSize: number;
  downPositionSize: number;
  /** True if any trade has ever been matched for the UP token of this event. */
  upTraded: boolean;
  /** True if any trade has ever been matched for the DOWN token of this event. */
  downTraded: boolean;
}

export interface PlaceOrderInput {
  tokenId: string;
  price: number;
  size: number;
  side: "BUY";
  clientOrderId: string;
}

export type ReconcileAction =
  | { type: "NOOP"; reason: string }
  | { type: "PLACE_UP"; tokenId: string; clientOrderId: string; reason: string }
  | { type: "PLACE_DOWN"; tokenId: string; clientOrderId: string; reason: string }
  | { type: "CANCEL_ORDER"; orderId: string; reason: string }
  | { type: "MERGE_POSITIONS"; conditionId: string; upTokenId: string; downTokenId: string; mergeSize: number; reason: string };

export interface HealthStatus {
  startedAt: string;
  lastSyncOkAt?: string;
  consecutiveFailures: number;
}
