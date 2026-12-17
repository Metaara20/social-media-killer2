import type { GateWays } from "./types";

/**
 * The four ways at the gate. Each one can be switched off in the settings,
 * but at least one always stays on: the gate must never become a dead end.
 */
export const ALL_WAYS_ON: GateWays = { breath: true, math: true, vocab: true, mail: true };

export function anyWayOn(ways: GateWays): boolean {
  return ways.breath || ways.math || ways.vocab || ways.mail;
}

/** Reads saved settings; unknown or older values fall back to the defaults. */
export function sanitizeGateWays(raw: unknown, fallback: GateWays = ALL_WAYS_ON): GateWays {
  const safe = anyWayOn(fallback) ? fallback : ALL_WAYS_ON;
  if (!raw || typeof raw !== "object") return { ...safe };
  const value = raw as Partial<Record<keyof GateWays, unknown>>;
  const ways: GateWays = {
    breath: typeof value.breath === "boolean" ? value.breath : safe.breath,
    math: typeof value.math === "boolean" ? value.math : safe.math,
    vocab: typeof value.vocab === "boolean" ? value.vocab : safe.vocab,
    mail: typeof value.mail === "boolean" ? value.mail : safe.mail,
  };
  return anyWayOn(ways) ? ways : { ...safe };
}

/** Toggle one way. Turning off the last remaining way changes nothing. */
export function toggleWay(ways: GateWays, key: keyof GateWays, on: boolean): GateWays {
  const next: GateWays = { ...ways, [key]: on };
  return anyWayOn(next) ? next : { ...ways };
}

/** Fixed order for ties: Atmen, Mathe, Vietnamesisch, Mails. */
export const WAY_ORDER: (keyof GateWays)[] = ["breath", "math", "vocab", "mail"];

export type WayLastUsed = Partial<Record<keyof GateWays, number>>;

/**
 * The way chosen least recently (the "Heute vorgeschlagen" tag). Ties follow
 * the fixed order. `usable` leaves out ways that cannot be chosen right now
 * (switched off, no words due, Google not connected). Nothing is hidden.
 */
export function suggestedWay(
  ways: GateWays,
  lastUsed: WayLastUsed = {},
  usable: Partial<Record<keyof GateWays, boolean>> = {},
): keyof GateWays | null {
  let best: keyof GateWays | null = null;
  let bestAt = Number.POSITIVE_INFINITY;
  for (const key of WAY_ORDER) {
    if (!ways[key] || usable[key] === false) continue;
    const raw = lastUsed[key];
    const at = typeof raw === "number" && Number.isFinite(raw) ? raw : 0;
    if (at < bestAt) {
      best = key;
      bestAt = at;
    }
  }
  return best;
}
