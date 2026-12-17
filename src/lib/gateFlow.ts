/**
 * The one gate flow of the guard, as pure logic.
 *
 * The Android service implements the same table; this file is the readable,
 * tested copy that the documentation and the browser preview use. It has no
 * timers, no Android and no React — only the order of the steps.
 *
 * | From     | Event                    | To      | Note                              |
 * |----------|--------------------------|---------|-----------------------------------|
 * | idle     | ENTER / SESSION          | gate    | an opening, or N minutes in use   |
 * | idle     | SKIP                     | idle    | `skipped: true`, app is usable    |
 * | any      | LOCKED / EMPTY           | idle    | wins over everything, `locked`    |
 * | gate     | SKIP                     | idle    | only inside `pauseSkipMinutes`    |
 * | gate     | CHOOSE_BREATH            | breathe | way 1                             |
 * | gate     | CHOOSE_MATH              | math    | way 2                             |
 * | gate     | CHOOSE_VOCAB             | vocab   | way 3, three due Vietnamese words |
 * | gate     | CHOOSE_MAIL              | mail    | way 4, only when Gmail is linked  |
 * | breathe  | STEP_DONE                | why     | step finished                     |
 * | math     | STEP_DONE                | why     | step finished                     |
 * | vocab    | STEP_DONE                | why     | step finished                     |
 * | mail     | STEP_DONE                | why     | step finished                     |
 * | breathe  | STEP_CANCEL              | gate    | back to the ways                  |
 * | math     | STEP_CANCEL              | gate    | back to the ways                  |
 * | vocab    | STEP_CANCEL              | gate    | back to the ways                  |
 * | mail     | STEP_CANCEL              | gate    | back to the ways                  |
 * | any step | SCREEN_OFF / SCREEN_ON   | same    | never drops a running step        |
 * | why      | WHY_DONE / WHY_SKIP      | done    | `done` means the app may be used  |
 * | why      | STEP_CANCEL              | gate    | back to the three ways            |
 * | done     | ENTER / SESSION          | gate    | the next visit starts again       |
 * | any      | RESET                    | idle    | remembers the exit time           |
 * | any      | other                    | same    | unknown events change nothing     |
 *
 * `why` is left out when the setting is off: a finished step goes to `done`
 * at once. `vocab` is only reachable when the course is on and words are due;
 * `mail` is only reachable when Gmail is connected. Which ways are switched
 * on in the settings is decided by the caller (see `gateWays.ts`).
 *
 * Caller contract: send RESET when the watched app goes to the background,
 * and give the returned `lastExitAt` back as `opts.lastExitAt` next time. The
 * `locked` state is the lock screen with "Zeit zurückholen"; it is not part of
 * this flow and never lets the visit through.
 */

export type GatePhase = "idle" | "gate" | "breathe" | "math" | "vocab" | "mail" | "why" | "done";

export type GateEvent =
  | "ENTER"
  | "SESSION"
  | "SKIP"
  | "LOCKED"
  | "EMPTY"
  | "CHOOSE_BREATH"
  | "CHOOSE_MATH"
  | "CHOOSE_VOCAB"
  | "CHOOSE_MAIL"
  | "STEP_DONE"
  | "STEP_CANCEL"
  | "WHY_DONE"
  | "WHY_SKIP"
  | "SCREEN_OFF"
  | "SCREEN_ON"
  | "RESET";

/** Why the lock screen is up instead of the flow. */
export type LockReason = "night" | "school" | "empty";

export interface GateState {
  phase: GatePhase;
  /** The lock screen is up; no way through. */
  locked: boolean;
  reason: LockReason | null;
  /** The screen went off during the current step. */
  screenOff: boolean;
  /** An opening inside the skip window went straight through. */
  skipped: boolean;
  /** When the last visit ended, so the next SKIP can be judged. */
  lastExitAt: number | null;
}

export interface GateOptions {
  /** Now in milliseconds. */
  now: number;
  /** When the last visit ended, if known. */
  lastExitAt: number | null;
  /** Coming back inside this many minutes skips the gate. Default 5. */
  pauseSkipMinutes: number;
  /** Ask "Warum öffnest du …?" after a finished way. Default true. */
  whyEnabled: boolean;
  /** The "Vietnamesisch (3 Wörter)" way exists. Default false. */
  vocabEnabled: boolean;
  /** The "5 E-Mails aufräumen" way exists. Default false. */
  mailEnabled: boolean;
  /** Which window is locked, when the caller sends LOCKED. */
  lockReason?: Exclude<LockReason, "empty">;
}

export const GATE_IDLE: GateState = {
  phase: "idle",
  locked: false,
  reason: null,
  screenOff: false,
  skipped: false,
  lastExitAt: null,
};

/** A fresh state after the given exit time. */
export function initialGate(lastExitAt: number | null = null): GateState {
  return { ...GATE_IDLE, lastExitAt };
}

const running: GatePhase[] = ["breathe", "math", "vocab", "mail"];

/** A step that can be finished or cancelled. */
export function isRunningStep(state: GateState): boolean {
  return running.includes(state.phase);
}

function options(partial: Partial<GateOptions>): GateOptions {
  return {
    now: partial.now ?? 0,
    lastExitAt: partial.lastExitAt ?? null,
    pauseSkipMinutes: Math.max(0, partial.pauseSkipMinutes ?? 5),
    whyEnabled: partial.whyEnabled ?? true,
    vocabEnabled: partial.vocabEnabled ?? false,
    mailEnabled: partial.mailEnabled ?? false,
    lockReason: partial.lockReason ?? "night",
  };
}

function insideSkip(state: GateState, opts: GateOptions): boolean {
  const exited = state.lastExitAt ?? opts.lastExitAt;
  if (exited === null) return false;
  if (opts.pauseSkipMinutes <= 0) return false;
  const since = opts.now - exited;
  return since >= 0 && since < opts.pauseSkipMinutes * 60_000;
}

/**
 * One event, one new state. A no-op returns the same object, so callers can
 * compare with `===` and skip a redraw.
 */
export function nextGate(state: GateState, event: GateEvent, partial: Partial<GateOptions> = {}): GateState {
  const opts = options(partial);

  // The lock screen wins over every step, the pause and the question.
  if (event === "LOCKED") {
    return {
      ...state,
      phase: "idle",
      locked: true,
      reason: opts.lockReason ?? "night",
      screenOff: false,
      skipped: false,
    };
  }
  if (event === "EMPTY") {
    return { ...state, phase: "idle", locked: true, reason: "empty", screenOff: false, skipped: false };
  }
  if (event === "RESET") {
    return { ...GATE_IDLE, lastExitAt: opts.now };
  }
  if (event === "SCREEN_OFF") {
    return state.screenOff ? state : { ...state, screenOff: true };
  }
  if (event === "SCREEN_ON") {
    return state.screenOff ? { ...state, screenOff: false } : state;
  }

  if (event === "SKIP") {
    if (state.phase !== "idle" && state.phase !== "gate") return state;
    if (!insideSkip(state, opts)) return state;
    return { ...state, phase: "idle", locked: false, reason: null, skipped: true };
  }

  if (event === "ENTER" || event === "SESSION") {
    if (state.phase === "idle" || state.phase === "done") {
      return { ...state, phase: "gate", locked: false, reason: null, skipped: false };
    }
    return state;
  }

  if (event === "CHOOSE_BREATH" || event === "CHOOSE_MATH" || event === "CHOOSE_VOCAB" || event === "CHOOSE_MAIL") {
    if (state.phase !== "gate") return state;
    const phase: GatePhase =
      event === "CHOOSE_BREATH"
        ? "breathe"
        : event === "CHOOSE_MATH"
          ? "math"
          : event === "CHOOSE_VOCAB"
            ? "vocab"
            : "mail";
    if (phase === "mail" && !opts.mailEnabled) return state;
    if (phase === "vocab" && !opts.vocabEnabled) return state;
    return { ...state, phase, skipped: false };
  }

  if (event === "STEP_DONE") {
    if (!isRunningStep(state)) return state;
    return { ...state, phase: opts.whyEnabled ? "why" : "done", screenOff: false };
  }

  if (event === "STEP_CANCEL") {
    if (
      state.phase !== "breathe" &&
      state.phase !== "math" &&
      state.phase !== "vocab" &&
      state.phase !== "mail" &&
      state.phase !== "why"
    ) {
      return state;
    }
    return { ...state, phase: "gate", screenOff: false };
  }

  if (event === "WHY_DONE" || event === "WHY_SKIP") {
    if (state.phase !== "why") return state;
    return { ...state, phase: "done", screenOff: false };
  }

  return state;
}

/** The step name the debug card shows: "Ablauf: Tor → Atmen → Warum → App". */
export function stepLabel(state: GateState): "Tor" | "Atmen" | "Rechnen" | "Vokabeln" | "Mails" | "Warum" | "App" {
  if (state.locked) return "Tor";
  switch (state.phase) {
    case "gate":
      return "Tor";
    case "breathe":
      return "Atmen";
    case "math":
      return "Rechnen";
    case "vocab":
      return "Vokabeln";
    case "mail":
      return "Mails";
    case "why":
      return "Warum";
    default:
      return "App";
  }
}

/** The whole flow as one line, for the debug card. */
export function flowLine(state: GateState): string {
  const steps = ["Tor", "Atmen", "Warum", "App"];
  const current = state.locked ? "Tor" : stepLabel(state);
  return `Ablauf: ${steps.join(" → ")} · jetzt: ${current}`;
}
