import { describe, expect, it } from "vitest";
import { BotConfig } from "../src/config.js";
import { Logger } from "../src/log.js";
import { PolymarketClient } from "../src/polymarket/client.js";
import type { GammaEvent } from "../src/polymarket/client.js";
import { discoverBtc5MinEvents } from "../src/strategy/marketSelector.js";

// Minimal valid private key accepted by ethers Wallet
const DUMMY_PRIVATE_KEY =
  "0x0000000000000000000000000000000000000000000000000000000000000001";

class FakeClient extends PolymarketClient {
  constructor(private readonly event: GammaEvent | null) {
    super(
      {
        polyPrivateKey: DUMMY_PRIVATE_KEY,
        polyAddress: "0x0",
        clobBaseUrl: "https://clob.polymarket.com",
        signatureType: 0,
      } as BotConfig,
      new Logger("error"),
    );
  }

  override async fetchEventBySlug(_slug: string): Promise<GammaEvent | null> {
    return this.event;
  }
}

const BASE_CONFIG = {
  marketSlugPrefix: "btc-updown-5m-",
  tradingCutoffSeconds: 0,
} as unknown as BotConfig;

// Pin nowSeconds to the exact start of a known 5-min interval so
// timeRemaining = 300 and the slug is predictable.
const INTERVAL_START = 1_772_649_300; // divisible by 300

describe("discoverBtc5MinEvents", () => {
  it("returns eligible events for a valid event", async () => {
    const client = new FakeClient({
      id: "event1",
      slug: `btc-updown-5m-${INTERVAL_START}`,
      active: true,
      closed: false,
      markets: [
        {
          id: "m1",
          conditionId: "e1",
          question: "Bitcoin Up or Down - 5 Minutes?",
          outcomes: ["Up", "Down"],
          clobTokenIds: ["t1", "t2"],
          active: true,
          closed: false,
          enableOrderBook: true,
        },
      ],
    });
    const events = await discoverBtc5MinEvents(
      client,
      BASE_CONFIG,
      new Logger("error"),
      INTERVAL_START,
    );
    expect(events).toHaveLength(1);
    expect(events[0]?.eventId).toBe("e1");
    expect(events[0]?.upTokenId).toBe("t1");
    expect(events[0]?.downTokenId).toBe("t2");
    expect(events[0]?.tradable).toBe(true);
  });

  it("returns empty array when event is not found", async () => {
    const client = new FakeClient(null);
    const events = await discoverBtc5MinEvents(
      client,
      BASE_CONFIG,
      new Logger("error"),
      INTERVAL_START,
    );
    expect(events).toHaveLength(0);
  });

  it("marks market non-tradable when time remaining is below cutoff", async () => {
    const client = new FakeClient({
      active: true,
      closed: false,
      markets: [
        {
          id: "m1",
          conditionId: "e1",
          outcomes: ["Up", "Down"],
          clobTokenIds: ["t1", "t2"],
          active: true,
          closed: false,
          enableOrderBook: true,
        },
      ],
    });
    const cfg = {
      ...BASE_CONFIG,
      tradingCutoffSeconds: 300,
    } as unknown as BotConfig;
    // nowSeconds = intervalStart + 1  →  timeRemaining = 299  <  300 cutoff
    const events = await discoverBtc5MinEvents(
      client,
      cfg,
      new Logger("error"),
      INTERVAL_START + 1,
    );
    expect(events[0]?.tradable).toBe(false);
  });

  it("marks market non-tradable when event is closed", async () => {
    const client = new FakeClient({
      active: true,
      closed: true,
      markets: [
        {
          id: "m1",
          conditionId: "e1",
          outcomes: ["Up", "Down"],
          clobTokenIds: ["t1", "t2"],
          active: true,
          closed: false,
          enableOrderBook: true,
        },
      ],
    });
    const events = await discoverBtc5MinEvents(
      client,
      BASE_CONFIG,
      new Logger("error"),
      INTERVAL_START,
    );
    expect(events[0]?.tradable).toBe(false);
  });

  it("skips markets with ambiguous outcomes", async () => {
    const client = new FakeClient({
      active: true,
      closed: false,
      markets: [
        {
          id: "m1",
          conditionId: "e1",
          outcomes: ["Yes", "No", "Maybe"],
          clobTokenIds: ["t1", "t2"],
          active: true,
          closed: false,
          enableOrderBook: true,
        },
      ],
    });
    const events = await discoverBtc5MinEvents(
      client,
      BASE_CONFIG,
      new Logger("error"),
      INTERVAL_START,
    );
    expect(events).toHaveLength(0);
  });
});
