import { describe, expect, test } from "bun:test";
import {
  compareWeeks,
  dayBreakdown,
  dayTotals,
  latestTime,
  nightsAfterMidnight,
  partyMinutes,
  savedMinutes,
  shortSpan,
  weeklyReview,
  type StatApp,
  type StatDay,
} from "../src/lib/stats";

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

describe("one day, in plain words", () => {
  test("a Sunday with much use and little earned adds up", () => {
    // 30 limit, 8 training, 2 learning, 15 borrowed, 12 debt from Saturday.
    // Allowed: 30 + 8 + 2 + 15 − 12 = 43; 71 minutes used.
    const split = dayBreakdown({
      limit: 30,
      earnedTraining: 8,
      earnedAlt: 2,
      borrowed: 15,
      carry: 0,
      debt: 12,
      used: 71,
      allowed: 43,
    });
    expect(split.allowed).toBe(43);
    expect(split.rest).toBe(-28);
    expect(split.over).toBe(28);
    expect(split.gap).toBe(0);
    expect(split.sentence).toBe(
      "30 Limit + 8 Training + 2 Lernen + 15 geborgt − 12 Schulden von gestern = 43 erlaubt, 71 benutzt → 28 Minuten über dem Limit (15 geborgt).",
    );
  });

  test("borrowed minutes and learning are not hidden any more", () => {
    // The old screen showed only 8 earned and 71 used, so the day looked broken.
    const split = dayBreakdown({
      limit: 30,
      earnedTraining: 8,
      earnedAlt: 0,
      borrowed: 15,
      carry: 0,
      debt: 0,
      used: 30,
      allowed: 53,
    });
    expect(split.parts).toContainEqual({ label: "Geborgt", value: 15 });
    expect(split.parts).toContainEqual({ label: "Rest", value: 23 });
    expect(split.sentence).toContain("15 geborgt");
  });

  test("a fresh day without a guard reading still has an allowance", () => {
    const split = dayBreakdown({
      limit: 30,
      earnedTraining: 0,
      earnedAlt: 0,
      borrowed: 0,
      carry: 7,
      debt: 0,
      used: 0,
    });
    expect(split.allowed).toBe(37);
    expect(split.sentence).toBe("30 Limit + 7 Übertrag = 37 erlaubt, 0 benutzt → 37 Minuten übrig.");
    expect(split.parts).toContainEqual({ label: "Rest", value: 37 });
  });

  test("party credit is a part of the day, not a gap", () => {
    // A party lasted an hour, 20 minutes of it were really used. Only those
    // 20 minutes came back as credit; the hour itself is not a second source.
    const split = dayBreakdown({
      limit: 30,
      earnedTraining: 0,
      earnedAlt: 0,
      borrowed: 0,
      carry: 0,
      debt: 0,
      partyCredit: 20,
      used: 45,
      allowed: 50,
    });
    expect(split.allowed).toBe(50);
    expect(split.rest).toBe(5);
    expect(split.gap).toBe(0);
    expect(split.parts).toContainEqual({ label: "Party", value: 20 });
    expect(split.sentence).toContain("20 Party");
  });

  test("an allowance that does not match the parts leaves a gap", () => {
    const split = dayBreakdown({
      limit: 30,
      earnedTraining: 8,
      earnedAlt: 0,
      borrowed: 0,
      carry: 0,
      debt: 0,
      used: 20,
      allowed: 44,
    });
    expect(split.gap).toBe(6);
  });
});

describe("the weekly review", () => {
  test("it compares the week with the baseline and names episodes", () => {
    // 70 minutes a day instead of 184: 798 minutes saved in seven days.
    const review = weeklyReview(490, 7, 184, 45);
    expect(review.saved).toBe(798);
    expect(review.text).toBe("Diese Woche 13 h 18 Min weniger als dein Schnitt (3 h 4 Min/Tag)");
    expect(review.episodes).toBe(17);
    expect(review.average).toBe(70);
  });

  test("more than the baseline is said as plainly", () => {
    const review = weeklyReview(2100, 7, 184, 45);
    expect(review.saved).toBe(-812);
    expect(review.text).toContain("mehr als dein Schnitt");
    expect(review.episodes).toBe(0);
  });

  test("a zero baseline stays quiet instead of inventing one", () => {
    expect(weeklyReview(100, 7, 0, 45).text).toBe("");
  });

  test("latest time and nights after midnight come from the days", () => {
    const days = [
      day({ day: "2026-12-01", late: "22:10", night: 0 }),
      day({ day: "2026-12-02", late: "00:41", night: 1 }),
      day({ day: "2026-12-03", late: "23:58", night: 1 }),
    ];
    expect(latestTime(days)).toBe("23:58");
    expect(nightsAfterMidnight(days)).toBe(2);
  });

  test("party time is added without counting as normal use", () => {
    expect(partyMinutes([day({ party: 30 }), day({ party: 15 })])).toBe(45);
    expect(partyMinutes([day()])).toBe(0);
  });
});
