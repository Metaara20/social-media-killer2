import { describe, expect, test } from "bun:test";
import { accountSummary, budgetRows, rolloverDay, type BudgetInput, type GuardDay } from "../src/lib/guardBudget";

const input = (patch: Partial<BudgetInput> = {}): BudgetInput => ({
  groups: [{ id: "social", limit: 20, used: 0 }],
  earned: 0,
  carry: 0,
  borrowedToday: 0,
  debtCarry: 0,
  ...patch,
});

describe("one account", () => {
  test("20 earned minutes at debt 0 unlock the app", () => {
    // The bug: 10 push-ups = 20 minutes, yet TikTok stayed locked.
    const rows = budgetRows(input({ groups: [{ id: "social", limit: 20, used: 0 }], earned: 20 }));
    expect(rows[0].allowed).toBe(40);
    expect(rows[0].left).toBe(40);

    const summary = accountSummary(input({ earned: 20 }));
    expect(summary).toEqual({
      limit: 20,
      earned: 20,
      carry: 0,
      borrowed: 0,
      debt: 0,
      used: 0,
      allowed: 40,
      left: 40,
    });
  });

  test("old test debt of 90 can no longer eat what was earned", () => {
    // Before the reset, this is exactly why earning nothing helped.
    const blocked = budgetRows(input({ earned: 20, debtCarry: 90 }));
    expect(blocked[0].allowed).toBe(0);

    // The account reset drops the debt; the same 20 minutes now count.
    const reset = budgetRows(input({ earned: 20, debtCarry: 0 }));
    expect(reset[0].allowed).toBe(40);
  });

  test("what is used comes off the same number that is shown", () => {
    const summary = accountSummary(input({ groups: [{ id: "social", limit: 20, used: 26 }], earned: 20 }));
    expect(summary.allowed).toBe(40);
    expect(summary.left).toBe(14);
    expect(summary.used).toBe(26);
  });

  test("carry and borrow add to the same pot, once", () => {
    const summary = accountSummary(input({ carry: 7, borrowedToday: 15, earned: 3 }));
    expect(summary.allowed).toBe(20 + 7 + 15 + 3);
    expect(summary.left).toBe(45);
  });
});

describe("debt is paid exactly once", () => {
  const day: GuardDay = {
    day: "2026-11-30",
    bonus: 20,
    carry: 0,
    borrowTotal: 15,
    debtCarry: 0,
    reported: { "2026-11-30": 15 },
  };

  test("yesterday's borrow shrinks today's allowance", () => {
    const next = rolloverDay(day, "2026-12-01").state;
    expect(next.debtCarry).toBe(15);
    const rows = budgetRows({
      groups: [{ id: "social", limit: 25, used: 0 }],
      earned: next.bonus,
      carry: next.carry,
      borrowedToday: next.borrowTotal,
      debtCarry: next.debtCarry,
    });
    expect(rows[0].allowed).toBe(10);
  });

  test("the day after that the debt is gone again", () => {
    const first = rolloverDay(day, "2026-12-01").state;
    const second = rolloverDay({ ...first, borrowTotal: 0 }, "2026-12-02").state;
    expect(second.debtCarry).toBe(0);
  });

  test("borrowing twice in two days is charged twice, not accumulated", () => {
    const first = rolloverDay(day, "2026-12-01").state;
    const borrowedAgain = { ...first, borrowTotal: 15 };
    const second = rolloverDay(borrowedAgain, "2026-12-02").state;
    expect(second.debtCarry).toBe(15);
  });

  test("the same day never rolls over twice", () => {
    expect(rolloverDay(day, "2026-11-30").changed).toBe(false);
  });
});
