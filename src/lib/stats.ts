/**
 * The numbers behind the statistics screen: what an app on one day did, what
 * this week held, and the one sentence that compares it with last week.
 */

export interface StatApp {
  pkg: string;
  label: string;
  opens: number;
  resisted: number;
  used: number;
}

export interface StatDay {
  day: string;
  earned: number;
  used: number;
  apps: StatApp[];
}

export interface Totals {
  opens: number;
  resisted: number;
  saved: number;
  used: number;
  earned: number;
}

/** What one resisted opening was probably worth, from the app's own average. */
export function savedMinutes(app: StatApp): number {
  const average = app.opens > 0 ? app.used / app.opens : 2;
  return Math.round(app.resisted * Math.max(1, average));
}

export function dayTotals(days: StatDay[]): Totals {
  const totals: Totals = { opens: 0, resisted: 0, saved: 0, used: 0, earned: 0 };
  for (const day of days) {
    totals.earned += day.earned;
    totals.used += day.used;
    for (const app of day.apps) {
      totals.opens += app.opens;
      totals.resisted += app.resisted;
      totals.saved += savedMinutes(app);
    }
  }
  return totals;
}

/** "45 Min", "2 h 10 Min", "3 h" — compact enough for a tile and a sentence. */
export function shortSpan(minutes: number): string {
  const whole = Math.max(0, Math.round(minutes));
  if (whole < 60) return `${whole} Min`;
  const hours = Math.floor(whole / 60);
  const rest = whole % 60;
  return rest > 0 ? `${hours} h ${rest} Min` : `${hours} h`;
}

/**
 * One honest sentence. Empty when there is no earlier week to compare with,
 * so the screen can stay quiet instead of inventing a baseline.
 */
export function compareWeeks(thisWeekUsed: number, lastWeekUsed: number, hasLastWeek: boolean): string {
  if (!hasLastWeek) return "";
  const difference = Math.round(lastWeekUsed) - Math.round(thisWeekUsed);
  if (difference === 0) return "Diese Woche genauso viel wie letzte Woche";
  if (difference > 0) return `Diese Woche ${shortSpan(difference)} weniger als letzte Woche`;
  return `Diese Woche ${shortSpan(-difference)} mehr als letzte Woche`;
}
