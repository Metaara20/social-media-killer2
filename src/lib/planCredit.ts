/**
 * The Daily Plan credit rule for the browser preview. Mirror of
 * PlanCredit.java: one confirmed task pays its bonus (default 3 minutes), at
 * most the daily cap, and the same task pays only once a day. On the phone
 * the guard does this; the browser keeps a tiny local record for the preview.
 */
import { dayKey } from "./store";

export const PLAN_CREDIT_KEY = "smk.plan.credit.v1";
export const PLAN_CREDIT_MAX_REMEMBERED = 100;

export interface PlanCreditDay {
  day: string;
  ids: string[];
  minutes: number;
}

export function emptyPlanCredit(day: string): PlanCreditDay {
  return { day, ids: [], minutes: 0 };
}

/**
 * Applies the rule to one task. Returns the whole minutes to give now and the
 * new day record. A task that was already paid today pays nothing again; a
 * task confirmed when the cap is reached is remembered, so it stays paid once.
 */
export function creditPlanTaskInDay(
  id: string,
  state: PlanCreditDay | null,
  day: string,
  bonus: number,
  maxPerDay: number,
): { minutes: number; state: PlanCreditDay } {
  const base = state && state.day === day ? state : emptyPlanCredit(day);
  const ids = [...base.ids];
  const cleanId = `${id ?? ""}`.trim();
  let minutes = 0;
  if (cleanId && !ids.includes(cleanId)) {
    ids.push(cleanId);
    const whole = Number.isFinite(bonus) ? Math.round(bonus) : 0;
    const b = Math.max(0, Math.min(30, whole));
    const cap = Math.max(0, Number.isFinite(maxPerDay) ? Math.round(maxPerDay) : 0);
    const already = Math.max(0, Math.round(base.minutes));
    minutes = Math.max(0, Math.min(b, cap - already));
  }
  while (ids.length > PLAN_CREDIT_MAX_REMEMBERED) ids.shift();
  return {
    minutes,
    state: { day, ids, minutes: Math.max(0, Math.round(base.minutes)) + minutes },
  };
}

function readLocal(): PlanCreditDay | null {
  try {
    if (typeof localStorage === "undefined") return null;
    const raw = localStorage.getItem(PLAN_CREDIT_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlanCreditDay> | null;
    if (!parsed || typeof parsed !== "object" || typeof parsed.day !== "string") return null;
    return {
      day: parsed.day,
      ids: Array.isArray(parsed.ids) ? parsed.ids.filter((value): value is string => typeof value === "string") : [],
      minutes: typeof parsed.minutes === "number" && Number.isFinite(parsed.minutes) ? Math.max(0, parsed.minutes) : 0,
    };
  } catch {
    return null;
  }
}

function writeLocal(state: PlanCreditDay): void {
  try {
    if (typeof localStorage === "undefined") return;
    localStorage.setItem(PLAN_CREDIT_KEY, JSON.stringify(state));
  } catch {
    // private mode: the preview credits once per view, nothing breaks
  }
}

/** Window event: a task credit changed today's paid minutes. */
export const PLAN_CREDIT_EVENT = "smk:plan-credit";

/** Today's plan credit as the app shows it (paid minutes and paid task ids). */
export interface PlanCreditToday {
  day: string;
  paid: number;
  ids: string[];
}

/** Reads today's credit record from the local preview store. */
export function readPlanCreditToday(day: string = dayKey()): PlanCreditToday {
  const local = readLocal();
  if (!local || local.day !== day) return { day, paid: 0, ids: [] };
  return {
    day,
    paid: Math.max(0, Math.round(local.minutes)),
    ids: local.ids.filter((value) => typeof value === "string" && value.length > 0),
  };
}

export interface TaskCreditBadge {
  kind: "open" | "limit" | "paid";
  /** Minutes this task still pays today. */
  minutes: number;
  /** Short text for the badge. */
  label: string;
}

/**
 * Badge for one open task: "+N Min", "Limit erreicht" when today's cap is
 * used up, or "bezahlt" when this task already paid today. N is cut to the
 * minutes still left under the daily cap.
 */
export function taskCreditBadge(
  id: string,
  bonus: number,
  state: PlanCreditToday | null | undefined,
  cap: number,
  day: string = dayKey(),
): TaskCreditBadge {
  const cleanId = `${id ?? ""}`.trim();
  const sameDay = Boolean(state && state.day === day);
  const ids = sameDay && state ? state.ids : [];
  const paidToday = sameDay && state ? Math.max(0, Math.round(state.paid)) : 0;
  if (cleanId && ids.includes(cleanId)) return { kind: "paid", minutes: 0, label: "bezahlt" };
  const room = Math.max(0, Math.max(0, Math.round(cap)) - paidToday);
  if (room <= 0) return { kind: "limit", minutes: 0, label: "Limit erreicht" };
  const wholeBonus = Math.max(0, Math.min(30, Math.round(Number.isFinite(bonus) ? bonus : 0)));
  const minutes = Math.min(wholeBonus, room);
  return { kind: "open", minutes, label: `+${minutes} Min` };
}

/** Note after a ticked task, saying how many minutes went to debt first. */
export function creditNote(text: string, minutes: number, debtMinutes = 0, accountMinutes?: number): string {
  const whole = Math.max(0, Math.round(minutes));
  const debt = Math.min(whole, Math.max(0, Math.round(debtMinutes)));
  const account =
    accountMinutes === undefined ? Math.max(0, whole - debt) : Math.max(0, Math.round(accountMinutes));
  if (whole <= 0) return `„${text}“ erledigt · Tageslimit für Aufgaben erreicht.`;
  if (debt > 0) {
    return account > 0
      ? `„${text}“ erledigt · ${debt} Min tilgen Schulden, ${account} Min aufs Konto.`
      : `„${text}“ erledigt · ${debt} Min tilgen Schulden.`;
  }
  return `„${text}“ erledigt · +${whole} Min für dein Konto.`;
}

/** Browser preview: credits one task for today and remembers it. */
export function creditPlanTaskToday(
  id: string,
  bonus: number,
  maxPerDay: number,
  day: string = dayKey(),
): number {
  const result = creditPlanTaskInDay(id, readLocal(), day, bonus, maxPerDay);
  writeLocal(result.state);
  return result.minutes;
}
