import { describe, expect, test } from "bun:test";
import { accountSummary } from "../src/lib/guardBudget";
import {
  accountBreakdown,
  accountLines,
  accountProgressLabel,
  accountTitle,
  accountView,
  breakdownTotal,
  type AccountLine,
  lockRule,
  lockTitle,
  notificationText,
  remainingDebt,
  ringFraction,
  splitLines,
  splitTraining,
  creditNote,
  debtBarFraction,
  debtSentence,
  debtTone,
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

const line = (lines: AccountLine[], label: string): number =>
  lines.filter((entry) => entry.label === label).reduce((sum, entry) => sum + entry.value, 0);

const sumOf = (lines: AccountLine[], label: string): number =>
  lines.filter((entry) => entry.label === label).reduce((sum, entry) => sum + Math.abs(entry.value), 0);

describe("the open account adds up", () => {
  test("90 owed, 55 limit and 50 earned end at 0 instead of −15", () => {
    // The guard holds this day at 15 allowed, 30 already used: nothing is left.
    const view = accountView(
      base({ limit: 55, earned: 50, debtStart: 90, debt: 40, used: 30, allowed: 15, left: 0 }),
    );
    const lines = accountBreakdown(view);
    expect(lines.filter((entry) => !entry.info).map((entry) => [entry.label, entry.value])).toEqual([
      ["Tageslimit", 55],
      ["Rest von gestern", 0],
      ["verdient heute", 50],
      ["geborgt heute", 0],
      ["Schulden bezahlt mit deiner Zeit", -50],
      ["Schulden vom Limit abgezogen", -40],
      ["schon genutzt", -15],
    ]);
    expect(breakdownTotal(lines)).toBe(view.free);
    // The debt is accounted for in full: paid time + limit + rest.
    expect(
      sumOf(lines, "Schulden bezahlt mit deiner Zeit") +
        sumOf(lines, "Schulden vom Limit abgezogen") +
        sumOf(lines, "Schulden, die dein Limit nicht mehr senken"),
    ).toBe(view.debtStart);
    // What was used beyond the allowance is named, not added.
    expect(line(lines, "über deinem Limit genutzt")).toBe(15);
  });

  test("debt bigger than the limit shows what the limit cannot take", () => {
    const view = accountView(
      base({ limit: 55, debtStart: 90, debt: 90, used: 20, allowed: 0, left: 0 }),
    );
    const lines = accountBreakdown(view);
    expect(breakdownTotal(lines)).toBe(0);
    expect(line(lines, "Schulden vom Limit abgezogen")).toBe(-55);
    expect(line(lines, "Schulden, die dein Limit nicht mehr senken")).toBe(35);
    expect(line(lines, "über deinem Limit genutzt")).toBe(20);
  });

  test("without debt the lines are just limit, earned and usage", () => {
    const view = accountView(base({ limit: 55, earned: 20, used: 10, allowed: 75, left: 65 }));
    const lines = accountBreakdown(view);
    expect(lines.map((entry) => entry.label)).toEqual([
      "Tageslimit",
      "Rest von gestern",
      "verdient heute",
      "geborgt heute",
      "schon genutzt",
    ]);
    expect(breakdownTotal(lines)).toBe(65);
  });

  test("earned minutes that count in every group are a line of their own", () => {
    // Two groups each get the earned minutes, so the day holds more than
    // limit + earned. The card says so instead of drifting off.
    const summary = accountSummary({
      groups: [
        { id: "social", limit: 25, used: 10 },
        { id: "video", limit: 30, used: 5 },
      ],
      earned: 50,
      carry: 0,
      borrowedToday: 0,
      debtCarry: 0,
    });
    const view = accountView({ ...summary, debtStart: 0, debt: 0, rate: 2 });
    const lines = accountBreakdown(view);
    expect(line(lines, "verdiente Minuten, die jede Gruppe bekommt")).toBe(50);
    expect(breakdownTotal(lines)).toBe(view.free);
  });

  test("the lines always hit the guard's number", () => {
    const limits = [0, 30, 55];
    const earneds = [0, 20, 50, 100];
    const debts = [0, 40, 90];
    const useds = [0, 15, 30, 70];
    const carries = [0, 10];
    for (const limit of limits) {
      for (const earned of earneds) {
        for (const carried of carries) {
          for (const debtCarry of debts) {
            for (const used of useds) {
              const summary = accountSummary({
                groups: [{ id: "social", limit, used }],
                earned,
                carry: carried,
                borrowedToday: 0,
                debtCarry,
              });
              const view = accountView({
                ...summary,
                debtStart: debtCarry,
                debt: remainingDebt(debtCarry, earned, carried, 0),
                rate: 2,
              });
              const lines = accountBreakdown(view);
              const where = `limit ${limit}, earned ${earned}, carry ${carried}, debt ${debtCarry}, used ${used}`;
              expect({ where, total: breakdownTotal(lines) }).toEqual({ where, total: view.free });
              expect({ where, debt: breakdownTotal([
                { label: "paid", value: sumOf(lines, "Schulden bezahlt mit deiner Zeit") },
                { label: "limit", value: sumOf(lines, "Schulden vom Limit abgezogen") },
                { label: "rest", value: sumOf(lines, "Schulden, die dein Limit nicht mehr senken") },
              ]) }).toEqual({ where, debt: debtCarry });
            }
          }
        }
      }
    }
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

describe("the home ring", () => {
  test("without debt it shows the time that is left", () => {
    const view = accountView(base({ allowed: 100, left: 40 }));
    expect(ringFraction(view)).toBeCloseTo(0.4);
  });

  test("with debt it fills as the debt is paid", () => {
    const view = accountView(base({ debtStart: 90, debt: 40, left: 0, allowed: 0 }));
    expect(view.paid).toBe(50);
    expect(ringFraction(view)).toBeCloseTo(50 / 90);
  });

  test("a cleared debt ring starts empty again", () => {
    const view = accountView(base({ debtStart: 90, debt: 0, left: 0, allowed: 30 }));
    expect(view.hasDebt).toBe(false);
    expect(ringFraction(view)).toBe(0);
  });

  test("the ring never goes past a full circle", () => {
    expect(ringFraction(accountView(base({ allowed: 30, left: 90 })))).toBe(1);
  });
});

describe("the one Konto card", () => {
  const labels = [
    "Heute erlaubt",
    "Heute benutzt",
    "Heute geborgt",
    "Schulden aus gestern",
    "Schulden gesamt",
    "Abzug um Mitternacht",
    "Rest",
  ];

  test("always the same rows, always in the same order", () => {
    const free = accountView(base({ limit: 55, earned: 20, used: 10, allowed: 75, left: 65 }));
    expect(accountLines(free).map((entry) => entry.label)).toEqual(labels);
    const owed = accountView(base({ limit: 55, debtStart: 90, debt: 40, borrowed: 15 }));
    expect(accountLines(owed).map((entry) => entry.label)).toEqual(labels);
  });

  test("the four counting rows add up to the rest", () => {
    const cases = [
      base({ limit: 55, earned: 20, used: 10, allowed: 75, left: 65 }),
      base({ limit: 55, earned: 50, debtStart: 90, debt: 40, used: 30, allowed: 15, left: 0 }),
      base({ limit: 55, carry: 10, used: 40, allowed: 65, left: 25 }),
      base({ limit: 25, borrowed: 15, used: 30, allowed: 40, left: 10 }),
      base({ limit: 30, debtStart: 20, debt: 0, used: 12, allowed: 10, left: 0 }),
    ];
    for (const numbers of cases) {
      const view = accountView(numbers);
      const rows = accountLines(view);
      expect(breakdownTotal(rows)).toBe(view.free);
      expect(rows.find((entry) => entry.label === "Rest")?.value).toBe(view.free);
    }
  });

  test("shared credit lands in Heute erlaubt instead of a drifting sum", () => {
    // The guard grants 10 extra minutes the named parts do not hold.
    const view = accountView(base({ limit: 55, used: 10, allowed: 65, left: 55 }));
    const rows = accountLines(view);
    expect(rows.find((entry) => entry.label === "Heute erlaubt")?.value).toBe(65);
    expect(breakdownTotal(rows)).toBe(55);
  });

  test("the debt sentence names yesterday and today", () => {
    const view = accountView(base({ debtStart: 10, borrowed: 15, debt: 25 }));
    expect(debtSentence(view)).toBe(
      "Du schuldest 25 Min: 10 von gestern, 15 von heute. " +
        "Sie kommen morgen vom Limit weg. Mit Training oder Vokabeln zahlst du sie jetzt ab.",
    );
    expect(debtSentence(accountView(base({ borrowed: 15, debt: 15 })))).toContain("15 von heute");
    expect(debtSentence(accountView(base()))).toBe("Keine Schulden.");
  });

  test("a credit says how much of it pays debt", () => {
    expect(creditNote(4, 10, 6)).toBe("4 Min gutgeschrieben, davon 4 für Schulden.");
    expect(creditNote(4, 2, 0)).toBe("4 Min gutgeschrieben, davon 2 für Schulden.");
    expect(creditNote(1, 1, 0)).toBe("1 Min gutgeschrieben, davon 1 für Schulden.");
    expect(creditNote(4, 0, 0)).toBe("4 Min gutgeschrieben, nichts für Schulden.");
    expect(creditNote(0, 5, 5)).toBe("Keine Minuten gutgeschrieben.");
  });

  test("the bar warns from 80 % of the maximum", () => {
    const debt = (amount: number, maxDebt: number) =>
      accountView(base({ debtStart: 90, debt: amount, maxDebt }));
    expect(debtTone(debt(10, 90))).toBe("ok");
    expect(debtBarFraction(debt(45, 90))).toBeCloseTo(0.5);
    expect(debtTone(debt(72, 90))).toBe("warn");
    expect(debtTone(debt(90, 90))).toBe("full");
    // Without a cap the used day is the measure.
    expect(debtTone(accountView(base({ used: 80, allowed: 100, left: 20 })))).toBe("warn");
  });
});
