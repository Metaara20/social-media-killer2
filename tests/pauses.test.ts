import { describe, expect, test } from "bun:test";
import {
  BREATH_CYCLE_SECONDS,
  BREATH_EXHALE_SECONDS,
  BREATH_INHALE_SECONDS,
  BREATH_SETTINGS_DEFAULT,
  INTENT_CHOICES,
  afterClose,
  afterContinue,
  breathDuration,
  breathLabel,
  breathPhase,
  intentExpired,
  intentMinutes,
  nextBreath,
  type BreathSettings,
  type BreathState,
} from "../src/lib/pauses";

const minutes = (value: number): number => value * 60_000;
const settings: BreathSettings = { ...BREATH_SETTINGS_DEFAULT };
const fresh: BreathState = { stage: 0, lastEnd: 0, lastDay: "" };
const at = new Date(2026, 11, 9, 14, 0).getTime();

const plan = (patch: Partial<Parameters<typeof nextBreath>[0]> = {}) =>
  nextBreath({ kind: "breath", now: at, today: "2026-12-09", state: fresh, settings, ...patch });

describe("the pause stage", () => {
  test("the first pause is ten seconds, then fifteen, twenty …", () => {
    expect(plan().seconds).toBe(10);
    expect(plan({ state: { stage: 1, lastEnd: at - minutes(5), lastDay: "2026-12-09" } }).seconds).toBe(15);
    expect(plan({ state: { stage: 2, lastEnd: at - minutes(5), lastDay: "2026-12-09" } }).seconds).toBe(20);
    expect(plan({ state: { stage: 4, lastEnd: at - minutes(5), lastDay: "2026-12-09" } }).seconds).toBe(30);
  });

  test("the cap holds, whatever the stage says", () => {
    expect(plan({ state: { stage: 50, lastEnd: at - minutes(5), lastDay: "2026-12-09" } }).seconds).toBe(60);
    expect(plan({ settings: { ...settings, maxSeconds: 25 }, state: { stage: 9, lastEnd: 0, lastDay: "" } }).seconds).toBe(
      25,
    );
  });

  test("durations are seconds, never milliseconds", () => {
    const value = plan().seconds;
    expect(value).toBeLessThan(600);
    expect(Number.isInteger(value)).toBe(true);
  });

  test("the opening pause has its own base and shares the stage", () => {
    expect(plan({ kind: "open" }).seconds).toBe(5);
    expect(plan({ kind: "open", state: { stage: 2, lastEnd: at - minutes(5), lastDay: "2026-12-09" } }).seconds).toBe(15);
    expect(breathDuration("open", 0, settings)).toBe(5);
  });
});

describe("when the stage resets", () => {
  test("no reset while the last use was short ago", () => {
    const result = plan({ state: { stage: 3, lastEnd: at - minutes(5), lastDay: "2026-12-09" } });
    expect(result.stage).toBe(3);
    expect(result.reset).toBe(false);
  });

  test("no reset one minute before the window ends", () => {
    const result = plan({ state: { stage: 3, lastEnd: at - minutes(29), lastDay: "2026-12-09" } });
    expect(result.reset).toBe(false);
    expect(result.seconds).toBe(25);
  });

  test("a break of at least resetMinutes starts at the base again", () => {
    const result = plan({ state: { stage: 3, lastEnd: at - minutes(30), lastDay: "2026-12-09" } });
    expect(result.reset).toBe(true);
    expect(result.resetReason).toBe("pause");
    expect(result.stage).toBe(0);
    expect(result.seconds).toBe(10);
  });

  test("midnight resets the stage", () => {
    const result = plan({
      now: new Date(2026, 11, 10, 0, 9).getTime(),
      today: "2026-12-10",
      state: { stage: 4, lastEnd: minutes(-1), lastDay: "2026-12-09" },
    });
    expect(result.resetReason).toBe("midnight");
    expect(result.seconds).toBe(10);
  });

  test("a custom reset window is used", () => {
    const short = { ...settings, resetMinutes: 30 };
    expect(plan({ settings: short, state: { stage: 2, lastEnd: at - minutes(30), lastDay: "2026-12-09" } }).stage).toBe(0);
    expect(plan({ settings: short, state: { stage: 2, lastEnd: at - minutes(29), lastDay: "2026-12-09" } }).stage).toBe(2);
  });
});

describe("continue and close", () => {
  test("Weiterschauen raises the stage and moves the last use", () => {
    const first = plan();
    const next = afterContinue(first, at, "2026-12-09");
    expect(next).toEqual({ stage: 1, lastEnd: at, lastDay: "2026-12-09" });
    expect(plan({ state: next }).seconds).toBe(15);
  });

  test("Doch nicht keeps the stage as it is", () => {
    const state: BreathState = { stage: 2, lastEnd: at - minutes(3), lastDay: "2026-12-09" };
    const closed = afterClose(state, at, "2026-12-09");
    expect(closed.stage).toBe(2);
    expect(closed.lastEnd).toBe(at);
  });

  test("the small line shows the stage and the seconds", () => {
    expect(breathLabel("breath", plan({ state: { stage: 2, lastEnd: at - minutes(5), lastDay: "2026-12-09" } }))).toBe(
      "Pause 3: 20 s",
    );
  });
});

describe("one breath", () => {
  test("four seconds in, six seconds out", () => {
    expect(BREATH_INHALE_SECONDS).toBe(4);
    expect(BREATH_EXHALE_SECONDS).toBe(6);
    expect(BREATH_CYCLE_SECONDS).toBe(10);
    expect(breathPhase(0)).toBe("in");
    expect(breathPhase(3)).toBe("in");
    expect(breathPhase(4)).toBe("out");
    expect(breathPhase(9)).toBe("out");
    expect(breathPhase(10)).toBe("in");
    expect(breathPhase(14)).toBe("out");
  });
});

describe("the intent question", () => {
  test("every chip has a small limit, boredom has none", () => {
    expect(INTENT_CHOICES.map((choice) => choice.minutes)).toEqual([5, 10, 15, 0]);
    expect(intentMinutes("pause")).toBe(5);
    expect(intentMinutes("message")).toBe(10);
    expect(intentMinutes("specific")).toBe(15);
    expect(intentMinutes("bored")).toBe(0);
  });

  test("the chosen minutes really end the visit", () => {
    const start = 1_000_000;
    expect(intentExpired(start, 5, start + 5 * 60_000)).toBe(true);
    expect(intentExpired(start, 5, start + 5 * 60_000 - 1)).toBe(false);
    expect(intentExpired(start, 0, start + 60 * 60_000)).toBe(false);
  });
});
