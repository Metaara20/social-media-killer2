import { describe, expect, test } from "bun:test";
import { computeStreak, dayUnderLimit, streakLabel, streakNote, type StreakDay } from "../src/lib/streak";

const day = (patch: Partial<StreakDay> = {}): StreakDay => ({
  day: "2026-12-01",
  used: 30,
  allowed: 60,
  ...patch,
});

describe("the series", () => {
  test("a day under the limit counts", () => {
    expect(dayUnderLimit(day())).toBe(true);
    expect(dayUnderLimit(day({ used: 60 }))).toBe(false);
    expect(dayUnderLimit(day({ used: 61 }))).toBe(false);
    expect(dayUnderLimit(day({ used: 0, allowed: 0 }))).toBe(true);
    expect(dayUnderLimit(day({ used: 1, allowed: 0 }))).toBe(false);
  });

  test("three days under the limit in a row", () => {
    const result = computeStreak([day(), day(), day()]);
    expect(result.count).toBe(3);
    expect(result.today).toBe(true);
    expect(result.broke).toBe(false);
  });

  test("a day over the limit ends the series", () => {
    const result = computeStreak([day(), day(), day({ used: 90 })], 2);
    expect(result.count).toBe(0);
    expect(result.best).toBe(2);
    expect(result.today).toBe(false);
    expect(result.broke).toBe(true);
  });

  test("the best series is remembered", () => {
    const result = computeStreak([day(), day()], 7);
    expect(result.best).toBe(7);
  });

  test("yesterday over the limit is not a broken series today", () => {
    const result = computeStreak([day({ used: 90 }), day()]);
    expect(result.count).toBe(1);
    expect(result.broke).toBe(false);
  });

  test("labels and the friendly note", () => {
    expect(streakLabel(1)).toBe("1 Tag unter Limit");
    expect(streakLabel(4)).toBe("4 Tage unter Limit");
    expect(streakLabel(0)).toBe("Noch keine Serie");
    expect(streakNote({ count: 0, best: 4, today: false, broke: true })).toContain("Gestern war stark");
    expect(streakNote({ count: 2, best: 4, today: true, broke: false })).toContain("Weiter so");
  });
});
