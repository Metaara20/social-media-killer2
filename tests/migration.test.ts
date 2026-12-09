import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS, parseState } from "../src/lib/store";

const store = (settings: Record<string, unknown>): string => JSON.stringify({ v: 2, settings });

describe("an old store becomes the new pause model", () => {
  test("the old growing pause keeps its cap, the fixed pause becomes the opening pause", () => {
    const state = parseState(store({ pauseSeconds: 8, pauseGrow: true, pauseGrowMax: 30 }));
    expect(state.settings.pauseOpenSeconds).toBe(8);
    expect(state.settings.pauseMaxSeconds).toBe(30);
    expect(state.settings.pauseBaseSeconds).toBe(10);
    expect(state.settings.pauseStepSeconds).toBe(5);
    expect(state.settings.pauseResetMinutes).toBe(60);
  });

  test("\"no growing\" becomes a step of zero", () => {
    const state = parseState(store({ pauseSeconds: 7, pauseGrow: false, pauseGrowMax: 45 }));
    expect(state.settings.pauseStepSeconds).toBe(0);
    expect(state.settings.pauseOpenSeconds).toBe(7);
  });

  test("the old fields do not survive as duplicates", () => {
    const state = parseState(store({ pauseGrow: true, pauseGrowMax: 45, pauseSeconds: 5 }));
    const saved = state.settings as unknown as Record<string, unknown>;
    expect(saved.pauseGrow).toBeUndefined();
    expect(saved.pauseGrowMax).toBeUndefined();
    expect(saved.pauseSeconds).toBeUndefined();
  });

  test("a store without pause fields gets the defaults", () => {
    const state = parseState(store({ budget: 60 }));
    expect(state.settings.pauseOpenSeconds).toBe(DEFAULT_SETTINGS.pauseOpenSeconds);
    expect(state.settings.pauseBaseSeconds).toBe(DEFAULT_SETTINGS.pauseBaseSeconds);
    expect(state.settings.pauseStepSeconds).toBe(DEFAULT_SETTINGS.pauseStepSeconds);
    expect(state.settings.pauseMaxSeconds).toBe(DEFAULT_SETTINGS.pauseMaxSeconds);
    expect(state.settings.pauseResetMinutes).toBe(DEFAULT_SETTINGS.pauseResetMinutes);
  });

  test("wild values are clamped, never trusted", () => {
    const state = parseState(
      store({
        pauseOpenSeconds: 99,
        pauseBaseSeconds: 1,
        pauseStepSeconds: 99,
        pauseMaxSeconds: 999,
        pauseResetMinutes: 5,
      }),
    );
    expect(state.settings.pauseOpenSeconds).toBe(15);
    expect(state.settings.pauseBaseSeconds).toBe(5);
    expect(state.settings.pauseStepSeconds).toBe(15);
    expect(state.settings.pauseMaxSeconds).toBe(90);
    expect(state.settings.pauseResetMinutes).toBe(15);
  });
});

describe("the night lock survives an old store", () => {
  test("a store without quietEnabled keeps the night lock on", () => {
    const state = parseState(store({ budget: 60 }));
    expect(state.settings.quietEnabled).toBe(true);
    expect(state.settings.quietStart).toBe(23);
    expect(state.settings.quietStartMinute).toBe(0);
    expect(state.settings.quietEnd).toBe(7);
    expect(state.settings.quietEndMinute).toBe(0);
  });

  test("an explicit off stays off", () => {
    expect(parseState(store({ quietEnabled: false })).settings.quietEnabled).toBe(false);
  });

  test("minutes are kept and clamped", () => {
    const state = parseState(store({ quietStart: 22, quietStartMinute: 30, quietEnd: 23, quietEndMinute: 99 }));
    expect(state.settings.quietStartMinute).toBe(30);
    expect(state.settings.quietEndMinute).toBe(59);
  });
});
