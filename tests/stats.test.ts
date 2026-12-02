import { describe, expect, test } from "bun:test";
import { compareWeeks, dayTotals, savedMinutes, shortSpan, type StatApp, type StatDay } from "../src/lib/stats";

const app = (patch: Partial<StatApp> = {}): StatApp => ({
  pkg: "com.zhiliaoapp.musically",
  label: "TikTok",
  opens: 4,
  resisted: 2,
  used: 40,
  ...patch,
});

const day = (patch: Partial<StatDay> = {}): StatDay => ({
  day: "2026-12-01",
  earned: 10,
  used: 30,
  apps: [app()],
  ...patch,
});

describe("statistics", () => {
  test("saved time uses the app's own average opening", () => {
    // 40 minutes over 4 openings = 10 minutes each, resisted twice.
    expect(savedMinutes(app())).toBe(20);
  });

  test("without openings a resisted one still counts as two minutes", () => {
    expect(savedMinutes(app({ opens: 0, used: 0, resisted: 1 }))).toBe(2);
  });

  test("a day adds apps, earned and used", () => {
    const totals = dayTotals([day(), day({ day: "2026-12-02", earned: 5, used: 10, apps: [app({ opens: 2, resisted: 1, used: 20 })] })]);
    expect(totals.opens).toBe(6);
    expect(totals.resisted).toBe(3);
    expect(totals.used).toBe(40);
    expect(totals.earned).toBe(15);
    expect(totals.saved).toBe(30);
  });

  test("short spans stay readable", () => {
    expect(shortSpan(0)).toBe("0 Min");
    expect(shortSpan(45)).toBe("45 Min");
    expect(shortSpan(60)).toBe("1 h");
    expect(shortSpan(130)).toBe("2 h 10 Min");
  });

  test("the weekly sentence names the real difference", () => {
    expect(compareWeeks(50, 180, true)).toBe("Diese Woche 2 h 10 Min weniger als letzte Woche");
    expect(compareWeeks(120, 60, true)).toBe("Diese Woche 1 h mehr als letzte Woche");
    expect(compareWeeks(60, 60, true)).toBe("Diese Woche genauso viel wie letzte Woche");
  });

  test("without an earlier week there is no sentence at all", () => {
    expect(compareWeeks(60, 0, false)).toBe("");
  });
});
