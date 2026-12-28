import { describe, expect, test } from "bun:test";
import { BACKUP_VERSION, makeBackup, readBackup } from "../src/lib/backup";
import { parseState } from "../src/lib/store";

const sample = () =>
  parseState(
    JSON.stringify({
      v: 2,
      settings: { budget: 45, reason: "Schlaf", learnEnabled: false },
      days: {
        "2026-12-01": { budget: 60, earned: 12, used: 30, borrowed: 0 },
      },
      streak: { best: 4 },
      learn: { items: {}, days: {}, best: 2 },
    }),
  );

describe("backup file", () => {
  test("a round trip keeps settings, days, streak and learning", () => {
    const state = sample();
    const text = makeBackup(state, new Date("2026-12-15T10:00:00.000Z"));
    const file = JSON.parse(text);
    expect(file.app).toBe("social-media-killer");
    expect(file.version).toBe(BACKUP_VERSION);
    expect(file.exportedAt).toBe("2026-12-15T10:00:00.000Z");

    const result = readBackup(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.settings.budget).toBe(45);
    expect(result.state.settings.reason).toBe("Schlaf");
    expect(result.state.settings.learnEnabled).toBe(false);
    expect(result.state.days["2026-12-01"].earned).toBe(12);
    expect(result.state.days["2026-12-01"].used).toBe(30);
    expect(result.state.streak.best).toBe(4);
    expect(result.state.learn.best).toBe(2);
  });

  test("a backup never carries a token or a password", () => {
    const state = sample();
    state.settings.pin = "abc12";
    const text = makeBackup(state).toLowerCase();
    expect(text).not.toContain("access_token");
    expect(text).not.toContain("refresh_token");
    expect(text).not.toContain("password");
    expect(text).not.toContain("garantie");
  });

  test("the Daily Plan setting is in the backup, the Notion token never is", () => {
    const state = sample();
    state.settings.notionPlan = "https://www.notion.so/ws/Plan-42f4102de7f4816b8423d155a67bdac9";
    state.settings.notionPlanDoneProp = "Erledigt";
    state.settings.planBonus = 4;
    state.settings.planMaxMinutes = 20;
    state.settings.planWay = false;
    const text = makeBackup(state);
    expect(text).toContain("notionPlan");
    expect(text).not.toContain("ntn_");
    expect(text).not.toContain("secret_");
    expect(text.toLowerCase()).not.toContain("notiontoken");
    const result = readBackup(text);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.settings.notionPlan).toContain("42f4102de7f4816b8423d155a67bdac9");
    expect(result.state.settings.notionPlanDoneProp).toBe("Erledigt");
    expect(result.state.settings.planBonus).toBe(4);
    expect(result.state.settings.planMaxMinutes).toBe(20);
    expect(result.state.settings.planWay).toBe(false);
  });

  test("a backup that contains a token is rejected", () => {
    const inSettings = JSON.parse(makeBackup(sample()));
    inSettings.state.settings.accessToken = "ya29.secret";
    const first = readBackup(JSON.stringify(inSettings));
    expect(first.ok).toBe(false);
    if (!first.ok) expect(first.error).toContain("Token");

    const atTop = JSON.parse(makeBackup(sample()));
    atTop.token = "ya29.secret";
    expect(readBackup(JSON.stringify(atTop)).ok).toBe(false);

    const inArray = JSON.parse(makeBackup(sample()));
    inArray.state.settings.groups[0].refresh_token = "1//secret";
    expect(readBackup(JSON.stringify(inArray)).ok).toBe(false);
  });

  test("old backups without new settings migrate on load", () => {
    const result = readBackup(
      JSON.stringify({
        app: "social-media-killer",
        version: 1,
        exportedAt: "2026-11-01T10:00:00.000Z",
        state: { v: 2, settings: { budget: 50 } },
      }),
    );
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.state.settings.gateWays).toEqual({ breath: true, math: true, vocab: true, mail: true });
    expect(result.state.settings.manualPresets.length).toBe(5);
    expect(result.state.settings.manualMaxMinutes).toBe(30);
    expect(result.state.settings.weeklySummary).toBe(true);
    expect(result.state.settings.notionPlan).toBe("");
    expect(result.state.settings.notionPlanDoneProp).toBe("Erledigt");
    expect(result.state.settings.notionPlanDateProp).toBe("");
    expect(result.state.settings.planBonus).toBe(3);
    expect(result.state.settings.planMaxMinutes).toBe(15);
    expect(result.state.settings.planWay).toBe(true);
  });

  test("wrong files are refused with one calm line", () => {
    expect(readBackup("kein json").ok).toBe(false);
    expect(readBackup("null").ok).toBe(false);
    expect(readBackup(JSON.stringify({ app: "etwas-anderes", version: 1, state: { v: 2 } })).ok).toBe(false);
    expect(readBackup(JSON.stringify({ app: "social-media-killer", version: 99, state: { v: 2 } })).ok).toBe(false);
    expect(readBackup(JSON.stringify({ app: "social-media-killer", version: 1 })).ok).toBe(false);
    expect(readBackup(JSON.stringify({ app: "social-media-killer", version: 1, state: { v: 1 } })).ok).toBe(false);
    const wrong = readBackup(JSON.stringify({ app: "x", version: 1, state: { v: 2 } }));
    if (!wrong.ok) expect(wrong.error.length).toBeGreaterThan(0);
  });
});
