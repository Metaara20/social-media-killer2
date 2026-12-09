/**
 * When does the guard cover the screen, and when is a locked window open?
 *
 * This is the pure decision behind `GuardService.evaluate()`: the phone asks
 * every two seconds what should be in front, and this answers with one of
 * six things — nothing, the pause for a fresh opening, the breathing pause
 * during use, a short low-time hint, the lock screen, or a screen the person
 * opened on purpose (alternatives, vocabulary).
 *
 * The order matters: a locked window (night, school) beats everything, a
 * screen the person is working on stays, and only then come pause and lock.
 * Mirrored in `android/.../GuardService.java`; keep the two in step.
 */

export type OverlayKind = "none" | "block" | "open" | "breath" | "hint" | "alternative" | "pause";

export type OverlayReason = "" | "locked" | "open" | "break" | "hint5" | "hint1";

export interface OverlayInput {
  /** Is a party running? Nothing is covered then, not even the lock. */
  partyActive?: boolean;
  /** Is the app in front one of the watched apps? */
  inWatchedApp: boolean;
  /** Minutes left in that group, never below zero. */
  left: number;
  /** Has the app just come to the front? */
  freshEntry: boolean;
  /** Is the opening pause switched on? */
  pauseEnabled: boolean;
  /** Time since the opening pause was last shown. */
  msSincePause: number;
  /** Coming back inside this window skips the pause again. */
  pauseSkipMs: number;
  /** Minutes between breathing pauses; 0 = off. */
  breakEveryMinutes: number;
  /** Time since the last breathing pause ended. */
  msSinceBreak: number;
  /** Has the 5-minute hint already been shown for this visit? */
  hintFiveShown: boolean;
  /** Has the 1-minute hint already been shown for this visit? */
  hintOneShown: boolean;
  /** Is a night or school window open right now? */
  window?: "" | "quiet" | "school";
  /** What is showing right now, so a pause is not rebuilt every tick. */
  current: OverlayKind;
}

export interface OverlayDecision {
  kind: OverlayKind;
  reason: OverlayReason;
  /** For `hint`: which remaining-minutes mark triggered it. */
  hintMinutes?: number;
}

const NONE: OverlayDecision = { kind: "none", reason: "" };
const LOCKED: OverlayDecision = { kind: "block", reason: "locked" };

export function decideOverlay(input: OverlayInput): OverlayDecision {
  if (input.partyActive) return NONE;
  if (!input.inWatchedApp) return NONE;

  // A locked window opens even in the middle of a pause or an alternative.
  if (input.window === "quiet" || input.window === "school") return LOCKED;

  // A pause or an alternative already on screen stays until the person
  // answers it; rebuilding it every two seconds is what made the vocabulary
  // card vanish right after the tap. Same step as the service: before the
  // empty account and before the fresh opening.
  if (
    !input.freshEntry &&
    (input.current === "open" ||
      input.current === "breath" ||
      input.current === "pause" ||
      input.current === "alternative")
  ) {
    return NONE;
  }

  // No time left: the lock screen replaces every pause.
  if (input.left <= 0) return LOCKED;

  if (input.freshEntry) {
    const skip = Math.max(0, input.pauseSkipMs);
    if (input.pauseEnabled && input.msSincePause >= skip) {
      return { kind: "open", reason: "open" };
    }
    // A fresh visit starts its own break clock; no breath on the same tick.
    // The service falls through to the hint checks here, which is the same
    // thing on entry, so keep the order and let them run.
  }

  const every = Math.max(0, input.breakEveryMinutes);
  if (every > 0 && input.msSinceBreak >= every * 60_000) {
    return { kind: "breath", reason: "break" };
  }

  if (input.left <= 1 && !input.hintOneShown) {
    return { kind: "hint", reason: "hint1", hintMinutes: 1 };
  }
  if (input.left <= 5 && !input.hintFiveShown) {
    return { kind: "hint", reason: "hint5", hintMinutes: 5 };
  }

  return NONE;
}

/* --------------------------------------------------------- quiet window */

export const MINUTES_PER_DAY = 24 * 60;

/** Minutes since midnight for a clock time. */
export function minutesOfDay(hour: number, minute = 0): number {
  const h = Math.max(0, Math.min(23, Math.round(hour)));
  const m = Math.max(0, Math.min(59, Math.round(minute)));
  return h * 60 + m;
}

/**
 * Is `at` (minutes since midnight) inside `[from, to)`?
 *
 * A window over midnight wraps: 23:00–07:00 contains 00:09 and 06:59, but not
 * 22:59 or 07:00. A window where start equals end is empty.
 */
export function inWindow(from: number, to: number, at: number): boolean {
  const start = ((Math.round(from) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const end = ((Math.round(to) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  const now = ((Math.round(at) % MINUTES_PER_DAY) + MINUTES_PER_DAY) % MINUTES_PER_DAY;
  if (start === end) return false;
  if (start < end) return now >= start && now < end;
  return now >= start || now < end;
}

/** The old hour-only helper, kept for callers that have no minutes. */
export function inQuietWindow(hour: number, start: number, end: number): boolean {
  return inWindow(minutesOfDay(start), minutesOfDay(end), minutesOfDay(hour));
}

export interface WindowSettings {
  quietEnabled: boolean;
  quietStart: number;
  quietStartMinute?: number;
  quietEnd: number;
  quietEndMinute?: number;
  schoolEnabled: boolean;
  schoolStart: number;
  schoolStartMinute?: number;
  schoolEnd: number;
  schoolEndMinute?: number;
}

/** Is the guard inside a locked window at this time of day? */
export function lockedWindow(date: Date, settings: WindowSettings): "quiet" | "school" | "" {
  const at = minutesOfDay(date.getHours(), date.getMinutes());
  if (
    settings.quietEnabled &&
    inWindow(
      minutesOfDay(settings.quietStart, settings.quietStartMinute ?? 0),
      minutesOfDay(settings.quietEnd, settings.quietEndMinute ?? 0),
      at,
    )
  ) {
    return "quiet";
  }
  if (
    settings.schoolEnabled &&
    inWindow(
      minutesOfDay(settings.schoolStart, settings.schoolStartMinute ?? 0),
      minutesOfDay(settings.schoolEnd, settings.schoolEndMinute ?? 0),
      at,
    )
  ) {
    return "school";
  }
  return "";
}
