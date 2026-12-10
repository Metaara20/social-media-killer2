import { describe, expect, test } from "bun:test";
import {
  COUNTDOWN_SECONDS,
  START_READY,
  beginCountdown,
  canCancel,
  countdownTick,
  counts,
  finishCountdown,
  type StartState,
} from "../src/lib/countdown";

/** Runs the whole gate the way the camera does: one tick per second. */
function runGate(): StartState[] {
  let state = beginCountdown();
  const seen: StartState[] = [state];
  while (state.phase === "count") {
    state = countdownTick(state);
    seen.push(state);
  }
  seen.push(finishCountdown(state));
  return seen;
}

describe("start countdown", () => {
  test("it goes 3, 2, 1, Los and only then counts", () => {
    const steps = runGate();
    expect(steps.map((step) => step.phase)).toEqual([
      "count",
      "count",
      "count",
      "go",
      "running",
    ]);
    expect(steps.slice(0, 3).map((step) => step.left)).toEqual([3, 2, 1]);
    expect(COUNTDOWN_SECONDS).toBe(3);
  });

  test("nothing counts before Los", () => {
    const steps = runGate();
    for (const step of steps.filter((item) => item.phase !== "running")) {
      expect(counts(step)).toBe(false);
    }
    expect(counts(steps[steps.length - 1])).toBe(true);
    expect(counts(START_READY)).toBe(false);
  });

  test("the countdown can be cancelled, the run cannot", () => {
    const counting = beginCountdown();
    const go = countdownTick(countdownTick(countdownTick(counting)));
    expect(go.phase).toBe("go");
    expect(canCancel(counting)).toBe(true);
    expect(canCancel(go)).toBe(true);
    expect(canCancel(finishCountdown(go))).toBe(false);
  });

  test("a tick outside the countdown changes nothing", () => {
    expect(countdownTick(START_READY)).toEqual(START_READY);
    const running = finishCountdown(countdownTick(countdownTick(countdownTick(beginCountdown()))));
    expect(countdownTick(running)).toEqual(running);
  });
});
