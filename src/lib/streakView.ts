import { dayUnderLimit, jokerDays, weekStartOf, type StreakDay } from "./streak";

/**
 * What a day looks like on the week strip and in the calendar. Built only
 * from the same rows the streak uses, so the picture and the number agree.
 */
export type DayMark = "done" | "missed" | "joker" | "today" | "open" | "none";

export interface DayCell {
  /** YYYY-MM-DD, or "" for a blank filler cell in the month grid. */
  day: string;
  /** Single letter for the week strip (M, D, M, D, F, S, S). */
  label: string;
  mark: DayMark;
}

const WEEK_LABELS = ["M", "D", "M", "D", "F", "S", "S"];

const keyOf = (date: Date): string =>
  `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, "0")}-${`${date.getDate()}`.padStart(2, "0")}`;

const parseDay = (day: string): Date | null => {
  const parts = day.split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return null;
  return new Date(parts[0], parts[1] - 1, parts[2]);
};

function markOf(row: StreakDay | undefined, today: string, forgiven: Set<string>): DayMark {
  if (!row || row.recorded === false) return "none";
  if (forgiven.has(row.day)) return "joker";
  if (!dayUnderLimit(row)) return "missed";
  return row.day === today ? "today" : "done";
}

/** Monday to Sunday of the week `today` is in; days after today are "open". */
export function weekStrip(days: StreakDay[], today: string, joker: boolean): DayCell[] {
  const forgiven = jokerDays(days, joker);
  const byDay = new Map(days.map((row) => [row.day, row]));
  const monday = parseDay(weekStartOf(today));
  if (!monday) return [];
  const cells: DayCell[] = [];
  for (let index = 0; index < 7; index += 1) {
    const date = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + index);
    const key = keyOf(date);
    cells.push({
      day: key,
      label: WEEK_LABELS[index],
      mark: key > today ? "open" : markOf(byDay.get(key), today, forgiven),
    });
  }
  return cells;
}

/**
 * One month as a Monday-first grid. Leading and trailing cells have day "".
 * Days without a record or in the future show as "none" (no data).
 */
export function monthCalendar(year: number, month: number, days: StreakDay[], today: string, joker: boolean): DayCell[] {
  const forgiven = jokerDays(days, joker);
  const byDay = new Map(days.map((row) => [row.day, row]));
  const first = new Date(year, month, 1);
  const lead = (first.getDay() + 6) % 7;
  const total = new Date(year, month + 1, 0).getDate();
  const cells: DayCell[] = [];
  for (let index = 0; index < lead; index += 1) cells.push({ day: "", label: "", mark: "none" });
  for (let date = 1; date <= total; date += 1) {
    const key = keyOf(new Date(year, month, date));
    const row = byDay.get(key);
    cells.push({
      day: key,
      label: String(date),
      mark: key > today ? "none" : markOf(row, today, forgiven),
    });
  }
  while (cells.length % 7 !== 0) cells.push({ day: "", label: "", mark: "none" });
  return cells;
}

/** Milestones that get a short, quiet animation on Home. */
export const STREAK_MILESTONES = [3, 7, 14, 30];

export function isMilestone(count: number): boolean {
  return STREAK_MILESTONES.includes(count);
}
