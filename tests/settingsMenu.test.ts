import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/lib/store";
import {
  goalsSummary,
  groupsSummary,
  limitsSummary,
  partySummary,
  pauseSummary,
  trainingSummary,
} from "../src/lib/settingsMenu";
import type { AppGroup, Settings } from "../src/lib/types";

const group = (id: string, minutes: number): AppGroup => ({ id, name: id, minutes, packages: [] });

describe("settings summaries", () => {
  const settings: Settings = { ...DEFAULT_SETTINGS };

  test("apps and limits show the count and the minutes", () => {
    expect(groupsSummary([group("a", 25), group("b", 30)])).toBe("2 Gruppen · 55 Min");
    expect(groupsSummary([group("a", 25)])).toBe("1 Gruppe · 25 Min");
    expect(groupsSummary([])).toBe("0 Gruppen · 0 Min");
  });

  test("pauses name the type, the range and the breath interval", () => {
    expect(pauseSummary(settings)).toBe("Atmen · 10–60 Sek · Atem alle 10 Min");
    expect(pauseSummary({ ...settings, breakEvery: 0 })).toBe("Atmen · 10–60 Sek · Atem aus");
    expect(pauseSummary({ ...settings, pauseBaseSeconds: 15 })).toContain("15–60 Sek");
  });

  test("training names the push-up rate and the depth", () => {
    expect(trainingSummary(settings)).toBe("5 Min pro Liegestütz · leicht");
  });

  test("limits name the debt cap and the night lock", () => {
    expect(limitsSummary(settings)).toBe("bis 90 Min Schulden · Nacht 23:00–07:00");
    expect(limitsSummary({ ...settings, quietEndMinute: 30 })).toBe("bis 90 Min Schulden · Nacht 23:00–07:30");
    expect(limitsSummary({ ...settings, quietEnabled: false })).toBe("bis 90 Min Schulden · ohne Nachtsperre");
  });

  test("party and goals have their own short line", () => {
    expect(partySummary(settings)).toBe("2× pro Woche");
    expect(partySummary({ ...settings, partyMaxPerWeek: 0 })).toBe("aus");
    expect(goalsSummary(settings)).toBe("Schnitt 184 Min/Tag · Serie an");
  });
});
