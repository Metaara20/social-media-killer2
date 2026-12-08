/**
 * The party rules, without a screen in the way.
 *
 * A party is a short, deliberate window in which the guard covers nothing:
 * no opening pause, no breathing break, no night lock, no limit. The app
 * still counts the minutes, but they are credited back afterwards, so a party
 * never turns into debt and never breaks the streak.
 */

export const PARTY_DURATIONS = [2, 4, 6] as const;
export type PartyDuration = (typeof PARTY_DURATIONS)[number];

/** Ten quiet seconds between choosing a party and it really starting. */
export const PARTY_WAIT_SECONDS = 10;

/** A soft vibration this long before the end. */
export const PARTY_WARN_MINUTES = 5;

export interface PartySession {
  startedAt: number;
  endsAt: number;
  minutes: number;
}

const pad = (value: number): string => `${value}`.padStart(2, "0");

export function dayKeyOf(date: Date): string {
  return `${date.getFullYear()}-${pad(date.getMonth() + 1)}-${pad(date.getDate())}`;
}

/** Monday of the week the day belongs to. Parties are counted per week. */
export function weekStart(day: string): string {
  const [year, month, date] = day.split("-").map(Number);
  const value = new Date(year, (month ?? 1) - 1, date ?? 1);
  const offset = (value.getDay() + 6) % 7; // Monday = 0
  value.setDate(value.getDate() - offset);
  return dayKeyOf(value);
}

/** How many parties were started in the same week as `day`. */
export function partiesThisWeek(log: string[], day: string): number {
  const start = weekStart(day);
  return log.filter((entry) => weekStart(entry) === start).length;
}

export function canStartParty(log: string[], day: string, maxPerWeek: number): boolean {
  const max = Math.max(0, Math.round(maxPerWeek));
  return max > 0 && partiesThisWeek(log, day) < max;
}

export function partyEndsAt(startedAt: number, hours: number): number {
  return startedAt + Math.max(0, hours) * 3_600_000;
}

export function partyRemainingMs(endsAt: number, now: number): number {
  return Math.max(0, endsAt - now);
}

export function partyIsActive(party: PartySession | null, now: number): boolean {
  return !!party && party.endsAt > now;
}

/** True once, in the five minutes before the end. */
export function partyWarnDue(endsAt: number, now: number, warned: boolean): boolean {
  if (warned) return false;
  const left = partyRemainingMs(endsAt, now);
  return left > 0 && left <= PARTY_WARN_MINUTES * 60_000;
}

/** Minutes a party has run so far, never more than it was booked for. */
export function partyElapsedMinutes(party: PartySession, now: number): number {
  const elapsed = Math.round((Math.min(now, party.endsAt) - party.startedAt) / 60_000);
  return Math.max(0, Math.min(party.minutes, elapsed));
}

/**
 * Minutes of a party that fall inside [from, to]. A party can cross midnight:
 * the part before midnight belongs to yesterday's statistics, the rest to
 * today, and only the part that really happened is credited.
 */
export function partyOverlapMinutes(startedAt: number, endsAt: number, from: number, to: number): number {
  const start = Math.max(startedAt, from);
  const end = Math.min(endsAt, to);
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return 0;
  return Math.max(0, Math.round((end - start) / 60_000));
}

/**
 * What a party gives back: the watched usage that happened while it ran, and
 * never more than the party itself. Normal scrolling after the party stays on
 * the normal account.
 */
export function partyCredit(usedDuringParty: number, partyMinutes: number): number {
  const used = Math.max(0, Math.round(usedDuringParty));
  const booked = Math.max(0, Math.round(partyMinutes));
  return Math.min(used, booked);
}

export function partyDurationLabel(minutes: number): string {
  return `${Math.round(minutes)} Std.`;
}
