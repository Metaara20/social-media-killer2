import { describe, expect, test } from "bun:test";
import {
  PARTY_DURATIONS,
  PARTY_WARN_MINUTES,
  canStartParty,
  partiesThisWeek,
  partyCredit,
  partyElapsedMinutes,
  partyEndsAt,
  partyIsActive,
  partyOverlapMinutes,
  partyRemainingMs,
  partyWarnDue,
  weekStart,
} from "../src/lib/party";

describe("party rules", () => {
  test("only two, four or six hours are offered", () => {
    expect([...PARTY_DURATIONS]).toEqual([2, 4, 6]);
  });

  test("a party ends exactly after its hours", () => {
    const start = 1_000_000;
    expect(partyEndsAt(start, 2)).toBe(start + 2 * 3_600_000);
    expect(partyEndsAt(start, 6)).toBe(start + 6 * 3_600_000);
  });

  test("the week starts on Monday", () => {
    expect(weekStart("2026-12-06")).toBe("2026-11-30");
    expect(weekStart("2026-11-30")).toBe("2026-11-30");
    expect(weekStart("2026-12-07")).toBe("2026-12-07");
  });

  test("the weekly limit counts only the same week", () => {
    const log = ["2026-12-01", "2026-12-06", "2026-11-29"];
    expect(partiesThisWeek(log, "2026-12-06")).toBe(2);
    expect(canStartParty(log, "2026-12-06", 2)).toBe(false);
    expect(canStartParty(log, "2026-12-06", 3)).toBe(true);
    expect(canStartParty(log, "2026-12-06", 0)).toBe(false);
  });

  test("an active party is running until its end", () => {
    const party = { startedAt: 0, endsAt: 7_200_000, minutes: 2 };
    expect(partyIsActive(party, 3_600_000)).toBe(true);
    expect(partyIsActive(party, 7_200_000)).toBe(false);
    expect(partyIsActive(null, 0)).toBe(false);
    expect(partyRemainingMs(party.endsAt, 3_600_000)).toBe(3_600_000);
  });

  test("the soft vibration comes in the last five minutes, once", () => {
    const endsAt = 10 * 3_600_000;
    const fiveBefore = endsAt - PARTY_WARN_MINUTES * 60_000;
    expect(partyWarnDue(endsAt, fiveBefore + 1, false)).toBe(true);
    expect(partyWarnDue(endsAt, fiveBefore + 1, true)).toBe(false);
    expect(partyWarnDue(endsAt, fiveBefore - 1, false)).toBe(false);
  });

  test("elapsed party minutes never exceed what was booked", () => {
    const party = { startedAt: 0, endsAt: 2 * 3_600_000, minutes: 120 };
    expect(partyElapsedMinutes(party, 30 * 60_000)).toBe(30);
    expect(partyElapsedMinutes(party, 3 * 3_600_000)).toBe(120);
  });

  test("a party across midnight is split at midnight", () => {
    const start = 22 * 60 * 60_000 + 30 * 60_000; // 22:30
    const end = start + 3 * 60 * 60_000; // 01:30
    const midnight = 24 * 60 * 60_000;
    expect(partyOverlapMinutes(start, end, start, midnight)).toBe(90);
    expect(partyOverlapMinutes(start, end, midnight, end)).toBe(90);
    expect(partyOverlapMinutes(start, end, 0, start)).toBe(0);
  });

  test("only the usage during the party is credited, never normal scrolling", () => {
    expect(partyCredit(40, 90)).toBe(40);
    expect(partyCredit(120, 90)).toBe(90);
    expect(partyCredit(0, 90)).toBe(0);
    expect(partyCredit(-5, 90)).toBe(0);
  });
});
