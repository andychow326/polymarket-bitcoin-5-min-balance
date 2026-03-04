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
    upPositionSize: 0,
    downPositionSize: 0,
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

  it("merges equal positions and re-orders both sides", () => {
    const actions = reconcileEventState(
      state({ upPositionSize: 5, downPositionSize: 5 }),
      cfg
    );
    expect(actions.map((a) => a.type)).toEqual(["MERGE_POSITIONS", "PLACE_UP", "PLACE_DOWN"]);
    const merge = actions[0] as { type: "MERGE_POSITIONS"; mergeSize: number };
    expect(merge.mergeSize).toBe(5);
  });

  it("merges minimum and re-orders the side that goes to zero", () => {
    const actions = reconcileEventState(
      state({ upPositionSize: 5, downPositionSize: 3 }),
      cfg
    );
    // mergeSize=3; post-merge up=2 (covered), down=0 (needs order)
    expect(actions.map((a) => a.type)).toEqual(["MERGE_POSITIONS", "PLACE_DOWN"]);
    const merge = actions[0] as { type: "MERGE_POSITIONS"; mergeSize: number };
    expect(merge.mergeSize).toBe(3);
  });

  it("does not place up when only up position held (no merge)", () => {
    const actions = reconcileEventState(
      state({ upPositionSize: 5 }),
      cfg
    );
    expect(actions.map((a) => a.type)).toEqual(["PLACE_DOWN"]);
  });

  it("does not place down when only down position held (no merge)", () => {
    const actions = reconcileEventState(
      state({ downPositionSize: 5 }),
      cfg
    );
    expect(actions.map((a) => a.type)).toEqual(["PLACE_UP"]);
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
