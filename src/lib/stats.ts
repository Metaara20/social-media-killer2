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
  /** All minutes earned that day: training plus learning, maths and mail. */
  earned: number;
  /** The part that came from training. */
  earnedTraining?: number;
  /** The part that came from learning, maths or mail. */
  earnedAlt?: number;
  /** Minutes carried over from yesterday. */
  carry?: number;
  /** Minutes borrowed that day. */
  borrowed?: number;
  /** Debt from yesterday that came off that day. */
  debt?: number;
  /** Sum of the group limits that day. */
  limit?: number;
  /** Minutes a finished party was credited back that day. */
  partyCredit?: number;
  used: number;
  apps: StatApp[];
  /** What the day allowed, when the guard knew it. */
  allowed?: number;
  /** Latest clock time a watched app was in front, e.g. "23:41". */
  late?: string;
  /** 1 when a watched app was used between midnight and five. */
  night?: number;
  /** Minutes spent in the party mode that day. */
  party?: number;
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

export interface DayBreakdownInput {
  limit: number;
  earnedTraining: number;
  earnedAlt: number;
  borrowed: number;
  carry: number;
  debt: number;
  /** Minutes a finished party was credited back. */
  partyCredit?: number;
  used: number;
  /** What the guard recorded for that day, when it knew it. */
  allowed?: number;
}

export interface DayBreakdown {
  limit: number;
  earnedTraining: number;
  earnedAlt: number;
  borrowed: number;
  carry: number;
  debt: number;
  partyCredit: number;
  used: number;
  allowed: number;
  /** allowed − used; negative means over the limit. */
  rest: number;
  /** Minutes over the limit, 0 when the day stayed inside it. */
  over: number;
  parts: { label: string; value: number }[];
  sentence: string;
  /** Recorded allowance minus the parts; not zero means the numbers do not add up. */
  gap: number;
}

const minutes = (value: number): number => (Number.isFinite(value) ? Math.round(value) : 0);

/**
 * One day, in the order a person reads it: limit, what was earned, what was
 * borrowed, what came from yesterday, what was used, what is left. The same
 * numbers as `budgetRows` on the phone, so a line that does not add up points
 * at a real fault instead of a display quirk.
 */
export function dayBreakdown(input: DayBreakdownInput): DayBreakdown {
  const limit = Math.max(0, minutes(input.limit));
  const earnedTraining = Math.max(0, minutes(input.earnedTraining));
  const earnedAlt = Math.max(0, minutes(input.earnedAlt));
  const borrowed = Math.max(0, minutes(input.borrowed));
  const carry = Math.max(0, minutes(input.carry));
  const debt = Math.max(0, minutes(input.debt));
  const partyCredit = Math.max(0, minutes(input.partyCredit ?? 0));
  const used = Math.max(0, minutes(input.used));
  const sum = limit + earnedTraining + earnedAlt + borrowed + carry + partyCredit - debt;
  const recorded = Math.max(0, minutes(input.allowed ?? 0));
  const allowed = recorded > 0 ? recorded : Math.max(0, sum);
  const rest = allowed - used;

  const parts: { label: string; value: number }[] = [
    { label: "Limit", value: limit },
    { label: "Training", value: earnedTraining },
    { label: "Lernen", value: earnedAlt },
  ];
  if (borrowed > 0) parts.push({ label: "Geborgt", value: borrowed });
  if (carry > 0) parts.push({ label: "Übertrag", value: carry });
  if (partyCredit > 0) parts.push({ label: "Party", value: partyCredit });
  if (debt > 0) parts.push({ label: "Schulden", value: -debt });
  parts.push({ label: "Verbraucht", value: used });
  parts.push({ label: rest >= 0 ? "Rest" : "Über dem Limit", value: Math.abs(rest) });

  const plus = [`${limit} Limit`];
  if (earnedTraining > 0) plus.push(`${earnedTraining} Training`);
  if (earnedAlt > 0) plus.push(`${earnedAlt} Lernen`);
  if (borrowed > 0) plus.push(`${borrowed} geborgt`);
  if (carry > 0) plus.push(`${carry} Übertrag`);
  if (partyCredit > 0) plus.push(`${partyCredit} Party`);
  let sentence = plus.join(" + ");
  if (debt > 0) sentence += ` − ${debt} Schulden von gestern`;
  sentence += ` = ${allowed} erlaubt, ${used} benutzt`;
  const word = (value: number) => (value === 1 ? "Minute" : "Minuten");
  if (rest > 0) {
    sentence += ` → ${rest} ${word(rest)} übrig`;
  } else if (rest === 0) {
    sentence += " → genau das Limit genutzt";
  } else {
    sentence += ` → ${-rest} ${word(-rest)} über dem Limit`;
    if (borrowed > 0) sentence += ` (${borrowed} geborgt)`;
  }

  return {
    limit,
    earnedTraining,
    earnedAlt,
    borrowed,
    carry,
    debt,
    partyCredit,
    used,
    allowed,
    rest,
    over: Math.max(0, -rest),
    parts,
    sentence: `${sentence}.`,
    gap: recorded > 0 ? recorded - sum : 0,
  };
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

/** The latest time a watched app was in front, or "" when unknown. */
export function latestTime(days: StatDay[]): string {
  let latest = "";
  for (const day of days) {
    if (day.late && day.late > latest) latest = day.late;
  }
  return latest;
}

/** Nights with a watched app after midnight. */
export function nightsAfterMidnight(days: StatDay[]): number {
  return days.reduce((sum, day) => sum + (day.night ? 1 : 0), 0);
}

/** Minutes of party time in a set of days. */
export function partyMinutes(days: StatDay[]): number {
  return days.reduce((sum, day) => sum + Math.max(0, Math.round(day.party ?? 0)), 0);
}

export interface WeeklyReview {
  /** Minutes saved against the baseline (negative = more than before). */
  saved: number;
  /** The one sentence, empty when there is no baseline. */
  text: string;
  /** How many episodes of the user's series the saved time equals. */
  episodes: number;
  /** Average minutes per day in the window. */
  average: number;
}

/**
 * "Diese Woche 6 Std. weniger als dein Schnitt (3 Std. 4 Min./Tag)". The
 * baseline is what the day looked like before the app (184 minutes by
 * default), `dayCount` is the window the minutes belong to.
 */
export function weeklyReview(
  weekUsed: number,
  dayCount: number,
  baselineDaily: number,
  episodeMinutes: number,
): WeeklyReview {
  const days = Math.max(1, Math.round(dayCount));
  const baseline = Math.max(0, Math.round(baselineDaily));
  const used = Math.max(0, Math.round(weekUsed));
  const average = Math.round(used / days);
  const saved = Math.round(baseline * days - used);
  let text = "";
  if (baseline > 0) {
    if (saved > 0) {
      text = `Diese Woche ${shortSpan(saved)} weniger als dein Schnitt (${shortSpan(baseline)}/Tag)`;
    } else if (saved < 0) {
      text = `Diese Woche ${shortSpan(-saved)} mehr als dein Schnitt (${shortSpan(baseline)}/Tag)`;
    } else {
      text = `Diese Woche genau dein Schnitt (${shortSpan(baseline)}/Tag)`;
    }
  }
  const episode = Math.max(0, Math.round(episodeMinutes));
  return {
    saved,
    text,
    episodes: episode > 0 ? Math.floor(Math.max(0, saved) / episode) : 0,
    average,
  };
}
