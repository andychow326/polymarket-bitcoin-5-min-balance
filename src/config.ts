export interface BotConfig {
  polyPrivateKey: string;
  polyAddress: string;
  signatureType: 0 | 1 | 2;
  clobBaseUrl: string;
  gammaBaseUrl: string;
  dataApiBaseUrl: string;
  polygonRpcUrl: string;
  orderPrice: number;
  orderSizeShares: number;
  scanIntervalSeconds: number;
  marketSlugPrefix: string;
  tradingCutoffSeconds: number;
  maxConcurrentEvents?: number;
  healthPort: number;
  logLevel: "debug" | "info" | "warn" | "error";
  dryRun: boolean;
  /** Builder API credentials — required for gasless reward claiming via the relayer. */
  builderApiKey?: string;
  builderApiSecret?: string;
  builderPassphrase?: string;
}

function required(name: string): string {
  const value = process.env[name]?.trim();
  if (!value) {
    throw new Error(`Missing required env var: ${name}`);
  }
  return value;
}

function asPositiveNumber(name: string, defaultValue?: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? defaultValue : Number(raw);
  if (value === undefined || Number.isNaN(value) || value <= 0) {
    throw new Error(
      `Invalid positive number for ${name}: ${raw ?? "undefined"}`,
    );
  }
  return value;
}

function asInt(name: string, defaultValue: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? defaultValue : Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(
      `Invalid positive integer for ${name}: ${raw ?? "undefined"}`,
    );
  }
  return value;
}

function asBool(name: string, defaultValue = false): boolean {
  const raw = process.env[name];
  if (raw === undefined) {
    return defaultValue;
  }
  return ["1", "true", "yes", "on"].includes(raw.toLowerCase());
}

function parsePrice(raw: string | undefined): number {
  const value = raw === undefined ? 0.4 : Number(raw);
  if (Number.isNaN(value) || value <= 0 || value >= 1) {
    throw new Error(`ORDER_PRICE must be > 0 and < 1, got: ${raw ?? "0.4"}`);
  }
  return value;
}

function parseLogLevel(raw?: string): BotConfig["logLevel"] {
  const normalized = (raw ?? "info").toLowerCase();
  if (
    normalized === "debug" ||
    normalized === "info" ||
    normalized === "warn" ||
    normalized === "error"
  ) {
    return normalized;
  }
  throw new Error(`Invalid LOG_LEVEL: ${raw}`);
}


function parseSignatureType(raw?: string): 0 | 1 | 2 {
  const value = raw === undefined ? 2 : Number(raw);
  if (value !== 0 && value !== 1 && value !== 2) {
    throw new Error(
      `SIGNATURE_TYPE must be 0 (EOA), 1 (POLY_PROXY), or 2 (GNOSIS_SAFE), got: ${raw ?? "undefined"}`,
    );
  }
  return value as 0 | 1 | 2;
}

function parseOptionalInt(name: string): number | undefined {
  const raw = process.env[name];
  if (raw === undefined || raw.trim() === "") {
    return undefined;
  }
  const value = Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid positive integer for ${name}: ${raw}`);
  }
  return value;
}

export function loadConfig(): BotConfig {
  const maxConcurrentEvents = parseOptionalInt("MAX_CONCURRENT_EVENTS");
  return {
    polyPrivateKey: required("POLY_PRIVATE_KEY"),
    polyAddress: required("POLY_ADDRESS"),
    signatureType: parseSignatureType(process.env.SIGNATURE_TYPE),
    clobBaseUrl:
      process.env.CLOB_BASE_URL?.trim() || "https://clob.polymarket.com",
    gammaBaseUrl:
      process.env.GAMMA_BASE_URL?.trim() || "https://gamma-api.polymarket.com",
    dataApiBaseUrl:
      process.env.DATA_API_BASE_URL?.trim() || "https://data-api.polymarket.com",
    polygonRpcUrl:
      process.env.POLYGON_RPC_URL?.trim() || "https://polygon-rpc.com",
    orderPrice: parsePrice(process.env.ORDER_PRICE),
    orderSizeShares: asPositiveNumber("ORDER_SIZE_SHARES"),
    scanIntervalSeconds: asInt("SCAN_INTERVAL_SECONDS", 15),
    marketSlugPrefix:
      process.env.MARKET_SLUG_PREFIX?.trim() || "btc-updown-5m-",
    tradingCutoffSeconds: asInt("TRADING_CUTOFF_SECONDS", 90),
    ...(maxConcurrentEvents ? { maxConcurrentEvents } : {}),
    healthPort: asInt("HEALTH_PORT", 8080),
    logLevel: parseLogLevel(process.env.LOG_LEVEL),
    dryRun: asBool("DRY_RUN", false),
    ...(process.env.POLY_BUILDER_API_KEY?.trim()
      ? { builderApiKey: process.env.POLY_BUILDER_API_KEY.trim() }
      : {}),
    ...(process.env.POLY_BUILDER_API_SECRET?.trim()
      ? { builderApiSecret: process.env.POLY_BUILDER_API_SECRET.trim() }
      : {}),
    ...(process.env.POLY_BUILDER_PASSPHRASE?.trim()
      ? { builderPassphrase: process.env.POLY_BUILDER_PASSPHRASE.trim() }
      : {}),
  };
}
