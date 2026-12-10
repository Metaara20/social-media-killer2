/**
 * Mental arithmetic in the style of Zetamac: one task at a time, the answer
 * is checked on the last digit, and only correct answers pay.
 *
 * The same rules live in `GuardService.java` (`showMathOverlay`), because the
 * game runs in the phone's overlay. This file is the pure mirror, so the
 * ranges and the credit can be tested in bun.
 */

export type MathKind = "plus" | "minus" | "times" | "divide";
export type MathDifficulty = "easy" | "normal" | "hard";

export const MATH_KINDS: { id: MathKind; label: string; sign: string }[] = [
  { id: "plus", label: "Plus", sign: "+" },
  { id: "minus", label: "Minus", sign: "−" },
  { id: "times", label: "Mal", sign: "×" },
  { id: "divide", label: "Geteilt", sign: "÷" },
];

export const MATH_SECONDS = [60, 120, 180];
export const MATH_DIFFICULTY_LABEL: Record<MathDifficulty, string> = {
  easy: "Leicht",
  normal: "Normal",
  hard: "Schwer",
};

/** Upper bound for plus and minus, by difficulty. */
const RANGE: Record<MathDifficulty, { sum: number; factor: number }> = {
  easy: { sum: 50, factor: 10 },
  normal: { sum: 100, factor: 12 },
  hard: { sum: 500, factor: 20 },
};

export interface MathTask {
  text: string;
  answer: number;
}

export type Random = () => number;

const pick = (min: number, max: number, rng: Random): number =>
  Math.min(max, Math.max(min, min + Math.floor(rng() * (max - min + 1))));

/**
 * One task. No negative result, no division by zero, and every division is
 * whole: the dividend is built from the quotient, not guessed.
 */
export function makeTask(kind: MathKind, difficulty: MathDifficulty, rng: Random = Math.random): MathTask {
  const range = RANGE[difficulty];
  if (kind === "times") {
    const a = pick(1, range.factor, rng);
    const b = pick(1, range.factor, rng);
    return { text: `${a} × ${b}`, answer: a * b };
  }
  if (kind === "divide") {
    const divisor = pick(2, range.factor, rng);
    const quotient = pick(1, range.factor, rng);
    return { text: `${divisor * quotient} ÷ ${divisor}`, answer: quotient };
  }
  const a = pick(1, Math.max(2, range.sum - 1), rng);
  if (kind === "minus") {
    const b = pick(1, range.sum, rng);
    const big = Math.max(a, b);
    const small = Math.min(a, b);
    return { text: `${big} − ${small}`, answer: big - small };
  }
  // The sum itself stays inside the range, not just each number.
  const b = pick(1, Math.max(1, range.sum - a), rng);
  return { text: `${a} + ${b}`, answer: a + b };
}

/** A task of one of the switched-on kinds; plus when none is left. */
export function nextTask(kinds: MathKind[], difficulty: MathDifficulty, rng: Random = Math.random): MathTask {
  const usable = kinds.length > 0 ? kinds : (["plus"] as MathKind[]);
  return makeTask(usable[pick(0, usable.length - 1, rng)], difficulty, rng);
}

/** Minutes for the correct answers, never above the daily cap. */
export function mathCredit(correct: number, perCorrect: number, alreadyToday: number, cap: number): number {
  const step = Math.max(1, Math.round(perCorrect));
  const safeCap = Math.max(0, Math.round(cap));
  const used = Math.max(0, Math.round(alreadyToday));
  const wanted = Math.floor(Math.max(0, Math.round(correct)) / step);
  return Math.max(0, Math.min(wanted, safeCap - used));
}

/** "17 richtig → +2 Min" — the end card's one line. */
export function mathResult(correct: number, minutes: number): string {
  const right = Math.max(0, Math.round(correct));
  return `${right} ${right === 1 ? "richtig" : "richtig"} → ${minutes > 0 ? `+${minutes} Min` : "keine Minuten"}`;
}
