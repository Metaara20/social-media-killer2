import { describe, expect, test } from "bun:test";
import { nextSundayEvening, weeklyBody } from "../src/lib/weeklyNotify";
import { parseState } from "../src/lib/store";

describe("weekly summary on Sunday evening", () => {
  test("from a Monday it plans the coming Sunday at 19:00", () => {
    // 14 December 2026 is a Monday; 20 December 2026 is a Sunday.
    const at = nextSundayEvening(new Date(2026, 11, 14, 10, 0, 0));
    expect(at.getFullYear()).toBe(2026);
    expect(at.getMonth()).toBe(11);
    expect(at.getDate()).toBe(20);
    expect(at.getHours()).toBe(19);
    expect(at.getMinutes()).toBe(0);
  });

  test("on Sunday before 19:00 it stays today", () => {
    const at = nextSundayEvening(new Date(2026, 11, 13, 18, 59, 0));
    expect(at.getDate()).toBe(13);
    expect(at.getHours()).toBe(19);
  });

  test("at 19:00 or later it moves to next Sunday", () => {
    expect(nextSundayEvening(new Date(2026, 11, 13, 19, 0, 0)).getDate()).toBe(20);
    // Saturday night plans the next day.
    const saturday = nextSundayEvening(new Date(2026, 11, 19, 23, 0, 0));
    expect(saturday.getDate()).toBe(20);
    expect(saturday.getHours()).toBe(19);
  });

  test("the hour is a setting, default 19", () => {
    const at = nextSundayEvening(new Date(2026, 11, 14, 10, 0, 0), 20);
    expect(at.getDate()).toBe(20);
    expect(at.getHours()).toBe(20);
    const early = nextSundayEvening(new Date(2026, 11, 13, 19, 30, 0), 20);
    expect(early.getDate()).toBe(13);
    expect(early.getHours()).toBe(20);
    expect(parseState(null).settings.weeklySummaryHour).toBe(19);
    expect(parseState(JSON.stringify({ v: 2, settings: { weeklySummaryHour: 42 } })).settings.weeklySummaryHour).toBe(23);
  });

  test("the message uses the week numbers in plain words", () => {
    expect(weeklyBody({ used: 130, earned: 45, resisted: 6 })).toBe(
      "Diese Woche: 2 h 10 Min in Social Media · 45 Min verdient · 6× doch nicht.",
    );
    expect(weeklyBody({ used: 0, earned: 0, resisted: 0 })).toBe(
      "Diese Woche: 0 Min in Social Media · 0 Min verdient · 0× doch nicht.",
    );
    expect(weeklyBody({ used: -5, earned: 2.4, resisted: 1 })).toContain("0 Min in Social Media");
  });

  test("the weekly summary setting defaults on and migrates", () => {
    expect(parseState(null).settings.weeklySummary).toBe(true);
    expect(parseState(JSON.stringify({ v: 2, settings: { budget: 60 } })).settings.weeklySummary).toBe(true);
    expect(parseState(JSON.stringify({ v: 2, settings: { weeklySummary: false } })).settings.weeklySummary).toBe(false);
  });
});
