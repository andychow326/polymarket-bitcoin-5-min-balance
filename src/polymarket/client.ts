import { BotConfig } from "../config.js";
import { Logger } from "../log.js";
import { OpenOrder, PlaceOrderInput } from "../types.js";

interface GammaMarket {
  id?: string | number;
  conditionId?: string;
  question?: string;
  title?: string;
  outcomes?: string[] | string;
  clobTokenIds?: string[] | string;
  active?: boolean;
  closed?: boolean;
  archived?: boolean;
  startDate?: string;
  endDate?: string;
  enableOrderBook?: boolean;
}

interface PlaceOrderResult {
  orderId: string;
}

export class PolymarketClient {
  constructor(
    private readonly config: BotConfig,
    private readonly logger: Logger
  ) {}

  async fetchCandidateMarkets(): Promise<GammaMarket[]> {
    const url = new URL("/markets", this.config.gammaBaseUrl);
    url.searchParams.set("limit", "500");
    const response = await fetch(url, { headers: this.baseHeaders() });
    await this.ensureOk(response, "fetchCandidateMarkets");
    const json = (await response.json()) as unknown;
    if (!Array.isArray(json)) {
      throw new Error("Gamma markets response is not an array");
    }
    return json as GammaMarket[];
  }

  async fetchOpenOrders(): Promise<OpenOrder[]> {
    const url = new URL("/data/orders", this.config.clobBaseUrl);
    url.searchParams.set("user", this.config.polyAddress);
    url.searchParams.set("status", "OPEN");
    const response = await fetch(url, { headers: this.baseHeaders() });
    await this.ensureOk(response, "fetchOpenOrders");
    const json = (await response.json()) as unknown;
    const ordersRaw = this.readOpenOrdersArray(json);
    return ordersRaw.map((entry) => this.toOpenOrder(entry)).filter(Boolean) as OpenOrder[];
  }

  async placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
    if (this.config.dryRun) {
      this.logger.info("dry-run place order", input as unknown as Record<string, unknown>);
      return { orderId: `dry-${input.clientOrderId}` };
    }
    const url = new URL("/order", this.config.clobBaseUrl);
    const body = {
      token_id: input.tokenId,
      side: input.side,
      price: input.price,
      size: input.size,
      order_type: "GTC",
      client_order_id: input.clientOrderId
    };
    const response = await fetch(url, {
      method: "POST",
      headers: this.jsonHeaders(),
      body: JSON.stringify(body)
    });
    await this.ensureOk(response, "placeOrder");
    const json = (await response.json()) as Record<string, unknown>;
    const orderId = String(json.orderId ?? json.id ?? "");
    if (!orderId) {
      throw new Error(`placeOrder response missing order id: ${JSON.stringify(json)}`);
    }
    return { orderId };
  }

  async cancelOrder(orderId: string): Promise<void> {
    if (this.config.dryRun) {
      this.logger.info("dry-run cancel order", { orderId });
      return;
    }
    const url = new URL(`/data/orders/${encodeURIComponent(orderId)}`, this.config.clobBaseUrl);
    const response = await fetch(url, {
      method: "DELETE",
      headers: this.baseHeaders()
    });
    await this.ensureOk(response, "cancelOrder");
  }

  private readOpenOrdersArray(input: unknown): unknown[] {
    if (Array.isArray(input)) {
      return input;
    }
    if (typeof input === "object" && input !== null) {
      const record = input as Record<string, unknown>;
      if (Array.isArray(record.data)) {
        return record.data;
      }
      if (Array.isArray(record.orders)) {
        return record.orders;
      }
    }
    throw new Error(`Unexpected open orders payload shape: ${JSON.stringify(input)}`);
  }

  private toOpenOrder(entry: unknown): OpenOrder | undefined {
    if (typeof entry !== "object" || entry === null) {
      return undefined;
    }
    const o = entry as Record<string, unknown>;
    const orderId = String(o.id ?? o.order_id ?? o.orderId ?? "");
    const tokenId = String(o.token_id ?? o.asset_id ?? o.tokenId ?? "");
    const price = Number(o.price);
    const size = Number(o.size ?? o.original_size ?? o.initial_size);
    const hasRemainingSize = o.remaining_size !== undefined || o.remainingSize !== undefined;
    const remaining = hasRemainingSize
      ? Number(o.remaining_size ?? o.remainingSize)
      : Number(o.size ?? o.original_size ?? o.initial_size) - Number(o.size_matched ?? 0);
    const status = String(o.status ?? "OPEN");
    if (!orderId || !tokenId || Number.isNaN(price) || Number.isNaN(size) || Number.isNaN(remaining)) {
      return undefined;
    }
    const result: OpenOrder = {
      orderId,
      tokenId,
      price,
      originalSize: size,
      remainingSize: Math.max(remaining, 0),
      status
    };
    if (o.created_at) {
      result.createdAt = String(o.created_at);
    }
    if (o.client_order_id) {
      result.clientOrderId = String(o.client_order_id);
    }
    return result;
  }

  private baseHeaders(): Record<string, string> {
    return {
      "X-API-KEY": this.config.polyApiKey,
      "X-API-SECRET": this.config.polyApiSecret,
      "X-PRIVATE-KEY": this.config.polyPrivateKey
    };
  }

  private jsonHeaders(): Record<string, string> {
    return {
      ...this.baseHeaders(),
      "content-type": "application/json"
    };
  }

  private async ensureOk(response: Response, action: string): Promise<void> {
    if (response.ok) {
      return;
    }
    const body = await response.text();
    throw new Error(`${action} failed ${response.status}: ${body}`);
  }
}

export function parseOutcomes(raw: GammaMarket): { upTokenId: string; downTokenId: string } | undefined {
  const outcomes = arrayFromPossiblySerialized(raw.outcomes);
  const tokenIds = arrayFromPossiblySerialized(raw.clobTokenIds);
  if (outcomes.length !== tokenIds.length || outcomes.length < 2) {
    return undefined;
  }
  let upTokenId: string | undefined;
  let downTokenId: string | undefined;
  for (let i = 0; i < outcomes.length; i += 1) {
    const label = String(outcomes[i] ?? "").toLowerCase();
    const tokenId = String(tokenIds[i] ?? "");
    if (!tokenId) {
      continue;
    }
    if (label === "up" || label === "yes") {
      upTokenId = tokenId;
    } else if (label === "down" || label === "no") {
      downTokenId = tokenId;
    }
  }
  if (!upTokenId || !downTokenId) {
    return undefined;
  }
  return { upTokenId, downTokenId };
}

function arrayFromPossiblySerialized(input: unknown): string[] {
  if (Array.isArray(input)) {
    return input.map((x) => String(x));
  }
  if (typeof input === "string") {
    try {
      const parsed = JSON.parse(input) as unknown;
      if (Array.isArray(parsed)) {
        return parsed.map((x) => String(x));
      }
    } catch {
      return [];
    }
  }
  return [];
}
