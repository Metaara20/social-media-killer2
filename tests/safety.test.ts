import { describe, expect, test } from "bun:test";
import {
  hashPin,
  isValidPin,
  LIMIT_WAIT_SECONDS,
  needsWait,
  pinMatches,
  RESET_WAIT_SECONDS,
  sanitizePin,
  secondsLeft,
  shouldOfferPin,
} from "../src/lib/safety";

describe("the small safety guards", () => {
  test("only four to six digits are a PIN", () => {
    expect(isValidPin("1234")).toBe(true);
    expect(isValidPin("123456")).toBe(true);
    expect(isValidPin("123")).toBe(false);
    expect(isValidPin("1234567")).toBe(false);
    expect(isValidPin("12ab")).toBe(false);
  });

  test("sanitize keeps digits only and caps at six", () => {
    expect(sanitizePin(" 12-34 ")).toBe("1234");
    expect(sanitizePin("12345678")).toBe("123456");
  });

  test("the hash is stable and never the PIN itself", () => {
    const hash = hashPin("1234");
    expect(hash).toBe(hashPin("1234"));
    expect(hash).not.toBe("1234");
    expect(hash.length).toBeLessThanOrEqual(12);
  });

  test("only the right PIN opens the gate", () => {
    const saved = hashPin("2468");
    expect(pinMatches(saved, "2468")).toBe(true);
    expect(pinMatches(saved, "1357")).toBe(false);
    expect(pinMatches(saved, "24")).toBe(false);
    expect(pinMatches("", "2468")).toBe(false);
  });

  test("seconds count down and never go below zero", () => {
    expect(secondsLeft(10_000, 6_500)).toBe(4);
    expect(secondsLeft(10_000, 10_000)).toBe(0);
    expect(secondsLeft(10_000, 12_000)).toBe(0);
  });

  test("only a growing limit waits thirty seconds", () => {
    expect(needsWait(60, 55)).toBe(true);
    expect(needsWait(50, 55)).toBe(false);
    expect(needsWait(55, 55)).toBe(false);
  });

  test("deleting waits ten seconds, limits wait thirty", () => {
    expect(RESET_WAIT_SECONDS).toBe(10);
    expect(LIMIT_WAIT_SECONDS).toBe(30);
  });

  test("the PIN is offered once, and never when one is already set", () => {
    expect(shouldOfferPin("", false)).toBe(true);
    expect(shouldOfferPin("", true)).toBe(false);
    expect(shouldOfferPin(hashPin("1234"), false)).toBe(false);
  });
});
