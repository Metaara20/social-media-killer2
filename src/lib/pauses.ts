/**
 * The breathing pauses, their stage and the intent question.
 *
 * Two separate things:
 * - the opening pause when a watched app comes to the front: short, no extra
 *   counter and no second wait on top,
 * - the breathing pause during use: after X minutes in the app.
 *
 * Both share one stage (`stage`) — one "Weiterschauen" makes the next pause
 * five seconds longer, up to the cap — and one timestamp of the last use
 * (`lastEnd`). The stage survives a short break and is reset only by a long
 * break or by midnight.
 *
 * All durations are seconds. The Android guard owns the live state; this file
 * is the pure mirror of its arithmetic, so the rules can be tested in bun.
 */

/* ------------------------------------------------------------- constants */

/** Each "Weiterschauen" adds this much to the next pause. */
export const BREATH_STEP_SECONDS = 5;
/** Longest pause of the day, in seconds (default; the cap is a setting). */
export const BREATH_MAX_DEFAULT = 60;
/** First breathing pause during use, in seconds. */
export const BREATH_BASE_DEFAULT = 10;
/** First opening pause, in seconds. */
export const BREATH_OPEN_DEFAULT = 5;
/** A break this long (minutes) resets the stage. */
export const BREATH_RESET_DEFAULT = 60;
/** One breath: four seconds in, six seconds out. */
export const BREATH_INHALE_SECONDS = 4;
export const BREATH_EXHALE_SECONDS = 6;
export const BREATH_CYCLE_SECONDS = BREATH_INHALE_SECONDS + BREATH_EXHALE_SECONDS;

export type BreathKind = "open" | "breath";

/** What the settings screen writes and the guard reads. */
export interface BreathSettings {
  /** Seconds of the opening pause at stage 0. */
  openSeconds: number;
  /** Seconds of the breathing pause at stage 0. */
  baseSeconds: number;
  /** Seconds added per stage. */
  stepSeconds: number;
  /** Longest pause, never above this. */
  maxSeconds: number;
  /** Minutes without a watched app that reset the stage. */
  resetMinutes: number;
}

export const BREATH_SETTINGS_DEFAULT: BreathSettings = {
  openSeconds: BREATH_OPEN_DEFAULT,
  baseSeconds: BREATH_BASE_DEFAULT,
  stepSeconds: BREATH_STEP_SECONDS,
  maxSeconds: BREATH_MAX_DEFAULT,
  resetMinutes: BREATH_RESET_DEFAULT,
};

/** The stage and the moment the last watched use ended. */
export interface BreathState {
  /** How many times "Weiterschauen" was pressed since the last reset. */
  stage: number;
  /** Timestamp (ms) of the last use of a watched app; 0 = never. */
  lastEnd: number;
  /** Local day (YYYY-MM-DD) of `lastEnd`, for the midnight reset. */
  lastDay: string;
}

export interface BreathInput {
  kind: BreathKind;
  /** Timestamp (ms) of the pause that is about to start. */
  now: number;
  /** Local day (YYYY-MM-DD) at `now`. */
  today: string;
  state: BreathState;
  settings: BreathSettings;
}

export interface BreathPlan {
  /** The stage this pause uses (after a reset it is 0). */
  stage: number;
  /** How long this pause holds, in seconds, never above the cap. */
  seconds: number;
  /** The stage was reset by midnight or by a long break. */
  reset: boolean;
  /** Why the stage was reset, for the debug card. */
  resetReason: "" | "midnight" | "pause";
}

const whole = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;

/** The stage's length for one kind of pause. Never above the cap, never below one second. */
export function breathDuration(kind: BreathKind, stage: number, settings: BreathSettings): number {
  const base = Math.max(1, whole(kind === "open" ? settings.openSeconds : settings.baseSeconds));
  const step = Math.max(0, whole(settings.stepSeconds));
  const cap = Math.max(base, whole(settings.maxSeconds));
  return Math.min(cap, base + Math.max(0, whole(stage)) * step);
}

/**
 * The pause that starts now.
 *
 * The stage stays when the last use is recent — also when the person comes
 * back after five minutes. It resets after `resetMinutes` without a watched
 * app and at midnight. Nothing here can produce a pause above the cap.
 */
export function nextBreath(input: BreathInput): BreathPlan {
  const settings: BreathSettings = {
    openSeconds: Math.max(1, whole(input.settings.openSeconds)),
    baseSeconds: Math.max(1, whole(input.settings.baseSeconds)),
    stepSeconds: Math.max(0, whole(input.settings.stepSeconds)),
    maxSeconds: Math.max(1, whole(input.settings.maxSeconds)),
    resetMinutes: Math.max(0, whole(input.settings.resetMinutes)),
  };
  const state = input.state;
  let stage = Math.max(0, whole(state.stage));
  let resetReason: "" | "midnight" | "pause" = "";

  if (state.lastDay && input.today && state.lastDay !== input.today) {
    stage = 0;
    resetReason = "midnight";
  } else if (state.lastEnd > 0 && settings.resetMinutes > 0) {
    const gap = input.now - state.lastEnd;
    if (gap >= settings.resetMinutes * 60_000) {
      stage = 0;
      resetReason = "pause";
    }
  }

  return {
    stage,
    seconds: breathDuration(input.kind, stage, settings),
    reset: resetReason !== "",
    resetReason,
  };
}

/**
 * "Weiterschauen": the next pause is one step longer. The moment of the last
 * use is updated too, so the reset clock starts now.
 */
export function afterContinue(plan: BreathPlan, now: number, today: string): BreathState {
  return { stage: Math.min(999, Math.max(0, whole(plan.stage)) + 1), lastEnd: now, lastDay: today };
}

/**
 * "Doch nicht" or leaving the app: the stage stays as it is and is not raised.
 * Only the moment of the last use moves.
 */
export function afterClose(state: BreathState, now: number, today: string): BreathState {
  return { stage: Math.max(0, whole(state.stage)), lastEnd: now, lastDay: today };
}

/** Inhale or exhale at this second of the pause. */
export function breathPhase(elapsedSeconds: number): "in" | "out" {
  const at = Math.max(0, whole(elapsedSeconds)) % BREATH_CYCLE_SECONDS;
  return at < BREATH_INHALE_SECONDS ? "in" : "out";
}

/** "Pause 3: 20 s" — the small line that explains the length. */
export function breathLabel(kind: BreathKind, plan: BreathPlan): string {
  if (kind === "open") return plan.stage > 0 ? `Pause ${plan.stage + 1}: ${plan.seconds} s` : `${plan.seconds} s`;
  return `Pause ${plan.stage + 1}: ${plan.seconds} s`;
}

/* --------------------------------------------------------------- intent */

export type IntentChoiceId = "pause" | "message" | "specific" | "bored";

export interface IntentChoice {
  id: IntentChoiceId;
  label: string;
  /** Minutes the visit gets; 0 means: show alternatives instead. */
  minutes: number;
}

export const INTENT_CHOICES: IntentChoice[] = [
  { id: "pause", label: "5 Min Pause", minutes: 5 },
  { id: "message", label: "Nachricht von Freund", minutes: 10 },
  { id: "specific", label: "Etwas Bestimmtes", minutes: 15 },
  { id: "bored", label: "Langeweile", minutes: 0 },
];

export function intentMinutes(id: IntentChoiceId): number {
  return INTENT_CHOICES.find((choice) => choice.id === id)?.minutes ?? 0;
}

/** The visit's own little limit is over, even when the day still has time. */
export function intentExpired(chosenAt: number, minutes: number, now: number): boolean {
  if (minutes <= 0) return false;
  return now >= chosenAt + minutes * 60_000;
}
