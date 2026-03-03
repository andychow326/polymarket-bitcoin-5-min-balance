import { describe, expect, it } from "vitest";
import { BotConfig } from "../src/config.js";
import { reconcileEventState } from "../src/strategy/reconciler.js";
import { EventOrderState } from "../src/types.js";

const cfg = {
  orderPrice: 0.4
} as BotConfig;

function state(overrides: Partial<EventOrderState>): EventOrderState {
  return {
    event: {
      eventId: "evt1",
      marketId: "m1",
      title: "Bitcoin 5 mins",
      upTokenId: "up",
      downTokenId: "down",
      tradable: true
    },
    up: [],
    down: [],
    ...overrides
  };
}

describe("reconcileEventState", () => {
  it("places both sides when empty", () => {
    const actions = reconcileEventState(state({}), cfg);
    expect(actions.map((a) => a.type)).toEqual(["PLACE_UP", "PLACE_DOWN"]);
  });

  it("places only missing side", () => {
    const actions = reconcileEventState(
      state({
        up: [
          {
            orderId: "1",
            tokenId: "up",
            price: 0.4,
            originalSize: 5,
            remainingSize: 5,
            status: "OPEN"
          }
        ]
      }),
      cfg
    );
    expect(actions.map((a) => a.type)).toEqual(["PLACE_DOWN"]);
  });

  it("cancels all when non-tradable", () => {
    const actions = reconcileEventState(
      state({
        event: {
          eventId: "evt1",
          marketId: "m1",
          title: "Bitcoin 5 mins",
          upTokenId: "up",
          downTokenId: "down",
          tradable: false
        },
        up: [
          {
            orderId: "u1",
            tokenId: "up",
            price: 0.4,
            originalSize: 5,
            remainingSize: 5,
            status: "OPEN"
          }
        ]
      }),
      cfg
    );
    expect(actions.map((a) => a.type)).toEqual(["CANCEL_ORDER"]);
  });
});
