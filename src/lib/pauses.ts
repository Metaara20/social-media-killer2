/**
 * The opening pause, the intent question and the scroll brake.
 *
 * All three are plain numbers so the settings screen, the browser preview and
 * the Android guard can agree on them without sharing a clock.
 */

/** From this opening on, "Weiter" waits another minute. */
export const OPEN_WAIT_AFTER = 5;
export const OPEN_WAIT_SECONDS = 60;

/** The pause grows in five-second steps up to its cap. */
export const GROW_STEP_SECONDS = 5;
export const GROW_MAX_SECONDS = 45;

/** The longest opening pause of the day. First opening = one step. */
export function growingPause(openCount: number, step = GROW_STEP_SECONDS, max = GROW_MAX_SECONDS): number {
  const count = Math.max(1, Math.floor(openCount));
  const size = Math.max(1, Math.round(step));
  const cap = Math.max(size, Math.round(max));
  return Math.min(cap, count * size);
}

export function waitAfterOpenings(openCount: number): number {
  return Math.max(0, Math.floor(openCount)) >= OPEN_WAIT_AFTER ? OPEN_WAIT_SECONDS : 0;
}

/**
 * How long the pause holds. While it grows, the configured base is replaced
 * by the day's growing value; otherwise the base is used as it is.
 */
export function openHoldSeconds(openCount: number, baseSeconds: number, grow: boolean, growMax: number): number {
  const base = Math.max(3, Math.round(baseSeconds));
  if (!grow) return Math.min(15, base);
  return Math.max(3, growingPause(openCount, GROW_STEP_SECONDS, growMax));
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

/* ---------------------------------------------------------- scroll brake */

export const SCROLL_HINT_MINUTES = 10;
export const SCROLL_BREATH_MINUTES = 20;
export const SCROLL_BREATH_SECONDS = 15;
/** After the forced pause, a fresh opening asks again for this long. */
export const SCROLL_COOLDOWN_MINUTES = 3;

export type ScrollStage = "none" | "hint" | "breath";

/** How long the current visit has been scrolling without a real break. */
export function scrollStage(continuousMinutes: number): ScrollStage {
  if (continuousMinutes >= SCROLL_BREATH_MINUTES) return "breath";
  if (continuousMinutes >= SCROLL_HINT_MINUTES) return "hint";
  return "none";
}
