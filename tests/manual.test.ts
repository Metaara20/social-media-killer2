import { describe, expect, test } from "bun:test";
import {
  DEFAULT_MANUAL_PRESETS,
  MANUAL_MAX_DEFAULT,
  addedMinutes,
  manualMinutes,
  minutesOf,
  nextPresetId,
  sanitizeEntries,
  sanitizePresets,
} from "../src/lib/manual";
import {
  addManualEntry,
  getState,
  parseState,
  removeManualEntry,
  resetToday,
  todayOf,
  updateSettings,
} from "../src/lib/store";
import type { ManualEntry } from "../src/lib/types";

const entry = (patch: Partial<ManualEntry> = {}): ManualEntry => ({
  id: "e1",
  presetId: "pushup",
  name: "Liegestütze",
  unit: "reps",
  amount: 5,
  rate: 5,
  minutes: 0,
  at: 1_000,
  ...patch,
});

describe("manual training", () => {
  test("rate math rounds down to whole screen minutes", () => {
    expect(minutesOf(5, 5)).toBe(1);
    expect(minutesOf(20, 5)).toBe(4);
    expect(minutesOf(4, 5)).toBe(0);
    expect(minutesOf(20, 1)).toBe(20);
    expect(minutesOf(10, 2.5)).toBe(4);
    expect(minutesOf(-5, 5)).toBe(0);
  });

  test("fractions accumulate across entries of the same exercise", () => {
    const first = entry({ id: "a", amount: 3 });
    const second = entry({ id: "b", amount: 2 });
    expect(manualMinutes([first], 30)).toBe(0);
    expect(addedMinutes([first], [first, second], 30)).toBe(1);
    expect(manualMinutes([first, second], 30)).toBe(1);
    // Another exercise does not share the fraction.
    const other = entry({ id: "c", presetId: "squat", name: "Kniebeugen", rate: 3, amount: 2 });
    expect(manualMinutes([first, other], 30)).toBe(0);
  });

  test("the daily cap stops further credit", () => {
    const entries = [entry({ id: "a", amount: 150 }), entry({ id: "b", amount: 100, presetId: "plank", rate: 1, unit: "minutes" })];
    expect(manualMinutes(entries, 30)).toBe(30);
    expect(manualMinutes(entries, 0)).toBe(0);
    const full = [entry({ id: "a", amount: 150 })];
    expect(addedMinutes(full, [...full, entry({ id: "c", presetId: "row", name: "Rudern", amount: 50 })], 30)).toBe(0);
  });

  test("adding and removing entries changes earned by exactly the credit", () => {
    resetToday();
    const before = todayOf(getState()).earned;
    const first = addManualEntry("pushup", 3);
    expect(first).not.toBeNull();
    expect(first!.minutes).toBe(0);
    expect(todayOf(getState()).earned).toBe(before);
    const second = addManualEntry("pushup", 2);
    expect(second!.minutes).toBe(1);
    expect(todayOf(getState()).earned).toBe(before + 1);
    expect(todayOf(getState()).manual?.length).toBe(2);
    // 5 reps paid one minute; taking the 3 away leaves 2 reps, so the minute goes.
    expect(removeManualEntry(first!.entry.id)).toBe(1);
    expect(todayOf(getState()).earned).toBe(before);
    expect(removeManualEntry(second!.entry.id)).toBe(0);
    expect(todayOf(getState()).earned).toBe(before);
    expect(todayOf(getState()).manual?.length).toBe(0);
  });

  test("undo removes the entry and its minutes", () => {
    resetToday();
    const added = addManualEntry("plank", 12);
    expect(added!.minutes).toBe(12);
    expect(removeManualEntry(added!.entry.id)).toBe(12);
    expect(todayOf(getState()).earned).toBe(0);
    expect(removeManualEntry("does-not-exist")).toBe(0);
  });

  test("a bad amount or preset adds nothing", () => {
    resetToday();
    expect(addManualEntry("pushup", 0)).toBeNull();
    expect(addManualEntry("pushup", -5)).toBeNull();
    expect(addManualEntry("nope", 5)).toBeNull();
  });

  test("the cap applies to the store credit too", () => {
    resetToday();
    updateSettings({ manualMaxMinutes: 5 });
    const first = addManualEntry("plank", 4);
    const second = addManualEntry("plank", 4);
    expect(first!.minutes).toBe(4);
    expect(second!.minutes).toBe(1);
    expect(todayOf(getState()).earned).toBe(5);
    expect(removeManualEntry(second!.entry.id)).toBe(1);
    expect(todayOf(getState()).earned).toBe(4);
    updateSettings({ manualMaxMinutes: MANUAL_MAX_DEFAULT });
  });

  test("the five default presets can be edited and deleted", () => {
    expect(DEFAULT_MANUAL_PRESETS.length).toBe(5);
    expect(DEFAULT_MANUAL_PRESETS.map((preset) => preset.name)).toEqual([
      "Liegestütze",
      "Kniebeugen",
      "Klimmzüge",
      "Plank",
      "Rudern",
    ]);
    expect(DEFAULT_MANUAL_PRESETS.find((preset) => preset.unit === "minutes")?.rate).toBe(1);
    expect(nextPresetId(DEFAULT_MANUAL_PRESETS)).toBe("eigen-6");
  });

  test("old stores migrate to five presets, cap 30 and no entries", () => {
    const state = parseState(
      JSON.stringify({
        v: 2,
        settings: { budget: 60 },
        days: { "2026-12-01": { budget: 60, earned: 5, used: 3, borrowed: 0 } },
      }),
    );
    expect(state.settings.manualPresets.length).toBe(5);
    expect(state.settings.manualMaxMinutes).toBe(30);
    expect(state.days["2026-12-01"].manual).toEqual([]);
  });

  test("broken presets and entries are repaired or dropped", () => {
    const presets = sanitizePresets([
      { id: "a", name: "  ", unit: "reps", rate: 5 },
      { id: "b", name: "Plank", unit: "minutes", rate: 0 },
    ]);
    expect(presets.length).toBe(1);
    expect(presets[0].name).toBe("Plank");
    expect(presets[0].rate).toBe(0.1);
    expect(sanitizePresets("kaputt").length).toBe(5);
    expect(sanitizeEntries([{ id: "", amount: 3 }, null, "x"])).toEqual([]);
    expect(sanitizeEntries([entry({ minutes: 2 })])[0].amount).toBe(5);
  });
});
