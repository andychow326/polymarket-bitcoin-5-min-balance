import { describe, expect, it } from "vitest";
import { BotConfig } from "../src/config.js";
import { Logger } from "../src/log.js";
import { PolymarketClient } from "../src/polymarket/client.js";
import { discoverBtc5MinEvents } from "../src/strategy/marketSelector.js";

class FakeClient extends PolymarketClient {
  constructor(private readonly markets: unknown[]) {
    super({} as BotConfig, new Logger("error"));
  }

  override async fetchCandidateMarkets(): Promise<unknown[]> {
    return this.markets;
  }
}

describe("discoverBtc5MinEvents", () => {
  it("keeps valid BTC 5-min markets only", async () => {
    const client = new FakeClient([
      {
        id: "m1",
        conditionId: "e1",
        question: "Bitcoin 5 mins: Up or Down?",
        outcomes: ["Up", "Down"],
        clobTokenIds: ["t1", "t2"],
        active: true,
        closed: false,
        enableOrderBook: true
      },
      {
        id: "m2",
        conditionId: "e2",
        question: "Ethereum 5 mins: Up or Down?",
        outcomes: ["Up", "Down"],
        clobTokenIds: ["t3", "t4"],
        active: true,
        closed: false
      }
    ]);
    const cfg = {
      marketTitleRegex: /bitcoin.*(5\s*min|5m)|(5\s*min|5m).*bitcoin/i
    } as BotConfig;
    const events = await discoverBtc5MinEvents(client, cfg, new Logger("error"));
    expect(events).toHaveLength(1);
    expect(events[0]?.eventId).toBe("e1");
    expect(events[0]?.upTokenId).toBe("t1");
    expect(events[0]?.downTokenId).toBe("t2");
  });
});
