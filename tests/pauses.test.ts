import { describe, expect, test } from "bun:test";
import {
  INTENT_CHOICES,
  OPEN_WAIT_AFTER,
  OPEN_WAIT_SECONDS,
  SCROLL_BREATH_MINUTES,
  SCROLL_BREATH_SECONDS,
  SCROLL_COOLDOWN_MINUTES,
  SCROLL_HINT_MINUTES,
  growingPause,
  intentExpired,
  intentMinutes,
  openHoldSeconds,
  scrollStage,
  waitAfterOpenings,
} from "../src/lib/pauses";

describe("the growing opening pause", () => {
  test("it grows in five-second steps up to 45", () => {
    expect(growingPause(1)).toBe(5);
    expect(growingPause(2)).toBe(10);
    expect(growingPause(3)).toBe(15);
    expect(growingPause(9)).toBe(45);
    expect(growingPause(20)).toBe(45);
  });

  test("the cap is configurable", () => {
    expect(growingPause(9, 5, 30)).toBe(30);
    expect(growingPause(2, 5, 30)).toBe(10);
  });

  test("from the fifth opening on, another minute of waiting", () => {
    expect(OPEN_WAIT_AFTER).toBe(5);
    expect(OPEN_WAIT_SECONDS).toBe(60);
    expect(waitAfterOpenings(4)).toBe(0);
    expect(waitAfterOpenings(5)).toBe(60);
    expect(waitAfterOpenings(9)).toBe(60);
  });

  test("switched off, the configured pause stays as it is", () => {
    expect(openHoldSeconds(8, 5, false, 45)).toBe(5);
    expect(openHoldSeconds(8, 5, true, 45)).toBe(40);
    expect(openHoldSeconds(1, 5, true, 45)).toBe(5);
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

describe("the scroll brake", () => {
  test("a hint at ten minutes, the forced pause at twenty", () => {
    expect(SCROLL_HINT_MINUTES).toBe(10);
    expect(SCROLL_BREATH_MINUTES).toBe(20);
    expect(SCROLL_BREATH_SECONDS).toBe(15);
    expect(scrollStage(9)).toBe("none");
    expect(scrollStage(10)).toBe("hint");
    expect(scrollStage(19)).toBe("hint");
    expect(scrollStage(20)).toBe("breath");
  });

  test("afterwards a three minute cool-down", () => {
    expect(SCROLL_COOLDOWN_MINUTES).toBe(3);
  });
});
