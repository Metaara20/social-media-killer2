import { describe, expect, test } from "bun:test";
import { budgetRows, rolloverDay, type BudgetGroup, type GuardDay } from "../src/lib/guardBudget";

const one = (limit: number, used = 0): BudgetGroup[] => [{ id: "social", limit, used }];
const three = (usedA = 0, usedB = 0, usedC = 0): BudgetGroup[] => [
  { id: "a", limit: 25, used: usedA },
  { id: "b", limit: 25, used: usedB },
  { id: "c", limit: 25, used: usedC },
];

const sum = (values: number[]) => values.reduce((total, value) => total + value, 0);

describe("borrowing", () => {
  test("borrowed minutes are usable today and gone tomorrow", () => {
    const today = budgetRows({
      groups: one(25),
      earned: 0,
      carry: 0,
      borrowedToday: 15,
      debtCarry: 0,
    });
    expect(today[0].allowed).toBe(40);

    // The app never opened, so only the guard knows: the borrow becomes debt.
    const next = budgetRows({
      groups: one(25),
      earned: 0,
      carry: 0,
      borrowedToday: 0,
      debtCarry: 15,
    });
    expect(next[0].allowed).toBe(10);
    expect(next[0].left).toBe(10);
  });

  test("the ledger's carry carries the same debt once the app sends it", () => {
    const rows = budgetRows({
      groups: one(25),
      earned: 0,
      carry: -15,
      borrowedToday: 0,
      debtCarry: 0,
    });
    expect(rows[0].allowed).toBe(10);
  });

  test("party minutes are credited back and never become debt", () => {
    // Two hours of party, used 120 minutes on top of the 25-minute limit.
    const rows = budgetRows({
      groups: one(25, 145),
      earned: 0,
      carry: 0,
      borrowedToday: 0,
      debtCarry: 0,
      freeCredit: 120,
    });
    expect(rows[0].allowed).toBe(145);
    expect(rows[0].left).toBe(0);
    expect(rows[0].allowed - rows[0].used).toBe(0);
  });

  test("debt never makes the allowance negative", () => {
    const rows = budgetRows({
      groups: one(10),
      earned: 0,
      carry: -90,
      borrowedToday: 0,
      debtCarry: 0,
    });
    expect(rows[0].allowed).toBe(0);
    expect(rows[0].left).toBe(0);
  });

  test("debt is shared over the groups instead of counted per group", () => {
    const rows = budgetRows({
      groups: three(),
      earned: 0,
      carry: -15,
      borrowedToday: 0,
      debtCarry: 0,
    });
    expect(sum(rows.map((row) => row.allowed))).toBe(75 - 15);
  });
});

describe("day rollover without the app", () => {
  const before: GuardDay = {
    day: "2026-11-30",
    bonus: 20,
    carry: 10,
    borrowTotal: 15,
    debtCarry: 0,
    reported: { "2026-11-30": 15 },
  };

  test("yesterday's borrows are debt today even if the app stays closed", () => {
    const { state, changed } = rolloverDay(before, "2026-12-01");
    expect(changed).toBe(true);
    expect(state.debtCarry).toBe(15);
    expect(state.borrowTotal).toBe(0);
    expect(state.bonus).toBe(0);
    expect(state.carry).toBe(0);

    const rows = budgetRows({
      groups: one(25),
      earned: state.bonus,
      carry: state.carry,
      borrowedToday: state.borrowTotal,
      debtCarry: state.debtCarry,
    });
    expect(rows[0].allowed).toBe(10);
  });

  test("unreported borrows survive the rollover for the ledger", () => {
    const { state } = rolloverDay(before, "2026-12-01");
    expect(state.reported).toEqual({ "2026-11-30": 15 });
  });

  test("a second rollover does not book the same debt twice", () => {
    const first = rolloverDay(before, "2026-12-01").state;
    const idle = { ...first, borrowTotal: 0 };
    const second = rolloverDay(idle, "2026-12-02").state;
    // Debt shrinks one day's allowance once; it is not owed forever.
    expect(second.debtCarry).toBe(0);
  });

  test("the same day changes nothing", () => {
    const { state, changed } = rolloverDay(before, "2026-11-30");
    expect(changed).toBe(false);
    expect(state).toBe(before);
  });
});

/** Let every group spend everything it is allowed, one after the other. */
function consumeAll(earned: number, borrowedToday = 0): number[] {
  const used = [0, 0, 0];
  for (let round = 0; round < 3; round += 1) {
    for (let index = 0; index < 3; index += 1) {
      const rows = budgetRows({
        groups: three(used[0], used[1], used[2]),
        earned,
        carry: 0,
        borrowedToday,
        debtCarry: 0,
      });
      used[index] = rows[index].used + rows[index].left;
    }
  }
  return used;
}

describe("shared bonus pot", () => {
  test("three groups with 50 earned minutes get 50 extra in total", () => {
    // Base limits are 3 x 25; the shared pot may only ever add 50 minutes.
    expect(sum(consumeAll(50))).toBe(75 + 50);
  });

  test("spending in one group takes from the other groups' extra", () => {
    const rows = budgetRows({
      groups: three(75, 0, 0),
      earned: 50,
      carry: 0,
      borrowedToday: 0,
      debtCarry: 0,
    });
    expect(rows[1].allowed).toBe(25);
    expect(rows[2].allowed).toBe(25);
    expect(sum(rows.map((row) => row.left))).toBe(50);
  });

  test("nothing is granted twice while minutes are consumed", () => {
    const used = consumeAll(50);
    const end = budgetRows({
      groups: three(used[0], used[1], used[2]),
      earned: 50,
      carry: 0,
      borrowedToday: 0,
      debtCarry: 0,
    });
    expect(sum(end.map((row) => row.left))).toBe(0);
  });

  test("borrowing is shared as well, not 15 minutes per group", () => {
    expect(sum(consumeAll(0, 15))).toBe(75 + 15);
  });
});
