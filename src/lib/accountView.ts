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
  /** Most debt the account may hold (optional; the guard owns it). */
  maxDebt?: number;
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
  // The guard's number is the truth; clamping it here would be a second sum.
  const debt = whole(input.debt);
  const paid = Math.max(0, debtStart - debt);
  const free = whole(input.left);
  return {
    ...input,
    rate,
    limit: whole(input.limit),
    carry: whole(input.carry),
    earned: whole(input.earned),
    borrowed: whole(input.borrowed),
    used: whole(input.used),
    allowed: whole(input.allowed),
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

/** One line of the open account card. */
export interface AccountLine {
  label: string;
  /** Signed minutes. All lines without `info` add up to `AccountView.free`. */
  value: number;
  /** Explains the account but does not count in the sum. */
  info?: boolean;
}

/** Sum of the lines that count — always the big number on the card. */
export function breakdownTotal(lines: AccountLine[]): number {
  return lines.reduce((sum, line) => sum + (line.info ? 0 : line.value), 0);
}

/**
 * The open account, line by line, and it always adds up to the big number.
 *
 * The debt may only take what the day really holds: first the minutes earned,
 * carried and borrowed today, then only as much of the limit as there is
 * limit. Everything the day cannot hold any more is named on its own line;
 * that line explains, it does not count. The same goes for usage beyond the
 * limit — it is shown, but the account never goes below zero.
 */
export function accountBreakdown(view: AccountView): AccountLine[] {
  const extras = view.carry + view.earned + view.borrowed;
  const paidByTime = Math.min(view.debtStart, extras);
  const openDebt = view.debtStart - paidByTime;
  const debtFromLimit = Math.min(openDebt, view.limit);
  const rest = openDebt - debtFromLimit;
  // The guard never counts more usage than the day allowed.
  const usedShown = Math.min(view.used, view.allowed);

  const lines: AccountLine[] = [
    { label: "Tageslimit", value: view.limit },
    { label: "Rest von gestern", value: view.carry },
    { label: "verdient heute", value: view.earned },
    { label: "geborgt heute", value: view.borrowed },
  ];
  if (paidByTime > 0) lines.push({ label: "Schulden bezahlt mit deiner Zeit", value: -paidByTime });
  if (debtFromLimit > 0) lines.push({ label: "Schulden vom Limit abgezogen", value: -debtFromLimit });
  lines.push({ label: "schon genutzt", value: -usedShown });

  // Earned minutes can count in every group; name that instead of letting the
  // sum drift away from the number at the top.
  const gap = view.free - breakdownTotal(lines);
  if (gap > 0) lines.push({ label: "verdiente Minuten, die jede Gruppe bekommt", value: gap });
  if (gap < 0) lines.push({ label: "mehr genutzt, als dein Limit hergibt", value: gap });

  if (rest > 0) lines.push({ label: "Schulden, die dein Limit nicht mehr senken", value: rest, info: true });
  if (view.used > usedShown) {
    lines.push({ label: "über deinem Limit genutzt", value: view.used - usedShown, info: true });
  }
  return lines;
}

/**
 * The one account card, line by line, always in the same order.
 *
 * "Heute erlaubt" is limit + earned + carry, as the settings name it. Borrowed
 * minutes get their own line, and the part of the debt that today's allowance
 * has to hold is taken off once. Any shared credit the guard grants on top
 * lands in "Heute erlaubt" so the four counting rows always add up to "Rest".
 * "Schulden gesamt" and "Abzug um Mitternacht" explain, they do not count.
 */
export function accountLines(view: AccountView): AccountLine[] {
  const base = view.limit + view.earned + view.carry;
  const borrowed = view.borrowed;
  const debtTaken = Math.min(view.debtStart, Math.max(0, base) + borrowed);
  const usedShown = Math.min(view.used, Math.max(0, view.allowed));
  // Shared credit (for example the maths minutes) is not part of the three
  // named parts; it still belongs to what the day allows.
  const extra = Math.max(0, view.free + usedShown + debtTaken - borrowed - base);
  const todayAllowed = Math.max(0, base) + extra;
  return [
    { label: "Heute erlaubt", value: todayAllowed },
    { label: "Heute benutzt", value: -usedShown },
    { label: "Heute geborgt", value: borrowed },
    { label: "Schulden aus gestern", value: -debtTaken },
    { label: "Schulden gesamt", value: view.debt, info: true },
    { label: "Abzug um Mitternacht", value: view.debt, info: true },
    { label: "Rest", value: view.free, info: true },
  ];
}

/**
 * The one short line under the ring: how much time is left and, when there
 * is debt, how much is owed. Example: "Noch 42 Min · Schulden 10 Min".
 */
export function accountLine(view: AccountView): string {
  const time = view.free > 0 ? `Noch ${view.free} Min` : "Keine Zeit mehr";
  return view.hasDebt ? `${time} · Schulden ${view.debt} Min` : time;
}

/** What is still open, in one plain sentence. Never a scolding. */
export function debtSentence(view: AccountView): string {
  if (!view.hasDebt) return "Keine Schulden.";
  const fromYesterday = Math.min(view.debtStart, view.debt);
  const fromToday = Math.min(view.borrowed, Math.max(0, view.debt - fromYesterday));
  const parts: string[] = [];
  if (fromYesterday > 0) parts.push(`${fromYesterday} von gestern`);
  if (fromToday > 0) parts.push(`${fromToday} von heute`);
  const split = parts.length > 0 ? `: ${parts.join(", ")}` : "";
  return (
    `Du schuldest ${view.debt} Min${split}. ` +
    "Sie kommen morgen vom Limit weg. Mit Training oder Vokabeln zahlst du sie jetzt ab."
  );
}

/**
 * A credit, said in one line. The guard pays debt first, so most credits are
 * partly or fully a debt payment; the card must say which.
 */
export function creditNote(minutes: number, debtBefore: number, debtAfter: number): string {
  const given = whole(minutes);
  if (given === 0) return "Keine Minuten gutgeschrieben.";
  const paid = Math.max(0, Math.min(given, whole(debtBefore) - whole(debtAfter)));
  const words = given === 1 ? "1 Min gutgeschrieben" : `${given} Min gutgeschrieben`;
  if (paid === 0) return `${words}, nichts für Schulden.`;
  return `${words}, davon ${paid} für Schulden.`;
}

/** 0…1 of the maximum: debt against the debt cap, else usage against the day. */
export function debtBarFraction(view: AccountView): number {
  if (view.hasDebt) {
    const cap = Math.max(0, Math.round(view.maxDebt ?? 0));
    if (cap > 0) return Math.min(1, Math.max(0, view.debt / cap));
    if (view.debtStart > 0) return Math.min(1, Math.max(0, view.debt / view.debtStart));
    return 1;
  }
  if (view.allowed <= 0) return 0;
  return Math.min(1, Math.max(0, view.used / view.allowed));
}

/** ok under 80 %, warn from 80 %, full at the maximum. */
export function debtTone(view: AccountView): "ok" | "warn" | "full" {
  const ratio = debtBarFraction(view);
  if (ratio >= 1) return "full";
  if (ratio >= 0.8) return "warn";
  return "ok";
}

/**
 * How full the ring on the home screen is. Without debt it is the free time
 * left, so it drains as the day is used. With debt it is the part already
 * paid, so it fills while you train.
 */
export function ringFraction(view: AccountView): number {
  if (view.hasDebt) {
    return view.debtStart > 0 ? Math.min(1, Math.max(0, view.paid / view.debtStart)) : 0;
  }
  if (view.allowed <= 0) return 0;
  return Math.min(1, Math.max(0, view.free / view.allowed));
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
