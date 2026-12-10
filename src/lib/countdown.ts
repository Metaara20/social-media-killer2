/**
 * The start gate of one exercise: 3 – 2 – 1 – Los, then the counter runs.
 *
 * The camera component shows the pose and the hint the whole time, but it
 * passes no repetition to the account until the state is "running". Keeping
 * the steps in one pure function makes that rule testable.
 */

export const COUNTDOWN_SECONDS = 3;

export type StartPhase = "ready" | "count" | "go" | "running";

export interface StartState {
  phase: StartPhase;
  /** 3, 2, 1 while counting; 0 otherwise. */
  left: number;
}

export const START_READY: StartState = { phase: "ready", left: 0 };

export function beginCountdown(): StartState {
  return { phase: "count", left: COUNTDOWN_SECONDS };
}

/** One second later: 3 → 2 → 1 → "Los". Other phases do not change. */
export function countdownTick(state: StartState): StartState {
  if (state.phase !== "count") return state;
  const left = Math.round(state.left) - 1;
  return left > 0 ? { phase: "count", left } : { phase: "go", left: 0 };
}

/** "Los" is over; from now on a repetition counts. */
export function finishCountdown(state: StartState): StartState {
  return state.phase === "go" ? { phase: "running", left: 0 } : state;
}

/** True only while the counter may book repetitions. */
export function counts(state: StartState): boolean {
  return state.phase === "running";
}

/** True while "Abbrechen" is allowed. */
export function canCancel(state: StartState): boolean {
  return state.phase === "count" || state.phase === "go";
}
