import { describe, expect, test } from "bun:test";
import { computeStreak, jokerDays, weekStartOf, type StreakDay } from "../src/lib/streak";
import { monthCalendar, weekStrip, isMilestone } from "../src/lib/streakView";

const good = (day: string): StreakDay => ({ day, used: 30, allowed: 60, borrowed: 0, recorded: true });
const bad = (day: string): StreakDay => ({ day, used: 90, allowed: 60, borrowed: 0, recorded: true });

describe("the joker day", () => {
  test("weeks start on Monday", () => {
    // 2026-12-13 is a Sunday and belongs to the week of Monday 2026-12-07.
    expect(weekStartOf("2026-12-13")).toBe("2026-12-07");
    expect(weekStartOf("2026-12-14")).toBe("2026-12-14");
    expect(weekStartOf("2026-12-20")).toBe("2026-12-14");
  });

  test("one missed day per week keeps the series alive", () => {
    const days = [
      good("2026-12-07"),
      good("2026-12-08"),
      bad("2026-12-09"),
      good("2026-12-10"),
      good("2026-12-11"),
      good("2026-12-12"),
      good("2026-12-13"),
    ];
    // Without the joker the miss ends the series at 4.
    expect(computeStreak(days).count).toBe(4);
    expect(computeStreak(days, 0, { joker: true }).count).toBe(6);
    expect([...jokerDays(days, true)]).toEqual(["2026-12-09"]);
    expect(jokerDays(days, false).size).toBe(0);
  });

  test("a second missed day in the same week ends the series", () => {
    const days = [
      good("2026-12-07"),
      bad("2026-12-08"),
      good("2026-12-09"),
      bad("2026-12-10"),
      good("2026-12-11"),
      good("2026-12-12"),
      good("2026-12-13"),
    ];
    // The first miss uses the joker, the second one breaks: 11, 12, 13 count.
    expect(computeStreak(days, 0, { joker: true }).count).toBe(3);
    expect([...jokerDays(days, true)]).toEqual(["2026-12-08"]);
  });

  test("the joker resets on Monday", () => {
    const days = [
      good("2026-12-07"),
      good("2026-12-08"),
      good("2026-12-09"),
      good("2026-12-10"),
      good("2026-12-11"),
      bad("2026-12-12"),
      good("2026-12-13"),
      // New week: the joker is free again.
      bad("2026-12-14"),
      good("2026-12-15"),
    ];
    const result = computeStreak(days, 0, { joker: true });
    expect([...jokerDays(days, true)]).toEqual(["2026-12-12", "2026-12-14"]);
    // 15 + 13 + 11 + 10 + 9 + 8 + 7 count; the two joker days keep the run alive without adding a day.
    expect(result.count).toBe(7);
    expect(result.today).toBe(true);
  });

  test("a missed today can still be covered by the joker", () => {
    const days = [good("2026-12-13"), good("2026-12-14"), bad("2026-12-15")];
    const plain = computeStreak(days);
    expect(plain.count).toBe(0);
    expect(plain.broke).toBe(true);
    const forgiven = computeStreak(days, 0, { joker: true });
    expect(forgiven.count).toBe(2);
    expect(forgiven.today).toBe(false);
    expect(forgiven.broke).toBe(false);
  });

  test("a day at the limit still counts without needing the joker", () => {
    const days: StreakDay[] = [
      { day: "2026-12-14", used: 60, allowed: 60, borrowed: 0 },
      { day: "2026-12-15", used: 60, allowed: 60, borrowed: 0 },
    ];
    expect(computeStreak(days, 0, { joker: true }).count).toBe(2);
    expect(jokerDays(days, true).size).toBe(0);
  });
});

describe("week strip and month calendar", () => {
  const days: StreakDay[] = [
    { day: "2026-12-07", used: 20, allowed: 60, borrowed: 0, recorded: true },
    { day: "2026-12-08", used: 80, allowed: 60, borrowed: 0, recorded: true },
    { day: "2026-12-14", used: 30, allowed: 60, borrowed: 0, recorded: true },
  ];

  test("the week strip marks done, missed, joker, today and open", () => {
    const strip = weekStrip(days, "2026-12-15", true);
    expect(strip.map((cell) => cell.day)).toEqual([
      "2026-12-14",
      "2026-12-15",
      "2026-12-16",
      "2026-12-17",
      "2026-12-18",
      "2026-12-19",
      "2026-12-20",
    ]);
    expect(strip[0].mark).toBe("done");
    // Today has no row yet, so there is no data for it; the next days are open.
    expect(strip[1].mark).toBe("none");
    expect(strip[2].mark).toBe("open");
    expect(strip[6].mark).toBe("open");

    const withToday = [...days, { day: "2026-12-15", used: 30, allowed: 60, borrowed: 0, recorded: true }];
    const lit = weekStrip(withToday, "2026-12-15", true);
    expect(lit[1].mark).toBe("today");
  });

  test("the joker shows in the strip and the calendar", () => {
    const strip = weekStrip(days, "2026-12-13", true);
    expect(strip.find((cell) => cell.day === "2026-12-08")?.mark).toBe("joker");
    const stripOff = weekStrip(days, "2026-12-13", false);
    expect(stripOff.find((cell) => cell.day === "2026-12-08")?.mark).toBe("missed");

    const cells = monthCalendar(2026, 11, days, "2026-12-15", true);
    expect(cells.length % 7).toBe(0);
    const byDay = new Map(cells.map((cell) => [cell.day, cell.mark]));
    expect(byDay.get("2026-12-07")).toBe("done");
    expect(byDay.get("2026-12-08")).toBe("joker");
    expect(byDay.get("2026-12-14")).toBe("done");
    expect(byDay.get("2026-12-15")).toBe("none");
    expect(byDay.get("2026-12-01")).toBe("none");
  });

  test("milestones are 3, 7, 14 and 30", () => {
    expect([3, 7, 14, 30].every(isMilestone)).toBe(true);
    expect([0, 1, 2, 6, 8, 15, 31].every((count) => !isMilestone(count))).toBe(true);
  });
});
