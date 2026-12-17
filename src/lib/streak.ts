/**
 * "X Tage unter Limit": one number, built only from days that already
 * happened. A day counts when the watched apps stayed under what the day
 * allowed.
 */

export interface StreakDay {
  day: string;
  used: number;
  /** Minutes the day allowed (limit + earned, plus any free credit). */
  allowed: number;
  /** Part of `allowed` that was borrowed. It does not count as a good day. */
  borrowed?: number;
  /** False for a gap day the ledger filled in: the calendar shows "no data". */
  recorded?: boolean;
}

export interface StreakOptions {
  /** One joker per Monday-based week keeps the series after one missed day. */
  joker?: boolean;
}

export interface StreakResult {
  /** Consecutive days under the limit, ending today. */
  count: number;
  /** The best series ever seen, including today. */
  best: number;
  /** Is today still under the limit? */
  today: boolean;
  /** Yesterday was under, today is not: the series just broke. */
  broke: boolean;
}

/**
 * A day counts when it stayed inside its own limit. Using the limit up
 * exactly still counts; borrowed minutes do not, because they are not
 * earned. The old `used < allowed` broke the series of everyone who used
 * the last minute.
 */
export function dayUnderLimit(day: StreakDay): boolean {
  const own = Math.max(0, Math.round(day.allowed) - Math.max(0, Math.round(day.borrowed ?? 0)));
  const used = Math.max(0, Math.round(day.used));
  if (own <= 0) return used === 0;
  return used <= own;
}

/** Monday of the week a YYYY-MM-DD day belongs to. Weeks start on Monday. */
export function weekStartOf(day: string): string {
  const date = parseKey(day);
  if (!date) return day;
  date.setDate(date.getDate() - ((date.getDay() + 6) % 7));
  return keyOf(date);
}

/**
 * The missed days a joker covers: one per Monday-based week, always the first
 * missed day of that week. A second miss in the same week ends the series.
 * Weeks reset on Monday through the week key itself.
 */
export function jokerDays(days: StreakDay[], enabled: boolean): Set<string> {
  const forgiven = new Set<string>();
  if (!enabled) return forgiven;
  const usedWeeks = new Set<string>();
  for (const row of days) {
    if (dayUnderLimit(row)) continue;
    const week = weekStartOf(row.day);
    if (usedWeeks.has(week)) continue;
    usedWeeks.add(week);
    forgiven.add(row.day);
  }
  return forgiven;
}

/**
 * `days` is chronological and its last entry is today. A day that is over
 * the limit ends the series, including today — the friendly message is the
 * caller's job. With `joker`, the first missed day of each week is forgiven;
 * it keeps the series alive but does not add a day.
 */
export function computeStreak(days: StreakDay[], best = 0, options: StreakOptions = {}): StreakResult {
  const forgiven = jokerDays(days, options.joker === true);
  const last = days.length > 0 ? days[days.length - 1] : null;
  const today = last ? dayUnderLimit(last) : false;
  const todayForgiven = last ? forgiven.has(last.day) : false;
  let count = 0;
  for (let index = days.length - 1; index >= 0; index -= 1) {
    const row = days[index];
    if (dayUnderLimit(row)) count += 1;
    else if (!forgiven.has(row.day)) break;
  }
  const yesterdayRow = days.length > 1 ? days[days.length - 2] : null;
  const yesterdayGood = yesterdayRow ? dayUnderLimit(yesterdayRow) || forgiven.has(yesterdayRow.day) : false;
  return {
    count,
    best: Math.max(Math.max(0, Math.round(best)), count),
    today,
    broke: yesterdayGood && !today && !todayForgiven,
  };
}

const whole = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;

const parseKey = (key: string): Date | null => {
  const parts = key.split("-").map(Number);
  if (parts.length !== 3 || parts.some((part) => !Number.isFinite(part))) return null;
  const [year, month, date] = parts;
  return new Date(year, month - 1, date);
};

const keyOf = (date: Date): string =>
  `${date.getFullYear()}-${`${date.getMonth() + 1}`.padStart(2, "0")}-${`${date.getDate()}`.padStart(2, "0")}`;

/** One day as the app kept it, without the guard's arithmetic. */
export interface LedgerDay {
  day: string;
  /** The day's own limit. */
  budget: number;
  /** Minutes earned that day, by training. */
  earned: number;
  used: number;
  /** Part of `used` that was borrowed. */
  borrowed: number;
}

/**
 * The guard's allowance for every day the app kept, gaps filled in, so the
 * browser counts a day with the same numbers as the phone:
 * limit + earned + borrowed + carry, where a negative carry is the debt from
 * the day before. Exactly the columns the phone's account card shows.
 *
 * The browser grants no credit of its own (no maths minutes, no mails), so
 * the ledger has no credit column; the phone adds its credit inside the
 * guard.
 *
 * `days` may come in any order; the last row is `today`.
 */
export function streakDaysFromLedger(
  days: LedgerDay[],
  budget: number,
  maxDebt: number,
  today: string,
  limit = 120,
): StreakDay[] {
  const records = new Map<string, LedgerDay>();
  for (const day of days) {
    if (parseKey(day.day)) records.set(day.day, day);
  }
  const keys = [...records.keys()].sort();
  if (keys.length === 0) return [];
  const start = parseKey(keys[0]);
  const end = parseKey(today);
  if (!start || !end) return [];

  const rows: StreakDay[] = [];
  let carry = 0;
  const cursor = new Date(start.getTime());
  while (cursor <= end && rows.length < limit) {
    const key = keyOf(cursor);
    const record = records.get(key);
    if (record) {
      const base = Math.max(0, whole(record.budget) + whole(record.earned));
      const used = Math.max(0, whole(record.used));
      const borrowed = Math.max(0, whole(record.borrowed));
      rows.push({
        day: key,
        used,
        // Borrowed minutes are part of what the day allowed; the series takes
        // them out again through `borrowed`.
        allowed: Math.max(0, base + carry + borrowed),
        borrowed,
        recorded: true,
      });
      // What is left of the day is the next day's carry; below zero it is debt.
      carry = Math.max(-Math.max(0, whole(maxDebt)), Math.min(whole(budget), base - used));
    } else {
      rows.push({ day: key, used: 0, allowed: Math.max(0, whole(budget) + carry), borrowed: 0, recorded: false });
    }
    cursor.setDate(cursor.getDate() + 1);
  }
  return rows;
}

export function streakLabel(count: number): string {
  if (count <= 0) return "Noch keine Serie";
  if (count === 1) return "1 Tag unter Limit";
  return `${count} Tage unter Limit`;
}

/** A short, friendly line; never a scolding. */
export function streakNote(result: StreakResult): string {
  if (result.broke) return "Gestern war stark. Heute beginnt eine neue Runde.";
  if (result.today && result.count > 0) return "Weiter so – heute zählt mit.";
  return "Heute ist ein guter Tag für den ersten Punkt.";
}
