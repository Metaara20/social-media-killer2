import { describe, expect, test } from "bun:test";
import {
  DEFAULT_HOME_ORDER,
  DEFAULT_HOME_TILES,
  moveCard,
  sanitizeHomeHidden,
  sanitizeHomeOrder,
  sanitizeHomeTiles,
  toggleCardHidden,
  toggleTile,
} from "../src/lib/homeLayout";
import { DEFAULT_SETTINGS, parseState } from "../src/lib/store";

describe("home layout", () => {
  test("an old store gets the default home layout", () => {
    const state = parseState(JSON.stringify({ settings: { budget: 60 } }));
    expect(state.settings.homeOrder).toEqual(DEFAULT_HOME_ORDER);
    expect(state.settings.homeHidden).toEqual([]);
    expect(state.settings.homeTiles).toEqual(DEFAULT_HOME_TILES);
    expect(state.settings.homeCalm).toBe(false);
    expect(state.settings.theme).toBe("dark");
  });

  test("a saved layout keeps known cards, fills in missing ones", () => {
    expect(sanitizeHomeOrder(["streak", "streak", "nope", "today"])).toEqual([
      "streak",
      "today",
      "tiles",
      "party",
    ]);
    expect(sanitizeHomeOrder(undefined)).toEqual(DEFAULT_HOME_ORDER);
    expect(sanitizeHomeHidden(["party", "x", "party"])).toEqual(["party"]);
  });

  test("moving a card up or down stays inside the list", () => {
    const order = ["today", "streak", "tiles", "party"] as const as import("../src/lib/types").HomeCardId[];
    expect(moveCard([...order], "streak", -1)).toEqual(["streak", "today", "tiles", "party"]);
    expect(moveCard([...order], "streak", 1)).toEqual(["today", "tiles", "streak", "party"]);
    expect(moveCard([...order], "today", -1)).toEqual([...order]);
    expect(moveCard([...order], "party", 1)).toEqual([...order]);
  });

  test("a card can be switched off and on again", () => {
    expect(toggleCardHidden([], "streak")).toEqual(["streak"]);
    expect(toggleCardHidden(["streak"], "streak")).toEqual([]);
  });

  test("at most four tiles fit in the row", () => {
    expect(sanitizeHomeTiles(["borrow", "learn", "nope", "borrow", "stats", "sounds", "party"])).toEqual([
      "borrow",
      "learn",
      "stats",
      "sounds",
    ]);
    const full = toggleTile([...DEFAULT_HOME_TILES], "stats");
    expect(full).toEqual(DEFAULT_HOME_TILES);
    expect(toggleTile(full, "learn")).toEqual(["tasks", "sounds", "borrow"]);
    expect(toggleTile(["tasks", "sounds", "borrow"], "learn")).toEqual(["tasks", "sounds", "borrow", "learn"]);
  });

  test("the defaults stay untouched by a saved layout", () => {
    expect(DEFAULT_SETTINGS.homeTiles).toEqual(DEFAULT_HOME_TILES);
    const state = parseState(
      JSON.stringify({ settings: { homeTiles: ["stats"], homeHidden: ["party"], homeCalm: true, theme: "light" } }),
    );
    expect(state.settings.homeTiles).toEqual(["stats"]);
    expect(state.settings.homeHidden).toEqual(["party"]);
    expect(state.settings.homeCalm).toBe(true);
    expect(state.settings.theme).toBe("light");
  });
});
