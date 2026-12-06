/**
 * When does the guard cover the screen?
 *
 * This is the pure decision behind `GuardService.evaluate()`: the phone asks
 * every two seconds what should be in front, and this answers with one of
 * four things — nothing, the pause for a fresh opening, the scrolling breath
 * break, a short low-time hint, or the lock screen. Keeping it here means the
 * rules can be tested without Android.
 *
 * Mirrored in `android/.../GuardService.java`; keep the two in step.
 */

export type OverlayKind = "none" | "block" | "open" | "breath" | "hint";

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
  /** Minutes between scrolling breath breaks; 0 = off. */
  breakEveryMinutes: number;
  /** Time since the last scrolling break. */
  msSinceBreak: number;
  /** Has the 5-minute hint already been shown for this visit? */
  hintFiveShown: boolean;
  /** Has the 1-minute hint already been shown for this visit? */
  hintOneShown: boolean;
  /** What is showing right now, so a sticky pause is not rebuilt every tick. */
  current: OverlayKind;
}

export interface OverlayDecision {
  kind: OverlayKind;
  reason: OverlayReason;
  /** For `hint`: which remaining-minutes mark triggered it. */
  hintMinutes?: number;
}

const NONE: OverlayDecision = { kind: "none", reason: "" };

export function decideOverlay(input: OverlayInput): OverlayDecision {
  if (input.partyActive) return NONE;
  if (!input.inWatchedApp) return NONE;

  // No time left: the lock screen replaces every pause.
  if (input.left <= 0) return { kind: "block", reason: "locked" };

  // A pause already on screen stays until the person answers it.
  if (input.current === "open" || input.current === "breath") return NONE;

  if (input.freshEntry) {
    const skip = Math.max(0, input.pauseSkipMs);
    if (input.pauseEnabled && input.msSincePause >= skip) {
      return { kind: "open", reason: "open" };
    }
    // A fresh visit starts its own break clock; no break on the same tick.
    return NONE;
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

/** Quiet hours and the school window both mean: nothing opens right now. */
export function inQuietWindow(hour: number, start: number, end: number): boolean {
  if (start === end) return false;
  if (start < end) return hour >= start && hour < end;
  return hour >= start || hour < end;
}

/** Is the guard inside a locked window at this time of day? */
export function lockedWindow(
  date: Date,
  settings: {
    quietEnabled: boolean;
    quietStart: number;
    quietEnd: number;
    schoolEnabled: boolean;
    schoolStart: number;
    schoolEnd: number;
  },
): "quiet" | "school" | "" {
  const hour = date.getHours();
  if (settings.quietEnabled && inQuietWindow(hour, settings.quietStart, settings.quietEnd)) return "quiet";
  if (settings.schoolEnabled && inQuietWindow(hour, settings.schoolStart, settings.schoolEnd)) return "school";
  return "";
}
