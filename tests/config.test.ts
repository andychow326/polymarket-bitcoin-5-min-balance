import { afterEach, describe, expect, it } from "vitest";
import { loadConfig } from "../src/config.js";

const originalEnv = { ...process.env };

afterEach(() => {
  process.env = { ...originalEnv };
});

function applyBaseEnv(): void {
  process.env.POLY_API_KEY = "k";
  process.env.POLY_API_SECRET = "s";
  process.env.POLY_PRIVATE_KEY = "p";
  process.env.POLY_ADDRESS = "0xabc";
  process.env.ORDER_SIZE_SHARES = "10";
}

describe("loadConfig", () => {
  it("loads defaults and required values", () => {
    applyBaseEnv();
    const cfg = loadConfig();
    expect(cfg.orderPrice).toBe(0.4);
    expect(cfg.scanIntervalSeconds).toBe(15);
    expect(cfg.orderSizeShares).toBe(10);
  });

  it("throws on invalid ORDER_PRICE", () => {
    applyBaseEnv();
    process.env.ORDER_PRICE = "1.2";
    expect(() => loadConfig()).toThrow(/ORDER_PRICE/);
  });

  it("throws on missing required key", () => {
    applyBaseEnv();
    delete process.env.POLY_API_KEY;
    expect(() => loadConfig()).toThrow(/POLY_API_KEY/);
  });
});
