import { describe, expect, test } from "bun:test";
import {
  WHY_MAX_ENTRIES,
  WHY_MAX_TEXT,
  appendReason,
  cleanReason,
  weekStart,
  whyLabel,
  whySummary,
  type WhyEntry,
} from "../src/lib/why";

const at = (day: number, hour = 18): number => new Date(2026, 11, day, hour, 0, 0, 0).getTime();

const entry = (patch: Partial<WhyEntry> = {}): WhyEntry => ({
  at: at(2),
  group: "Social",
  chip: "Langeweile",
  text: "",
  ...patch,
});

describe("why log", () => {
  test("a reason is one line and ends at 140 characters", () => {
    const long = "a".repeat(200);
    expect(cleanReason(`  ich   war\n neugierig  `)).toBe("ich war neugierig");
    expect(cleanReason(long)).toHaveLength(WHY_MAX_TEXT);
  });

  test("the list keeps the last 200 entries", () => {
    let log: WhyEntry[] = [];
    for (let index = 0; index < 250; index += 1) {
      log = appendReason(log, entry({ at: at(1) + index * 1000 }));
    }
    expect(log).toHaveLength(WHY_MAX_ENTRIES);
    expect(log[log.length - 1].at).toBe(at(1) + 249 * 1000);
  });

  test("the week starts on Monday at midnight", () => {
    // Sunday 6 December 2026, 18:00 → Monday 30 November 2026.
    expect(weekStart(at(6))).toBe(new Date(2026, 10, 30, 0, 0, 0, 0).getTime());
    expect(weekStart(at(7, 0))).toBe(new Date(2026, 11, 7, 0, 0, 0, 0).getTime());
  });

  test("the summary shows the last 20 and counts this week's chips", () => {
    const entries = [
      entry({ at: at(1), chip: "Langeweile" }),
      entry({ at: at(2), chip: "Langeweile" }),
      entry({ at: at(3), chip: "5 Min Pause" }),
      entry({ at: at(4), chip: "", text: "Ich wollte nur kurz schauen" }),
      // Older than this week: still one of the last 20, but not in the chips.
      entry({ at: new Date(2026, 10, 20, 9, 0, 0, 0).getTime(), chip: "Nachricht von Freund" }),
    ];
    // Sunday 6 December: this week started on Monday 30 November.
    const summary = whySummary(entries, at(6, 12));
    expect(summary.recent).toHaveLength(5);
    expect(summary.recent[0].at).toBe(at(4));
    expect(summary.total).toBe(4);
    expect(summary.week[0]).toEqual({ label: "Langeweile", count: 2 });
    expect(summary.top).toBe("Langeweile");
    expect(summary.week.find((row) => row.label === "Eigener Grund")?.count).toBe(1);
  });

  test("a free text entry is labelled as the own reason", () => {
    expect(whyLabel(entry({ chip: "", text: "Neugier" }))).toBe("Eigener Grund");
    expect(whyLabel(entry())).toBe("Langeweile");
  });

  test("entries without a chip and without text are ignored", () => {
    const summary = whySummary([entry({ chip: "", text: "   " })], at(5));
    expect(summary.recent).toHaveLength(0);
    expect(summary.total).toBe(0);
    expect(summary.top).toBe("");
  });
});
