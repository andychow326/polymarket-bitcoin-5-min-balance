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
    upTraded: false,
    downTraded: false,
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

  it("merges equal positions without re-ordering (side already entered)", () => {
    const actions = reconcileEventState(
      state({ upPositionSize: 5, downPositionSize: 5 }),
      cfg
    );
    // Both positions existed this cycle → both sides already entered; only merge
    expect(actions.map((a) => a.type)).toEqual(["MERGE_POSITIONS"]);
    const merge = actions[0] as { type: "MERGE_POSITIONS"; mergeSize: number };
    expect(merge.mergeSize).toBe(5);
  });

  it("merges unequal positions without re-ordering either side", () => {
    const actions = reconcileEventState(
      state({ upPositionSize: 5, downPositionSize: 3 }),
      cfg
    );
    // Both sides had positions this cycle → already entered; only merge
    expect(actions.map((a) => a.type)).toEqual(["MERGE_POSITIONS"]);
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

  it("does not re-order either side when both have already been traded", () => {
    const actions = reconcileEventState(
      state({ upTraded: true, downTraded: true }),
      cfg
    );
    expect(actions.map((a) => a.type)).toEqual(["NOOP"]);
  });

  it("does not re-order up side when already traded, still places down", () => {
    const actions = reconcileEventState(
      state({ upTraded: true }),
      cfg
    );
    expect(actions.map((a) => a.type)).toEqual(["PLACE_DOWN"]);
  });

  it("does not re-order down side when already traded, still places up", () => {
    const actions = reconcileEventState(
      state({ downTraded: true }),
      cfg
    );
    expect(actions.map((a) => a.type)).toEqual(["PLACE_UP"]);
  });

  it("merges positions but skips re-ordering when both sides already traded", () => {
    const actions = reconcileEventState(
      state({ upPositionSize: 5, downPositionSize: 5, upTraded: true, downTraded: true }),
      cfg
    );
    // merge happens (positions present), but no PLACE since both sides traded
    expect(actions.map((a) => a.type)).toEqual(["MERGE_POSITIONS"]);
    const merge = actions[0] as { type: "MERGE_POSITIONS"; mergeSize: number };
    expect(merge.mergeSize).toBe(5);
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
