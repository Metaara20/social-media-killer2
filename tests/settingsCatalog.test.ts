import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS } from "../src/lib/store";
import {
  SETTINGS_GROUPS,
  SETTING_ENTRIES,
  defaultsForGroup,
  entriesOfGroup,
  isSettingChanged,
  searchSettings,
  type SettingsGroupId,
} from "../src/lib/settingsCatalog";
import type { Settings } from "../src/lib/types";

const defaultSettings = (): Settings => ({ ...DEFAULT_SETTINGS });

describe("settings catalog", () => {
  test("the groups keep the required order and unique ids", () => {
    expect(SETTINGS_GROUPS.map((group) => group.id)).toEqual([
      "wichtig",
      "apps",
      "training",
      "lernen",
      "notion",
      "sicherheit",
      "party",
      "aussehen",
      "daten",
      "ueber",
    ]);
    expect(new Set(SETTINGS_GROUPS.map((group) => group.id)).size).toBe(SETTINGS_GROUPS.length);
    expect(new Set(SETTING_ENTRIES.map((entry) => entry.id)).size).toBe(SETTING_ENTRIES.length);
  });

  test("every group has entries and a description", () => {
    for (const group of SETTINGS_GROUPS) {
      expect(group.desc.length).toBeGreaterThan(0);
      expect(entriesOfGroup(group.id).length).toBeGreaterThan(0);
    }
    for (const entry of SETTING_ENTRIES) {
      expect(entry.title.length).toBeGreaterThan(0);
      expect(entry.desc.length).toBeGreaterThan(0);
      expect(entry.keywords.length).toBeGreaterThan(0);
    }
  });

  test("search finds entries by German title and by English keywords", () => {
    const limit = searchSettings("Schulden").map((entry) => entry.id);
    expect(limit).toContain("maxDebt");
    expect(searchSettings("limit").map((entry) => entry.id)).toContain("planMaxMinutes");
    expect(searchSettings("debt").map((entry) => entry.id)).toContain("maxDebt");
    expect(searchSettings("party").map((entry) => entry.id)).toContain("partyMaxPerWeek");
    expect(searchSettings("theme").map((entry) => entry.id)).toContain("theme");
    expect(searchSettings("bedtime").map((entry) => entry.id)).toContain("quietEnabled");
    expect(searchSettings("backup").map((entry) => entry.id)).toContain("backup");
    expect(searchSettings("pin").map((entry) => entry.id)).toContain("pin");
  });

  test("search needs all words and ignores case", () => {
    expect(searchSettings("  ")).toEqual([]);
    expect(searchSettings("")).toEqual([]);
    const hits = searchSettings("NOTION token").map((entry) => entry.id);
    expect(hits).toContain("notionToken");
  });

  test("the changed dot compares with the defaults", () => {
    const settings = defaultSettings();
    const maxDebt = SETTING_ENTRIES.find((entry) => entry.id === "maxDebt")!;
    expect(isSettingChanged(settings, maxDebt)).toBe(false);
    expect(isSettingChanged({ ...settings, maxDebt: 120 }, maxDebt)).toBe(true);

    const gate = SETTING_ENTRIES.find((entry) => entry.id === "gateWayMath")!;
    expect(isSettingChanged(settings, gate)).toBe(false);
    expect(isSettingChanged({ ...settings, gateWays: { ...settings.gateWays, math: false } }, gate)).toBe(true);

    const home = SETTING_ENTRIES.find((entry) => entry.id === "homeTiles")!;
    expect(isSettingChanged(settings, home)).toBe(false);
    expect(isSettingChanged({ ...settings, homeTiles: ["stats"] }, home)).toBe(true);

    const token = SETTING_ENTRIES.find((entry) => entry.id === "notionToken")!;
    expect(isSettingChanged({ ...settings, notionPlan: "x" }, token)).toBe(false);
  });

  test("a group reset returns the plain default values", () => {
    const debt = defaultsForGroup("wichtig", DEFAULT_SETTINGS);
    expect(debt.maxDebt).toBe(DEFAULT_SETTINGS.maxDebt);
    expect(debt.gateWays).toEqual(DEFAULT_SETTINGS.gateWays);
    expect(debt.theme).toBeUndefined();

    const look = defaultsForGroup("aussehen", DEFAULT_SETTINGS);
    expect(look.theme).toBe("dark");
    expect(look.homeHidden).toEqual([]);
    expect(look.homeCalm).toBe(false);
    expect(look.homeOrder).toEqual(DEFAULT_SETTINGS.homeOrder);

    const party = defaultsForGroup("party" as SettingsGroupId, DEFAULT_SETTINGS);
    expect(party.partyMaxPerWeek).toBe(DEFAULT_SETTINGS.partyMaxPerWeek);

    // The copy must not hand out the default object itself.
    debt.gateWays!.math = false;
    expect(DEFAULT_SETTINGS.gateWays.math).toBe(true);
  });

  test("the main groups cover their settings", () => {
    const keysOf = (group: SettingsGroupId) =>
      new Set(entriesOfGroup(group).flatMap((entry) => entry.keys as string[]));
    expect(keysOf("wichtig").has("maxDebt")).toBe(true);
    expect(keysOf("training").has("perRep")).toBe(true);
    expect(keysOf("lernen").has("learnEnabled")).toBe(true);
    expect(keysOf("notion").has("notionPlan")).toBe(true);
    expect(keysOf("sicherheit").has("pin")).toBe(true);
    expect(keysOf("party").has("partyMaxPerWeek")).toBe(true);
    expect(keysOf("aussehen").has("theme")).toBe(true);
    expect(keysOf("daten").has("baselineMinutes")).toBe(true);
  });
});
