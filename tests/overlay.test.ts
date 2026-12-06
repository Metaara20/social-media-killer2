import { describe, expect, test } from "bun:test";
import { decideOverlay, inQuietWindow, lockedWindow, type OverlayInput } from "../src/lib/overlay";

const base = (patch: Partial<OverlayInput> = {}): OverlayInput => ({
  inWatchedApp: true,
  left: 10,
  freshEntry: true,
  pauseEnabled: true,
  msSincePause: 10 * 60_000,
  pauseSkipMs: 60_000,
  breakEveryMinutes: 0,
  msSinceBreak: 0,
  hintFiveShown: false,
  hintOneShown: false,
  current: "none",
  ...patch,
});

describe("opening a watched app", () => {
  test("a fresh opening shows the pause", () => {
    expect(decideOverlay(base()).kind).toBe("open");
  });

  test("no pause while time is left and the opening was just answered", () => {
    // Back within the one-minute grace: straight to the app.
    expect(decideOverlay(base({ msSincePause: 20_000 })).kind).toBe("none");
  });

  test("after the grace the pause comes back", () => {
    expect(decideOverlay(base({ msSincePause: 61_000 })).kind).toBe("open");
  });

  test("with no time left the lock screen wins over the pause", () => {
    expect(decideOverlay(base({ left: 0 }))).toEqual({ kind: "block", reason: "locked" });
    expect(decideOverlay(base({ left: 0, freshEntry: false })).kind).toBe("block");
  });

  test("earned minutes make the app free again", () => {
    const decision = decideOverlay(base({ left: 12, freshEntry: false }));
    expect(decision.kind).toBe("none");
  });

  test("an answer already on screen is not rebuilt every tick", () => {
    expect(decideOverlay(base({ current: "open", freshEntry: false })).kind).toBe("none");
  });

  test("the pause can be switched off", () => {
    expect(decideOverlay(base({ pauseEnabled: false })).kind).toBe("none");
  });

  test("an unwatched app is never covered", () => {
    expect(decideOverlay(base({ inWatchedApp: false })).kind).toBe("none");
  });

  test("a party covers nothing at all, not even with no time left", () => {
    expect(decideOverlay(base({ partyActive: true, left: 0, freshEntry: true })).kind).toBe("none");
    expect(decideOverlay(base({ partyActive: true, current: "block", left: 0 })).kind).toBe("none");
  });
});

describe("while scrolling", () => {
  test("the breath break comes after its interval", () => {
    expect(
      decideOverlay(base({ freshEntry: false, breakEveryMinutes: 10, msSinceBreak: 10 * 60_000 })).kind,
    ).toBe("breath");
  });

  test("not before", () => {
    expect(decideOverlay(base({ freshEntry: false, breakEveryMinutes: 10, msSinceBreak: 60_000 })).kind).toBe(
      "none",
    );
  });

  test("the 5 and 1 minute hints appear once each", () => {
    const five = decideOverlay(base({ freshEntry: false, left: 5 }));
    expect(five.kind).toBe("hint");
    expect(five.hintMinutes).toBe(5);

    expect(decideOverlay(base({ freshEntry: false, left: 5, hintFiveShown: true })).kind).toBe("none");

    const one = decideOverlay(base({ freshEntry: false, left: 1, hintFiveShown: true }));
    expect(one.kind).toBe("hint");
    expect(one.hintMinutes).toBe(1);

    expect(
      decideOverlay(base({ freshEntry: false, left: 1, hintFiveShown: true, hintOneShown: true })).kind,
    ).toBe("none");
  });
});

describe("quiet hours", () => {
  test("a window over midnight wraps", () => {
    expect(inQuietWindow(23, 22, 7)).toBe(true);
    expect(inQuietWindow(2, 22, 7)).toBe(true);
    expect(inQuietWindow(12, 22, 7)).toBe(false);
  });

  test("a window inside one day is plain", () => {
    expect(inQuietWindow(8, 8, 14)).toBe(true);
    expect(inQuietWindow(14, 8, 14)).toBe(false);
  });

  test("quiet and school are reported apart", () => {
    const settings = {
      quietEnabled: true,
      quietStart: 22,
      quietEnd: 7,
      schoolEnabled: true,
      schoolStart: 8,
      schoolEnd: 14,
    };
    expect(lockedWindow(new Date(2026, 10, 30, 23), settings)).toBe("quiet");
    expect(lockedWindow(new Date(2026, 10, 30, 9), settings)).toBe("school");
    expect(lockedWindow(new Date(2026, 10, 30, 16), settings)).toBe("");
  });
});
