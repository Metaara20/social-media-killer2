/**
 * The one account, written the way a person reads it.
 *
 * The guard owns the numbers: its `debug` snapshot reports limit, carry,
 * earned, borrowed, debt (still owed), used and left. This file only turns
 * those numbers into words, repetitions and a progress bar — it never keeps a
 * second ledger. `remainingDebt` mirrors the guard's one subtraction so the
 * browser preview can show the same thing; the Android app always passes the
 * guard's own `debtLeft`.
 */

export interface AccountNumbers {
  /** Sum of all group limits. */
  limit: number;
  /** Minutes left over from yesterday. */
  carry: number;
  /** Minutes earned today. */
  earned: number;
  /** Minutes borrowed today. */
  borrowed: number;
  /** Debt from yesterday, before today's training. */
  debtStart: number;
  /** Debt still owed right now, straight from the guard. */
  debt: number;
  /** Minutes the watched apps were used today. */
  used: number;
  /** What the groups may use today in total. */
  allowed: number;
  /** What is free right now. */
  left: number;
  /** Minutes one repetition is worth. */
  rate: number;
}

export interface AccountView extends AccountNumbers {
  hasDebt: boolean;
  /** Repetitions still needed to pay the debt. */
  repsLeft: number;
  /** Repetitions that already went into the debt. */
  repsPaid: number;
  /** Minutes of the debt already paid. */
  paid: number;
  /** 0…1, how much of the debt is paid. */
  progress: number;
  /** Minutes free right now (0 while debt is open). */
  free: number;
}

const whole = (value: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0;

/**
 * What is still owed after today's earned minutes, the carry and today's
 * borrows. Mirrors `debtLeft()` in `GuardService.java`.
 */
export function remainingDebt(debtStart: number, earned: number, carry = 0, borrowed = 0): number {
  const pool = whole(earned) + whole(carry) + whole(borrowed) - whole(debtStart);
  return Math.max(0, -pool);
}

/** How many repetitions a number of minutes takes. */
export function repsFor(minutes: number, rate: number): number {
  const step = Math.max(1, Math.round(rate) || 1);
  return Math.ceil(whole(minutes) / step);
}

export function repsLabel(count: number): string {
  return count === 1 ? "1 Liegestütz" : `${count} Liegestütze`;
}

export function accountView(input: AccountNumbers): AccountView {
  const rate = Math.max(1, Math.round(input.rate) || 1);
  const debtStart = whole(input.debtStart);
  const debt = Math.min(debtStart, whole(input.debt));
  const paid = Math.max(0, debtStart - debt);
  const free = whole(input.left);
  return {
    ...input,
    rate,
    debtStart,
    debt,
    left: free,
    paid,
    free,
    hasDebt: debt > 0,
    repsLeft: repsFor(debt, rate),
    repsPaid: repsFor(paid, rate),
    progress: debtStart > 0 ? Math.min(1, paid / debtStart) : 0,
  };
}

/** Big line on the home card and the lock screen. */
export function accountTitle(view: AccountView): string {
  return view.hasDebt ? `Du schuldest noch ${view.debt} Min` : `Noch ${view.free} Min für TikTok & Co.`;
}

/** Small line under it: what one repetition does. */
export function accountSubtitle(view: AccountView): string {
  if (view.hasDebt) return `${repsLabel(view.repsLeft)} bis du wieder frei bist`;
  return `Eine Wiederholung gibt dir ${view.rate} Min`;
}

export function accountProgressLabel(view: AccountView): string {
  if (view.hasDebt) return `${view.paid} von ${view.debtStart} Min abbezahlt`;
  return `${view.free} Min verfügbar`;
}

/** Title of the block screen. */
export function lockTitle(view: AccountView): string {
  return view.hasDebt ? `Du schuldest noch ${view.debt} Min` : "Zeit ist um";
}

/** Subtitle of the block screen: how many reps get you out. */
export function lockRule(view: AccountView, minutesMissing = 0): string {
  if (view.hasDebt) return `${repsLabel(view.repsLeft)} bis du wieder frei bist`;
  const reps = repsFor(Math.max(1, minutesMissing + 1), view.rate);
  return `${repsLabel(reps)} = ${reps * view.rate} Min`;
}

/** The quiet ongoing notification of the guard service. */
export function notificationText(view: AccountView): { title: string; text: string } {
  const text = "Antippen zeigt dein Konto · Trainieren öffnet die Kamera";
  if (view.hasDebt) return { title: `${view.debt} Min Schulden – ${view.repsLeft} Liegestütze`, text };
  return { title: `Noch ${view.free} Min übrig`, text };
}

export interface TrainingSplit {
  /** Minutes the session earned. */
  earned: number;
  /** Of that, minutes that paid debt. */
  paid: number;
  /** Of that, minutes that are free now. */
  free: number;
  /** Debt still open after the session. */
  debtLeft: number;
  /** Repetitions still needed for the rest of the debt. */
  repsLeft: number;
}

/**
 * What a finished session did: debt first, then free time. Matches the guard,
 * whose earned minutes always land in the shared pot first.
 */
export function splitTraining(reps: number, rate: number, debtStart: number): TrainingSplit {
  const step = Math.max(1, Math.round(rate) || 1);
  const earned = whole(reps) * step;
  const start = whole(debtStart);
  const paid = Math.min(earned, start);
  const debtLeft = Math.max(0, start - earned);
  return { earned, paid, free: earned - paid, debtLeft, repsLeft: repsFor(debtLeft, step) };
}

/** The confirmation card's lines. */
export function splitLines(split: TrainingSplit): string[] {
  const lines: string[] = [];
  if (split.paid > 0) lines.push(`davon ${split.paid} Min Schulden bezahlt`);
  if (split.free > 0) lines.push(`${split.free} Min jetzt frei für TikTok & Co.`);
  if (split.debtLeft > 0) {
    lines.push(`noch ${split.debtLeft} Min Schulden offen, ${split.repsLeft} Liegestütze fehlen noch`);
  }
  return lines;
}
