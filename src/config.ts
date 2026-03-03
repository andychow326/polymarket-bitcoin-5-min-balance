export interface BotConfig {
  polyApiKey: string;
  polyApiSecret: string;
  polyPrivateKey: string;
  polyAddress: string;
  clobBaseUrl: string;
  gammaBaseUrl: string;
  orderPrice: number;
  orderSizeShares: number;
  scanIntervalSeconds: number;
  marketTitleRegex: RegExp;
  maxConcurrentEvents?: number;
  healthPort: number;
  logLevel: "debug" | "info" | "warn" | "error";
  dryRun: boolean;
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
    throw new Error(`Invalid positive number for ${name}: ${raw ?? "undefined"}`);
  }
  return value;
}

function asInt(name: string, defaultValue: number): number {
  const raw = process.env[name];
  const value = raw === undefined ? defaultValue : Number(raw);
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`Invalid positive integer for ${name}: ${raw ?? "undefined"}`);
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
  if (normalized === "debug" || normalized === "info" || normalized === "warn" || normalized === "error") {
    return normalized;
  }
  throw new Error(`Invalid LOG_LEVEL: ${raw}`);
}

function parseRegex(raw?: string): RegExp {
  const source =
    raw ??
    String.raw`\bbitcoin\b.*\b(5\s*(min|minute|minutes)|5m)\b|\b(5\s*(min|minute|minutes)|5m)\b.*\bbitcoin\b`;
  try {
    return new RegExp(source, "i");
  } catch (error) {
    throw new Error(`Invalid MARKET_TITLE_REGEX: ${String(error)}`);
  }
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
    polyApiKey: required("POLY_API_KEY"),
    polyApiSecret: required("POLY_API_SECRET"),
    polyPrivateKey: required("POLY_PRIVATE_KEY"),
    polyAddress: required("POLY_ADDRESS"),
    clobBaseUrl: process.env.CLOB_BASE_URL?.trim() || "https://clob.polymarket.com",
    gammaBaseUrl: process.env.GAMMA_BASE_URL?.trim() || "https://gamma-api.polymarket.com",
    orderPrice: parsePrice(process.env.ORDER_PRICE),
    orderSizeShares: asPositiveNumber("ORDER_SIZE_SHARES"),
    scanIntervalSeconds: asInt("SCAN_INTERVAL_SECONDS", 15),
    marketTitleRegex: parseRegex(process.env.MARKET_TITLE_REGEX),
    ...(maxConcurrentEvents ? { maxConcurrentEvents } : {}),
    healthPort: asInt("HEALTH_PORT", 8080),
    logLevel: parseLogLevel(process.env.LOG_LEVEL),
    dryRun: asBool("DRY_RUN", false)
  };
}
