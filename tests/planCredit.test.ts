import { describe, expect, test } from "bun:test";
import {
  creditNote,
  creditPlanTaskInDay,
  emptyPlanCredit,
  taskCreditBadge,
  type PlanCreditToday,
} from "../src/lib/planCredit";
import { taskBonusMinutes } from "../src/lib/dailyPlan";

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

describe("task credit badges", () => {
  const day = "2027-01-01";
  const empty: PlanCreditToday = { day, paid: 0, ids: [] };

  test("an open task shows its own minutes", () => {
    const bonus = taskBonusMinutes("t1", { t1: 4 }, 3);
    expect(taskCreditBadge("t1", bonus, empty, 15, day)).toEqual({ kind: "open", minutes: 4, label: "+4 Min" });
    expect(taskCreditBadge("t2", taskBonusMinutes("t2", { t1: 4 }, 3), empty, 15, day)).toEqual({
      kind: "open",
      minutes: 3,
      label: "+3 Min",
    });
  });

  test("the daily cap cuts the badge minutes", () => {
    const almost: PlanCreditToday = { day, paid: 13, ids: ["a", "b"] };
    expect(taskCreditBadge("c", 3, almost, 15, day)).toEqual({ kind: "open", minutes: 2, label: "+2 Min" });
    const full: PlanCreditToday = { day, paid: 15, ids: ["a"] };
    expect(taskCreditBadge("c", 3, full, 15, day)).toEqual({ kind: "limit", minutes: 0, label: "Limit erreicht" });
  });

  test("an already paid task says bezahlt, even when the cap is reached", () => {
    const full: PlanCreditToday = { day, paid: 15, ids: ["t1"] };
    expect(taskCreditBadge("t1", 3, full, 15, day)).toEqual({ kind: "paid", minutes: 0, label: "bezahlt" });
  });

  test("yesterday's record does not count today and a zero cap is a limit", () => {
    const yesterday: PlanCreditToday = { day: "2026-12-31", paid: 15, ids: ["t1"] };
    expect(taskCreditBadge("t1", 3, yesterday, 15, day)).toEqual({ kind: "open", minutes: 3, label: "+3 Min" });
    expect(taskCreditBadge("t1", 3, empty, 0, day)).toEqual({ kind: "limit", minutes: 0, label: "Limit erreicht" });
  });
});

describe("credit note", () => {
  test("keeps the plain note when nothing went to debt", () => {
    expect(creditNote("Wasser trinken", 3, 0, 3)).toBe("„Wasser trinken“ erledigt · +3 Min für dein Konto.");
  });

  test("says how many minutes paid debt first", () => {
    expect(creditNote("Wasser trinken", 5, 3, 2)).toBe(
      "„Wasser trinken“ erledigt · 3 Min tilgen Schulden, 2 Min aufs Konto.",
    );
    expect(creditNote("Wasser trinken", 3, 3, 0)).toBe("„Wasser trinken“ erledigt · 3 Min tilgen Schulden.");
  });

  test("zero minutes keeps the daily limit wording", () => {
    expect(creditNote("Wasser trinken", 0, 0, 0)).toBe(
      "„Wasser trinken“ erledigt · Tageslimit für Aufgaben erreicht.",
    );
  });
});
