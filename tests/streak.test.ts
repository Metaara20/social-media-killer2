import { describe, expect, test } from "bun:test";
import {
  computeStreak,
  dayUnderLimit,
  streakDaysFromLedger,
  streakLabel,
  streakNote,
  type LedgerDay,
  type StreakDay,
} from "../src/lib/streak";

const day = (patch: Partial<StreakDay> = {}): StreakDay => ({
  day: "2026-12-01",
  used: 30,
  allowed: 60,
  ...patch,
});

describe("the series", () => {
  test("a day under the limit counts", () => {
    expect(dayUnderLimit(day())).toBe(true);
    expect(dayUnderLimit(day({ used: 61 }))).toBe(false);
    expect(dayUnderLimit(day({ used: 0, allowed: 0 }))).toBe(true);
    expect(dayUnderLimit(day({ used: 1, allowed: 0 }))).toBe(false);
  });

  test("using the limit up exactly still counts", () => {
    // The old rule ended the series for everyone who used the last minute.
    expect(dayUnderLimit(day({ used: 60, allowed: 60 }))).toBe(true);
    expect(dayUnderLimit(day({ used: 60.4, allowed: 60 }))).toBe(true);
    expect(dayUnderLimit(day({ used: 60.6, allowed: 60 }))).toBe(false);
  });

  test("borrowed minutes are not earned and break the day", () => {
    // 75 allowed of which 15 were borrowed: the own limit is 60.
    expect(dayUnderLimit(day({ used: 60, allowed: 75, borrowed: 15 }))).toBe(true);
    expect(dayUnderLimit(day({ used: 61, allowed: 75, borrowed: 15 }))).toBe(false);
    // Everything allowed was borrowed: the own limit is zero.
    expect(dayUnderLimit(day({ used: 15, allowed: 15, borrowed: 15 }))).toBe(false);
    expect(dayUnderLimit(day({ used: 0, allowed: 15, borrowed: 15 }))).toBe(true);
    expect(dayUnderLimit(day({ used: 1, allowed: 15, borrowed: 15 }))).toBe(false);
  });

  test("three days at or under the limit in a row", () => {
    const result = computeStreak([day(), day({ used: 60 }), day()]);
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

  test("the best series is remembered past a migration", () => {
    const result = computeStreak([day(), day()], 7);
    expect(result.best).toBe(7);
    // A fresh store with no days keeps the saved best.
    expect(computeStreak([], 7).best).toBe(7);
  });

  test("yesterday over the limit is not a broken series today", () => {
    const result = computeStreak([day({ used: 90 }), day()]);
    expect(result.count).toBe(1);
    expect(result.broke).toBe(false);
  });

  test("the browser uses the same numbers as the guard", () => {
    // Yesterday left 20 minutes over: today allows its own limit, its earned
    // minutes and that carry. The browser has no credit of its own, so no
    // credit column is added on top.
    const days: LedgerDay[] = [
      { day: "2026-12-01", budget: 60, earned: 0, used: 40, borrowed: 0 },
      { day: "2026-12-02", budget: 60, earned: 10, used: 0, borrowed: 0 },
    ];
    const rows = streakDaysFromLedger(days, 60, 90, "2026-12-02");
    expect(rows.map((row) => row.day)).toEqual(["2026-12-01", "2026-12-02"]);
    expect(rows[0].allowed).toBe(60);
    expect(rows[1].allowed).toBe(90);
  });

  test("a day over the limit is debt for tomorrow", () => {
    const days: LedgerDay[] = [
      { day: "2026-12-01", budget: 60, earned: 0, used: 90, borrowed: 0 },
      { day: "2026-12-02", budget: 60, earned: 0, used: 31, borrowed: 0 },
    ];
    const rows = streakDaysFromLedger(days, 60, 90, "2026-12-02");
    // 30 minutes of debt come off today's 60; 31 minutes are already too much.
    expect(rows[1].allowed).toBe(30);
    expect(dayUnderLimit(rows[1])).toBe(false);
    expect(dayUnderLimit({ ...rows[1], used: 30 })).toBe(true);
  });

  test("debt stops at the maximum", () => {
    const days: LedgerDay[] = [
      { day: "2026-12-01", budget: 60, earned: 0, used: 300, borrowed: 0 },
      { day: "2026-12-02", budget: 60, earned: 0, used: 0, borrowed: 0 },
    ];
    expect(streakDaysFromLedger(days, 60, 90, "2026-12-02")[1].allowed).toBe(0);
  });

  test("borrowed minutes travel in the day's row", () => {
    const days: LedgerDay[] = [
      { day: "2026-12-01", budget: 60, earned: 0, used: 75, borrowed: 15 },
    ];
    const rows = streakDaysFromLedger(days, 60, 90, "2026-12-01");
    // 60 own minutes plus the 15 borrowed ones, exactly as the guard allows.
    expect(rows[0].allowed).toBe(75);
    expect(rows[0].borrowed).toBe(15);
    expect(dayUnderLimit(rows[0])).toBe(false);
  });

  test("a day without a record keeps the carry and counts as unused", () => {
    const days: LedgerDay[] = [
      { day: "2026-12-01", budget: 60, earned: 0, used: 30, borrowed: 0 },
      { day: "2026-12-03", budget: 60, earned: 0, used: 0, borrowed: 0 },
    ];
    const rows = streakDaysFromLedger(days, 60, 90, "2026-12-03");
    expect(rows.map((row) => row.day)).toEqual(["2026-12-01", "2026-12-02", "2026-12-03"]);
    expect(rows[1].used).toBe(0);
    expect(rows[1].allowed).toBe(90);
    expect(rows[2].allowed).toBe(90);
    expect(computeStreak(rows).count).toBe(3);
  });

  test("an empty ledger gives no rows", () => {
    expect(streakDaysFromLedger([], 60, 90, "2026-12-02")).toEqual([]);
  });

  test("labels and the friendly note", () => {
    expect(streakLabel(1)).toBe("1 Tag unter Limit");
    expect(streakLabel(4)).toBe("4 Tage unter Limit");
    expect(streakLabel(0)).toBe("Noch keine Serie");
    expect(streakNote({ count: 0, best: 4, today: false, broke: true })).toContain("Gestern war stark");
    expect(streakNote({ count: 2, best: 4, today: true, broke: false })).toContain("Weiter so");
  });
});
