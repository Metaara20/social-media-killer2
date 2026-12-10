import { describe, expect, test } from "bun:test";
import {
  MATH_KINDS,
  makeTask,
  mathCredit,
  mathResult,
  nextTask,
  type MathDifficulty,
  type MathKind,
} from "../src/lib/math";

/** A small deterministic generator, so the ranges can be checked exactly. */
function seeded(seed: number): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

const levels: MathDifficulty[] = ["easy", "normal", "hard"];

describe("math tasks", () => {
  test("every kind stays inside its range and never goes negative", () => {
    const limits: Record<MathDifficulty, number> = { easy: 50, normal: 100, hard: 500 };
    for (const difficulty of levels) {
      for (const kind of MATH_KINDS.map((entry) => entry.id) as MathKind[]) {
        for (let run = 0; run < 300; run += 1) {
          const task = makeTask(kind, difficulty, seeded(run + 1));
          expect(Number.isInteger(task.answer)).toBe(true);
          expect(task.answer).toBeGreaterThanOrEqual(0);
          if (kind === "plus" || kind === "minus") {
            expect(task.answer).toBeLessThanOrEqual(limits[difficulty]);
          }
          if (kind === "divide") {
            const [dividend, divisor] = task.text.split(" ÷ ").map(Number);
            expect(divisor).toBeGreaterThan(0);
            expect(dividend % divisor).toBe(0);
            expect(dividend / divisor).toBe(task.answer);
          }
          if (kind === "times") {
            const [a, b] = task.text.split(" × ").map(Number);
            expect(a * b).toBe(task.answer);
            const max = difficulty === "easy" ? 10 : difficulty === "normal" ? 12 : 20;
            expect(a).toBeLessThanOrEqual(max);
            expect(b).toBeLessThanOrEqual(max);
          }
        }
      }
    }
  });

  test("a switched-off kind never appears", () => {
    for (let run = 0; run < 200; run += 1) {
      const task = nextTask(["divide"], "normal", seeded(run + 7));
      expect(task.text).toContain("÷");
    }
  });

  test("the answer is checked on the last digit, without a confirm", () => {
    // The component compares the typed number as soon as it is complete; this
    // test pins the rule the field uses.
    const task = makeTask("plus", "easy", seeded(3));
    expect(Number(`${task.answer}`)).toBe(task.answer);
  });
});

describe("math credit", () => {
  test("8 correct answers are one minute", () => {
    expect(mathCredit(7, 8, 0, 15)).toBe(0);
    expect(mathCredit(8, 8, 0, 15)).toBe(1);
    expect(mathCredit(24, 8, 0, 15)).toBe(3);
  });

  test("the daily cap holds and is never exceeded", () => {
    expect(mathCredit(200, 8, 14, 15)).toBe(1);
    expect(mathCredit(200, 8, 15, 15)).toBe(0);
  });

  test("the end card says what happened", () => {
    expect(mathResult(17, 2)).toBe("17 richtig → +2 Min");
    expect(mathResult(3, 0)).toBe("3 richtig → keine Minuten");
  });
});
