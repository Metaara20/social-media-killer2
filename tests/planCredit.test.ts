import { describe, expect, test } from "bun:test";
import { creditPlanTaskInDay, emptyPlanCredit } from "../src/lib/planCredit";

describe("plan task credit (mirror of PlanCredit.java)", () => {
  test("one confirmed task pays its bonus", () => {
    const result = creditPlanTaskInDay("t1", emptyPlanCredit("2027-01-01"), "2027-01-01", 3, 15);
    expect(result.minutes).toBe(3);
    expect(result.state.ids).toEqual(["t1"]);
    expect(result.state.minutes).toBe(3);
  });

  test("the same task pays only once a day", () => {
    const first = creditPlanTaskInDay("t1", emptyPlanCredit("2027-01-01"), "2027-01-01", 3, 15);
    const second = creditPlanTaskInDay("t1", first.state, "2027-01-01", 3, 15);
    expect(second.minutes).toBe(0);
    expect(second.state.minutes).toBe(3);
  });

  test("the daily cap stops further minutes", () => {
    const state = { day: "2027-01-01", ids: ["a", "b", "c", "d", "e"], minutes: 14 };
    const result = creditPlanTaskInDay("f", state, "2027-01-01", 3, 15);
    expect(result.minutes).toBe(1);
    expect(result.state.minutes).toBe(15);
    const full = creditPlanTaskInDay("g", result.state, "2027-01-01", 3, 15);
    expect(full.minutes).toBe(0);
    expect(full.state.ids).toContain("g");
  });

  test("a new day starts at zero", () => {
    const yesterday = { day: "2026-12-31", ids: ["t1"], minutes: 15 };
    const today = creditPlanTaskInDay("t1", yesterday, "2027-01-01", 3, 15);
    expect(today.minutes).toBe(3);
    expect(today.state.minutes).toBe(3);
  });

  test("an empty id and wild values pay nothing", () => {
    expect(creditPlanTaskInDay("", emptyPlanCredit("2027-01-01"), "2027-01-01", 3, 15).minutes).toBe(0);
    expect(creditPlanTaskInDay("t1", null, "2027-01-01", 99, 15).minutes).toBe(15);
    expect(creditPlanTaskInDay("t1", null, "2027-01-01", -5, 15).minutes).toBe(0);
  });
});
