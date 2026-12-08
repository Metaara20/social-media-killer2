/**
 * The small guards in front of the things that would otherwise make cheating
 * easy: a PIN, the ten-second pause before deleting, and the thirty-second
 * pause before a limit grows or an app leaves the list.
 *
 * The PIN lives as a short hash in the same local storage as the rest. It
 * stops a quick tap, not someone with the phone and a debugger — the native
 * guard remains the only account either way.
 */

export const RESET_WAIT_SECONDS = 10;
export const LIMIT_WAIT_SECONDS = 30;

export function sanitizePin(input: string): string {
  return input.replace(/\D/g, "").slice(0, 6);
}

export function isValidPin(pin: string): boolean {
  return /^\d{4,6}$/.test(pin.replace(/\D/g, ""));
}

/** FNV-1a with a fixed salt, as base36. A deterrent, never a secret. */
export function hashPin(pin: string): string {
  const text = `smk:${sanitizePin(pin)}`;
  let hash = 0x811c9dc5;
  for (let index = 0; index < text.length; index += 1) {
    hash ^= text.charCodeAt(index);
    hash = Math.imul(hash, 0x01000193) >>> 0;
  }
  return hash.toString(36);
}

export function pinMatches(saved: string, pin: string): boolean {
  if (!saved || !isValidPin(pin)) return false;
  return hashPin(pin) === saved;
}

/** A growing limit or a removed app only takes effect after the wait. */
export function needsWait(next: number, previous: number): boolean {
  return next > previous;
}

export function secondsLeft(until: number, now: number): number {
  return Math.max(0, Math.ceil((until - now) / 1000));
}

const PIN_PROMPT_KEY = "smk.pinPrompt.v1";

/** Offer the PIN once, and only while none is set. */
export function shouldOfferPin(pin: string, seen: boolean): boolean {
  return !pin && !seen;
}

export function pinPromptSeen(): boolean {
  try {
    return typeof localStorage === "undefined" || localStorage.getItem(PIN_PROMPT_KEY) === "done";
  } catch {
    return true;
  }
}

export function markPinPromptSeen(): void {
  try {
    localStorage.setItem(PIN_PROMPT_KEY, "done");
  } catch {
    // private mode: the question simply comes back next start
  }
}
