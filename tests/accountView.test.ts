import { describe, expect, test } from "bun:test";
import {
  accountProgressLabel,
  accountTitle,
  accountView,
  lockRule,
  lockTitle,
  notificationText,
  remainingDebt,
  splitLines,
  splitTraining,
  type AccountNumbers,
} from "../src/lib/accountView";

const base = (patch: Partial<AccountNumbers> = {}): AccountNumbers => ({
  limit: 0,
  carry: 0,
  earned: 0,
  borrowed: 0,
  debtStart: 0,
  debt: 0,
  used: 0,
  allowed: 0,
  left: 0,
  rate: 2,
  ...patch,
});

describe("the one account", () => {
  test("90 minutes debt and 50 earned still leaves 40 owed and 20 push-ups", () => {
    const debt = remainingDebt(90, 50);
    expect(debt).toBe(40);
    const view = accountView(base({ debtStart: 90, debt, earned: 50 }));
    expect(view.hasDebt).toBe(true);
    expect(view.debt).toBe(40);
    expect(view.repsLeft).toBe(20);
    expect(view.free).toBe(0);
    expect(accountTitle(view)).toBe("Du schuldest noch 40 Min");
    expect(accountProgressLabel(view)).toBe("50 von 90 Min abbezahlt");
    expect(lockTitle(view)).toBe("Du schuldest noch 40 Min");
    expect(lockRule(view)).toBe("20 Liegestütze bis du wieder frei bist");
    expect(notificationText(view).title).toBe("40 Min Schulden – 20 Liegestütze");
  });

  test("90 minutes debt and 100 earned leaves 10 minutes free", () => {
    const debt = remainingDebt(90, 100);
    expect(debt).toBe(0);
    const view = accountView(base({ debtStart: 90, debt, earned: 100, left: 10, allowed: 10 }));
    expect(view.hasDebt).toBe(false);
    expect(view.free).toBe(10);
    expect(accountTitle(view)).toBe("Noch 10 Min für TikTok & Co.");
    expect(lockTitle(view)).toBe("Zeit ist um");
    expect(notificationText(view).title).toBe("Noch 10 Min übrig");
  });

  test("borrowed minutes and yesterday's rest count before debt", () => {
    expect(remainingDebt(90, 50)).toBe(40);
    expect(remainingDebt(90, 50, 10)).toBe(30);
    expect(remainingDebt(90, 50, 0, 15)).toBe(25);
    expect(remainingDebt(90, 90)).toBe(0);
    expect(remainingDebt(90, 120)).toBe(0);
  });

  test("usage never pays debt", () => {
    // Used time comes off the allowance, not off what is owed.
    const view = accountView(base({ debtStart: 40, debt: 40, used: 25, left: 0 }));
    expect(view.debt).toBe(40);
    expect(view.repsLeft).toBe(20);
  });
});

describe("the training split", () => {
  test("50 reps pay 40 minutes of debt and leave 10 free", () => {
    const split = splitTraining(50, 1, 40);
    expect(split.earned).toBe(50);
    expect(split.paid).toBe(40);
    expect(split.free).toBe(10);
    expect(split.debtLeft).toBe(0);
    expect(splitLines(split)).toEqual(["davon 40 Min Schulden bezahlt", "10 Min jetzt frei für TikTok & Co."]);
  });

  test("with 90 owed, 25 reps at 2 minutes leave 40 open and 20 push-ups", () => {
    const split = splitTraining(25, 2, 90);
    expect(split.paid).toBe(50);
    expect(split.free).toBe(0);
    expect(split.debtLeft).toBe(40);
    expect(split.repsLeft).toBe(20);
    expect(splitLines(split)).toEqual([
      "davon 50 Min Schulden bezahlt",
      "noch 40 Min Schulden offen, 20 Liegestütze fehlen noch",
    ]);
  });

  test("without debt everything is free", () => {
    const split = splitTraining(10, 2, 0);
    expect(split.earned).toBe(20);
    expect(split.paid).toBe(0);
    expect(split.free).toBe(20);
  });
});
