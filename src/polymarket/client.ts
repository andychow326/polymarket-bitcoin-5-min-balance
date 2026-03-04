import { Wallet, Contract, providers, utils, BigNumber } from "ethers";
import { ClobClient, SignatureType, Side } from "@polymarket/clob-client";
import type { ApiKeyCreds } from "@polymarket/clob-client";
import { BuilderConfig } from "@polymarket/builder-signing-sdk";
import { RelayClient, RelayerTxType } from "@polymarket/builder-relayer-client";
import { BotConfig } from "../config.js";
import { Logger } from "../log.js";
import {
  OpenOrder,
  PlaceOrderInput,
  Position,
  RedeemablePosition,
} from "../types.js";

export interface GammaMarket {
  id?: string | number;
  conditionId?: string;
  slug?: string;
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

export interface GammaEvent {
  id?: string;
  slug?: string;
  title?: string;
  active?: boolean;
  closed?: boolean;
  archived?: boolean;
  enableOrderBook?: boolean;
  startDate?: string;
  endDate?: string;
  markets?: GammaMarket[];
}

interface PlaceOrderResult {
  orderId: string;
}

const FIXED_POINT_DIVISOR = 1_000_000;

// Polygon mainnet contract addresses (from @polymarket/clob-client config)
const CTF_ADDRESS = "0x4D97DCd97eC945f40cF65F87097ACe5EA0476045";
const NEG_RISK_ADAPTER_ADDRESS = "0xd91E80cF2E7be2e162c6513ceD06f1dD0dA35296";
const USDC_ADDRESS = "0x2791Bca1f2de4661ED88A30C99A7a9449Aa84174";

const CTF_ABI = [
  "function mergePositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] calldata partition, uint256 amount) external",
  "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] calldata indexSets) external",
  "function balanceOf(address account, uint256 id) external view returns (uint256)",
];
const NEG_RISK_MERGE_ABI = [
  "function mergePositions(bytes32 conditionId, uint256 amount) external",
  "function balanceOf(address account, uint256 id) external view returns (uint256)",
];

function bigIntMin(...values: bigint[]): bigint {
  return values.reduce((a, b) => (a < b ? a : b));
}

export class PolymarketClient {
  private clobClient: ClobClient;
  private readonly wallet: Wallet;
  private heartbeatId: string | null = null;

  constructor(
    private readonly config: BotConfig,
    private readonly logger: Logger,
  ) {
    const pk = config.polyPrivateKey.startsWith("0x")
      ? config.polyPrivateKey
      : `0x${config.polyPrivateKey}`;
    const provider = new providers.JsonRpcProvider(config.polygonRpcUrl);
    this.wallet = new Wallet(pk, provider);
    // Start with an L1-only client (signer only, no API creds).
    // initialize() will upgrade it to a full L2 client.
    this.clobClient = this.buildClobClient(undefined);
  }

  async initialize(): Promise<void> {
    let creds: ApiKeyCreds | undefined;
    this.logger.info("deriving_api_key_from_private_key");
    creds = await this.clobClient.deriveApiKey();
    this.logger.info("api_key_derived", { key: creds.key });

    this.clobClient = this.buildClobClient(creds);
  }

  private buildClobClient(creds: ApiKeyCreds | undefined): ClobClient {
    return new ClobClient(
      this.config.clobBaseUrl,
      137,
      this.wallet,
      creds,
      this.config.signatureType as SignatureType,
      this.config.polyAddress,
    );
  }

  async fetchEventBySlug(slug: string): Promise<GammaEvent | null> {
    const url = new URL(
      `/events/slug/${encodeURIComponent(slug)}`,
      this.config.gammaBaseUrl,
    );
    const response = await fetch(url);
    if (response.status === 404) {
      return null;
    }
    await this.ensureOk(response, "fetchEventBySlug");
    return (await response.json()) as GammaEvent;
  }

  async fetchOpenOrders(): Promise<OpenOrder[]> {
    const raw = await this.clobClient.getOpenOrders();
    if (!Array.isArray(raw)) {
      throw new Error(`Unexpected open orders payload: ${JSON.stringify(raw)}`);
    }
    return raw
      .map((entry) => this.toOpenOrder(entry))
      .filter(Boolean) as OpenOrder[];
  }

  async fetchPositions(): Promise<Position[]> {
    const url = new URL("/positions", this.config.dataApiBaseUrl);
    url.searchParams.set("user", this.config.polyAddress);
    const response = await fetch(url);
    await this.ensureOk(response, "fetchPositions");
    const raw = (await response.json()) as unknown[];
    if (!Array.isArray(raw)) {
      throw new Error(`Unexpected positions payload: ${JSON.stringify(raw)}`);
    }
    return raw
      .map((entry) => this.toPosition(entry))
      .filter(Boolean) as Position[];
  }

  async placeOrder(input: PlaceOrderInput): Promise<PlaceOrderResult> {
    if (this.config.dryRun) {
      this.logger.info(
        "dry-run place order",
        input as unknown as Record<string, unknown>,
      );
      return { orderId: `dry-${input.clientOrderId}` };
    }
    const tickSize = await this.clobClient.getTickSize(input.tokenId);
    const negRisk = await this.clobClient.getNegRisk(input.tokenId);
    const response = await this.clobClient.createAndPostOrder(
      {
        tokenID: input.tokenId,
        price: input.price,
        size: input.size,
        side: Side.BUY,
      },
      { tickSize, negRisk },
    );
    if (!response.success) {
      throw new Error(
        `placeOrder failed: ${String(response.errorMsg ?? JSON.stringify(response))}`,
      );
    }
    return { orderId: String(response.orderID) };
  }

  async cancelOrder(orderId: string): Promise<void> {
    if (this.config.dryRun) {
      this.logger.info("dry-run cancel order", { orderId });
      return;
    }
    await this.clobClient.cancelOrder({ orderID: orderId });
  }

  async fetchTradesForEvent(
    conditionId: string,
    upTokenId: string,
    downTokenId: string,
  ): Promise<{ upTraded: boolean; downTraded: boolean }> {
    const trades = await this.clobClient.getTrades(
      { market: conditionId },
      true,
    );
    let upTraded = false;
    let downTraded = false;
    for (const trade of trades) {
      if (trade.asset_id === upTokenId) upTraded = true;
      if (trade.asset_id === downTokenId) downTraded = true;
      if (upTraded && downTraded) break;
    }
    return { upTraded, downTraded };
  }

  async fetchRedeemablePositions(): Promise<RedeemablePosition[]> {
    const url = new URL("/positions", this.config.dataApiBaseUrl);
    url.searchParams.set("user", this.config.polyAddress);
    url.searchParams.set("redeemable", "true");
    const response = await fetch(url);
    await this.ensureOk(response, "fetchRedeemablePositions");
    const raw = (await response.json()) as unknown[];
    if (!Array.isArray(raw)) {
      throw new Error(
        `Unexpected redeemable positions payload: ${JSON.stringify(raw)}`,
      );
    }
    return raw
      .map((entry) => this.toRedeemablePosition(entry))
      .filter(Boolean) as RedeemablePosition[];
  }

  /**
   * Returns EIP-1559 gas overrides for Polygon transactions.
   * Fetches the current network fee data and applies a 50% buffer so the
   * transaction clears Polygon's minimum tip (currently 25 gwei) even during
   * mild congestion. Values are floored at 30 gwei tip / 100 gwei maxFee.
   */
  private async polygonGasOverrides(): Promise<{
    maxPriorityFeePerGas: BigNumber;
    maxFeePerGas: BigNumber;
  }> {
    const FLOOR_TIP = utils.parseUnits("30", "gwei");
    const FLOOR_MAX = utils.parseUnits("100", "gwei");
    try {
      const feeData = await this.wallet.provider!.getFeeData();
      const tip = feeData.maxPriorityFeePerGas ?? BigNumber.from(0);
      const base = feeData.maxFeePerGas ?? BigNumber.from(0);
      // 1.5× buffer on whatever the network reports
      const maxPriorityFeePerGas = tip.mul(3).div(2).lt(FLOOR_TIP)
        ? FLOOR_TIP
        : tip.mul(3).div(2);
      const maxFeePerGas = base.mul(3).div(2).lt(FLOOR_MAX)
        ? FLOOR_MAX
        : base.mul(3).div(2);
      return { maxPriorityFeePerGas, maxFeePerGas };
    } catch {
      return { maxPriorityFeePerGas: FLOOR_TIP, maxFeePerGas: FLOOR_MAX };
    }
  }

  async redeemWinnings(conditionId: string): Promise<void> {
    if (this.config.dryRun) {
      this.logger.info("dry-run redeem winnings", { conditionId });
      return;
    }
    const conditionIdPadded = conditionId.startsWith("0x")
      ? conditionId
      : `0x${conditionId}`;

    const { builderApiKey, builderApiSecret, builderPassphrase } = this.config;
    if (builderApiKey && builderApiSecret && builderPassphrase) {
      // Gasless path: route through the Polymarket builder relayer so the
      // proxy wallet doesn't need MATIC for gas.
      const builderConfig = new BuilderConfig({
        localBuilderCreds: {
          key: builderApiKey,
          secret: builderApiSecret,
          passphrase: builderPassphrase,
        },
      });
      const relayClient = new RelayClient(
        "https://relayer-v2.polymarket.com/",
        137,
        this.wallet,
        builderConfig,
        RelayerTxType.PROXY,
      );
      const ctfIface = new utils.Interface([
        "function redeemPositions(address collateralToken, bytes32 parentCollectionId, bytes32 conditionId, uint256[] indexSets)",
      ]);
      const data = ctfIface.encodeFunctionData("redeemPositions", [
        USDC_ADDRESS,
        utils.hexZeroPad("0x", 32),
        conditionIdPadded,
        [1, 2],
      ]);
      const response = await relayClient.execute(
        [{ to: CTF_ADDRESS, data, value: "0" }],
        "Redeem winnings",
      );
      await response.wait();
      return;
    }

    // Fallback: direct on-chain call (requires MATIC for gas in the wallet).
    this.logger.warn("redeem_via_direct_call_no_builder_creds", {
      conditionId,
    });
    const gas = await this.polygonGasOverrides();
    const ctf = new Contract(CTF_ADDRESS, CTF_ABI, this.wallet);
    const tx = await ctf["redeemPositions(address,bytes32,bytes32,uint256[])"](
      USDC_ADDRESS,
      utils.hexZeroPad("0x", 32),
      conditionIdPadded,
      [1, 2],
      gas,
    );
    await tx.wait();
  }

  async mergePositions(
    conditionId: string,
    upTokenId: string,
    downTokenId: string,
    mergeSize: number,
  ): Promise<void> {
    const requestedAmount = BigInt(Math.round(mergeSize * FIXED_POINT_DIVISOR));
    if (requestedAmount <= 0n) {
      return;
    }
    if (this.config.dryRun) {
      this.logger.info("dry-run merge positions", { conditionId, mergeSize });
      return;
    }
    const [negRisk, gas] = await Promise.all([
      this.clobClient.getNegRisk(upTokenId),
      this.polygonGasOverrides(),
    ]);
    if (negRisk) {
      const adapter = new Contract(
        NEG_RISK_ADAPTER_ADDRESS,
        NEG_RISK_MERGE_ABI,
        this.wallet,
      );
      const [upBal, downBal]: [BigNumber, BigNumber] = await Promise.all([
        adapter["balanceOf(address,uint256)"](
          this.wallet.address,
          BigInt(upTokenId),
        ) as Promise<BigNumber>,
        adapter["balanceOf(address,uint256)"](
          this.wallet.address,
          BigInt(downTokenId),
        ) as Promise<BigNumber>,
      ]);
      const amount = bigIntMin(
        requestedAmount,
        upBal.toBigInt(),
        downBal.toBigInt(),
      );
      if (amount <= 0n) {
        this.logger.warn("merge_skipped_insufficient_on_chain_balance", {
          conditionId,
          upBalance: upBal.toString(),
          downBalance: downBal.toString(),
          requested: requestedAmount.toString(),
        });
        return;
      }
      const tx = await adapter["mergePositions(bytes32,uint256)"](
        utils.hexZeroPad(conditionId, 32),
        amount,
        gas,
      );
      await tx.wait();
    } else {
      const ctf = new Contract(CTF_ADDRESS, CTF_ABI, this.wallet);
      const [upBal, downBal]: [BigNumber, BigNumber] = await Promise.all([
        ctf["balanceOf(address,uint256)"](
          this.wallet.address,
          BigInt(upTokenId),
        ) as Promise<BigNumber>,
        ctf["balanceOf(address,uint256)"](
          this.wallet.address,
          BigInt(downTokenId),
        ) as Promise<BigNumber>,
      ]);
      const amount = bigIntMin(
        requestedAmount,
        upBal.toBigInt(),
        downBal.toBigInt(),
      );
      if (amount <= 0n) {
        this.logger.warn("merge_skipped_insufficient_on_chain_balance", {
          conditionId,
          upBalance: upBal.toString(),
          downBalance: downBal.toString(),
          requested: requestedAmount.toString(),
        });
        return;
      }
      const tx = await ctf[
        "mergePositions(address,bytes32,bytes32,uint256[],uint256)"
      ](
        USDC_ADDRESS,
        utils.hexZeroPad("0x", 32),
        utils.hexZeroPad(conditionId, 32),
        [1, 2],
        amount,
        gas,
      );
      await tx.wait();
    }
  }

  async sendHeartbeat(): Promise<void> {
    try {
      const response = await this.clobClient.postHeartbeat(this.heartbeatId);
      this.heartbeatId = response.heartbeat_id ?? null;
    } catch (error) {
      // The CLOB API returns the current valid heartbeat_id in the error body
      // when the client sends a stale or null ID (e.g. after a bot restart).
      // Recover it so subsequent heartbeats succeed without waiting for the old
      // server-side session to expire.
      const errData = (error as Record<string, unknown>)?.data as
        | Record<string, unknown>
        | undefined;
      const recoveredId =
        typeof errData?.heartbeat_id === "string" ? errData.heartbeat_id : null;
      if (recoveredId) {
        this.heartbeatId = recoveredId;
        this.logger.warn("heartbeat_id_recovered", {
          heartbeat_id: recoveredId,
        });
      } else {
        this.logger.warn("heartbeat_failed", {
          error: error instanceof Error ? error.message : String(error),
        });
      }
    }
  }

  private toRedeemablePosition(entry: unknown): RedeemablePosition | undefined {
    if (typeof entry !== "object" || entry === null) {
      return undefined;
    }
    const o = entry as Record<string, unknown>;
    const tokenId = String(o.asset ?? "");
    const conditionId = String(o.conditionId ?? o.condition_id ?? "");
    const size = Number(o.size ?? 0);
    if (!tokenId || !conditionId || Number.isNaN(size) || size <= 0) {
      return undefined;
    }
    return { tokenId, conditionId, size };
  }

  private toPosition(entry: unknown): Position | undefined {
    if (typeof entry !== "object" || entry === null) {
      return undefined;
    }
    const o = entry as Record<string, unknown>;
    const tokenId = String(o.asset ?? "");
    const size = Number(o.size ?? 0);
    if (!tokenId || Number.isNaN(size) || size <= 0) {
      return undefined;
    }
    return { tokenId, size };
  }

  private toOpenOrder(entry: unknown): OpenOrder | undefined {
    if (typeof entry !== "object" || entry === null) {
      return undefined;
    }
    const o = entry as Record<string, unknown>;
    const orderId = String(o.id ?? "");
    const tokenId = String(o.asset_id ?? "");
    const price = Number(o.price);
    const originalSize = Number(o.original_size) / FIXED_POINT_DIVISOR;
    const sizeMatched = Number(o.size_matched ?? 0) / FIXED_POINT_DIVISOR;
    const remainingSize = Math.max(originalSize - sizeMatched, 0);
    const status = String(o.status ?? "OPEN");
    if (
      !orderId ||
      !tokenId ||
      Number.isNaN(price) ||
      Number.isNaN(originalSize)
    ) {
      return undefined;
    }
    const result: OpenOrder = {
      orderId,
      tokenId,
      price,
      originalSize,
      remainingSize,
      status,
    };
    if (o.created_at !== undefined) {
      result.createdAt = String(o.created_at);
    }
    return result;
  }

  private async ensureOk(response: Response, action: string): Promise<void> {
    if (response.ok) {
      return;
    }
    const body = await response.text();
    throw new Error(`${action} failed ${response.status}: ${body}`);
  }
}

export function parseOutcomes(
  raw: GammaMarket,
): { upTokenId: string; downTokenId: string } | undefined {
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
