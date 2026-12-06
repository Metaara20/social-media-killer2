/**
 * The guard's daily arithmetic, without Android in the way.
 *
 * This is the exact mirror of what `GuardService.java` does on the phone:
 * - every group has its own daily limit,
 * - earned minutes, the ledger's carry (negative = debt) and today's borrows
 *   form one shared pot, so a minute earned once is only ever granted once,
 * - yesterday's borrows the app has not recorded yet are remembered as
 *   `debtCarry` and taken off today's allowance until the ledger catches up.
 *
 * Keep the two in step; `tests/budget.test.ts` is what pins this one down.
 */

export interface BudgetGroup {
  id: string;
  /** Daily limit of this group in minutes. */
  limit: number;
  /** Minutes the phone counted in this group today. */
  used: number;
}

export interface BudgetInput {
  groups: BudgetGroup[];
  /** Minutes earned by training today (shared pot). */
  earned: number;
  /** Ledger carry from the previous day; negative means debt. */
  carry: number;
  /** Minutes borrowed today on this phone. */
  borrowedToday: number;
  /** Minutes borrowed yesterday that the ledger has not recorded yet. */
  debtCarry: number;
  /** Free minutes from a party or a finished alternative; never debt. */
  freeCredit?: number;
}

export interface BudgetRow {
  id: string;
  limit: number;
  used: number;
  /** Minutes this group may use today, never below zero. */
  allowed: number;
  /** What is left of `allowed` right now, never below zero. */
  left: number;
}

const whole = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;

/**
 * Debt is shared too: it is spread over the groups by their share of the
 * limits, so borrowing 15 minutes costs 15 in total instead of 15 per group.
 */
function debtShares(debt: number, limits: number[], totalLimit: number): number[] {
  const shares = limits.map(() => 0);
  if (debt <= 0 || totalLimit <= 0) return shares;
  let left = debt;
  limits.forEach((limit, index) => {
    const share = Math.min(limit, Math.floor((debt * limit) / totalLimit));
    shares[index] = share;
    left -= share;
  });
  // Integer division leaves a few minutes behind: fill up where there is room.
  for (let index = 0; index < limits.length && left > 0; index += 1) {
    const room = limits[index] - shares[index];
    const add = Math.min(room, left);
    shares[index] += add;
    left -= add;
  }
  return shares;
}

/** One row per group: how much it used and how much it may use today. */
export function budgetRows(input: BudgetInput): BudgetRow[] {
  const pool =
    whole(input.earned) +
    whole(input.carry) +
    whole(input.borrowedToday) +
    whole(input.freeCredit ?? 0) -
    Math.max(0, whole(input.debtCarry));
  const extra = Math.max(0, pool);
  const debt = Math.max(0, -pool);

  const limits = input.groups.map((group) => Math.max(0, whole(group.limit)));
  const used = input.groups.map((group) => Math.max(0, whole(group.used)));
  const totalLimit = limits.reduce((sum, limit) => sum + limit, 0);
  const shares = debtShares(debt, limits, totalLimit);
  const effective = limits.map((limit, index) => Math.max(0, limit - shares[index]));

  return input.groups.map((group, index) => {
    // Time another group spent above its own limit comes out of the shared pot.
    let othersOver = 0;
    for (let other = 0; other < effective.length; other += 1) {
      if (other === index) continue;
      othersOver += Math.max(0, used[other] - effective[other]);
    }
    const allowed = Math.max(0, effective[index] + extra - othersOver);
    return {
      id: group.id,
      limit: limits[index],
      used: used[index],
      allowed,
      left: Math.max(0, allowed - used[index]),
    };
  });
}

/** What the guard keeps between days. */
export interface GuardDay {
  day: string;
  /** Today's earned minutes, sent by the app. */
  bonus: number;
  /** The ledger's carry, sent by the app. */
  carry: number;
  /** Minutes borrowed today on this phone. */
  borrowTotal: number;
  /** Borrowed minutes awaiting the ledger (positive). */
  debtCarry: number;
  /** Unreported borrows by the day they happened. */
  reported: Record<string, number>;
}

/**
 * The day changed while nobody opened the app: yesterday's borrows become
 * debt for today, today's counters start at zero, and `reported` survives so
 * the app can still collect it and book it on the day it was borrowed.
 *
 * Debt is paid exactly once, by tomorrow's smaller allowance. It is therefore
 * not carried a second time: whatever was owed yesterday is gone after the
 * day it reduced.
 */
export function rolloverDay(state: GuardDay, today: string): { state: GuardDay; changed: boolean } {
  if (state.day === today) return { state, changed: false };
  return {
    changed: true,
    state: {
      day: today,
      bonus: 0,
      carry: 0,
      borrowTotal: 0,
      debtCarry: Math.max(0, whole(state.borrowTotal)),
      reported: { ...state.reported },
    },
  };
}

/** The one account the guard works with, in one place. */
export interface AccountSummary {
  /** Sum of all group limits. */
  limit: number;
  /** Minutes training earned today. */
  earned: number;
  /** Minutes carried over from yesterday (never negative). */
  carry: number;
  /** Minutes borrowed today. */
  borrowed: number;
  /** Yesterday's borrows that come off today. */
  debt: number;
  /** Minutes the watched apps were used today. */
  used: number;
  /** What the groups may use today in total. */
  allowed: number;
  /** What is left right now. */
  left: number;
}

/**
 * Gruppenlimits + verdient + Übertrag + geborgt - Schulden - genutzt.
 * This is the single number the app shows and the guard enforces.
 */
export function accountSummary(input: BudgetInput): AccountSummary {
  const rows = budgetRows(input);
  const limit = rows.reduce((sum, row) => sum + row.limit, 0);
  const used = rows.reduce((sum, row) => sum + row.used, 0);
  const allowed = rows.reduce((sum, row) => sum + row.allowed, 0);
  return {
    limit,
    earned: Math.max(0, whole(input.earned)),
    carry: Math.max(0, whole(input.carry)),
    borrowed: Math.max(0, whole(input.borrowedToday)),
    debt: Math.max(0, whole(input.debtCarry)),
    used,
    allowed,
    left: Math.max(0, allowed - used),
  };
}
