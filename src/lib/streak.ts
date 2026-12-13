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

/**
 * `days` is chronological and its last entry is today. A day that is over
 * the limit ends the series, including today — the friendly message is the
 * caller's job.
 */
export function computeStreak(days: StreakDay[], best = 0): StreakResult {
  const today = days.length > 0 ? dayUnderLimit(days[days.length - 1]) : false;
  let count = 0;
  for (let index = days.length - 1; index >= 0; index -= 1) {
    if (!dayUnderLimit(days[index])) break;
    count += 1;
  }
  if (!today) count = 0;
  const yesterday = days.length > 1 ? dayUnderLimit(days[days.length - 2]) : false;
  return {
    count,
    best: Math.max(Math.max(0, Math.round(best)), count),
    today,
    broke: yesterday && !today,
  };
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
