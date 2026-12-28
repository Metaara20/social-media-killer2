import { describe, expect, test } from "bun:test";
import { DEFAULT_SETTINGS, parseState } from "../src/lib/store";
import {
  NOTION_DB_ID,
  buildDayRow,
  cleanNotionToken,
  lastNoteOf,
  notionError,
  schemaPlan,
  syncNotion,
  testNotionConnection,
  type NotionReply,
  type NotionRequest,
} from "../src/lib/notion";
import type { AppState } from "../src/lib/types";

const baseState = (): AppState => {
  const state = parseState(null);
  state.settings = { ...DEFAULT_SETTINGS };
  state.days = {
    "2026-12-16": {
      date: "2026-12-16",
      budget: 55,
      earned: 12,
      used: 40,
      borrowed: 5,
      reps: { pushup: 20, squat: 15, pullup: 5 },
      sessions: 0,
      party: 10,
      manual: [
        {
          id: "m1",
          presetId: "pushup",
          name: "Liegestütze",
          unit: "reps",
          amount: 20,
          rate: 5,
          minutes: 4,
          at: new Date(2026, 11, 16, 10, 0).getTime(),
        },
      ],
    },
  };
  state.opens = { "2026-12-16": 3 };
  state.learn = {
    items: {},
    best: 0,
    days: { "2026-12-16": { done: true, correct: 7, wrong: 2, fresh: 5, total: 10 } },
  };
  return state;
};

/** The schema of the real database (without the two new columns). */
const REAL_SCHEMA: Record<string, { type?: string }> = {
  Tag: { type: "title" },
  Datum: { type: "date" },
  "Social-Media-Zeit (Min)": { type: "number" },
  "Limit (Min)": { type: "number" },
  "Unter Limit": { type: "checkbox" },
  "Verdient (Min)": { type: "number" },
  "Geborgt (Min)": { type: "number" },
  "Schulden (Min)": { type: "number" },
  Liegestütze: { type: "number" },
  Kniebeugen: { type: "number" },
  Klimmzüge: { type: "number" },
  Geöffnet: { type: "number" },
  "Doch nicht": { type: "number" },
  "Party (Min)": { type: "number" },
  "Späteste Uhrzeit": { type: "rich_text" },
  "Serie (Tage)": { type: "number" },
  Stimmung: { type: "select" },
  Notiz: { type: "rich_text" },
};

const day = () => ({
  day: "2026-12-16",
  used: 40.4,
  limit: 55,
  underLimit: true,
  earned: 12.6,
  borrowed: 5,
  debt: 0,
  manual: 4,
  learnCorrect: 7,
  reps: { pushup: 20, squat: 15, pullup: 5 },
  opens: 3,
  resisted: 2,
  party: 10,
  late: "22:14",
  series: 4,
  note: "Langeweile",
});

function fakeNotion(existing: Record<string, { type?: string }> | null = null) {
  const calls: { method: string; path: string; body?: unknown }[] = [];
  const pages = new Map<string, string>();
  const properties: Record<string, { type?: string }> = existing ?? { ...REAL_SCHEMA };
  let seq = 0;
  const request: NotionRequest = async (method, path, body) => {
    calls.push({ method, path, body });
    if (method === "GET" && path === `/databases/${NOTION_DB_ID}`) {
      return { status: 200, data: { title: [{ plain_text: "SMK" }], properties } };
    }
    if (method === "PATCH" && path === `/databases/${NOTION_DB_ID}`) {
      const added = ((body as { properties?: Record<string, unknown> })?.properties ?? {});
      for (const name of Object.keys(added)) {
        properties[name] = { type: name === "Notiz" ? "rich_text" : name === "Datum" ? "date" : "number" };
      }
      return { status: 200, data: { properties } };
    }
    if (method === "POST" && path === `/databases/${NOTION_DB_ID}/query`) {
      const wanted = (body as { filter?: { title?: { equals?: string } } })?.filter?.title?.equals ?? "";
      const id = pages.get(wanted);
      return { status: 200, data: { results: id ? [{ id }] : [] } } as NotionReply;
    }
    if (method === "POST" && path === "/pages") {
      seq += 1;
      const id = `page-${seq}`;
      const props = (body as { properties?: Record<string, { title?: { text?: { content?: string } }[] }> })?.properties ?? {};
      let title = "";
      for (const value of Object.values(props)) {
        if (value?.title?.[0]?.text?.content) title = value.title[0].text.content;
      }
      pages.set(title, id);
      return { status: 200, data: { id } };
    }
    if (method === "PATCH" && path.startsWith("/pages/")) {
      return { status: 200, data: { id: path.slice("/pages/".length) } };
    }
    return { status: 404, data: { code: "object_not_found" } };
  };
  return { request, calls, pages, properties };
}

describe("notion rows and schema", () => {
  test("the token is trimmed and a Bearer prefix or quotes are dropped", () => {
    expect(cleanNotionToken("  ntn_abc  ")).toBe("ntn_abc");
    expect(cleanNotionToken("Bearer secret_xyz")).toBe("secret_xyz");
    expect(cleanNotionToken('"secret_xyz"')).toBe("secret_xyz");
    expect(cleanNotionToken(null as unknown as string)).toBe("");
  });

  test("buildDayRow writes the real column names", () => {
    const row = buildDayRow(day(), "Tag");
    expect(row["Tag"]).toEqual({ title: [{ text: { content: "2026-12-16" } }] });
    expect(row["Datum"]).toEqual({ date: { start: "2026-12-16" } });
    expect(row["Social-Media-Zeit (Min)"]).toEqual({ number: 40 });
    expect(row["Limit (Min)"]).toEqual({ number: 55 });
    expect(row["Unter Limit"]).toEqual({ checkbox: true });
    expect(row["Verdient (Min)"]).toEqual({ number: 13 });
    expect(row["Geborgt (Min)"]).toEqual({ number: 5 });
    expect(row["Schulden (Min)"]).toEqual({ number: 0 });
    expect(row["Manuell (Min)"]).toEqual({ number: 4 });
    expect(row["Vietnamesisch richtig"]).toEqual({ number: 7 });
    expect(row["Liegestütze"]).toEqual({ number: 20 });
    expect(row["Kniebeugen"]).toEqual({ number: 15 });
    expect(row["Klimmzüge"]).toEqual({ number: 5 });
    expect(row["Geöffnet"]).toEqual({ number: 3 });
    expect(row["Doch nicht"]).toEqual({ number: 2 });
    expect(row["Party (Min)"]).toEqual({ number: 10 });
    expect(row["Späteste Uhrzeit"]).toEqual({ rich_text: [{ text: { content: "22:14" } }] });
    expect(row["Serie (Tage)"]).toEqual({ number: 4 });
    expect(row["Notiz"]).toEqual({ rich_text: [{ text: { content: "Langeweile" } }] });
    // No old near-duplicate names.
    expect(row["Genutzt"]).toBeUndefined();
    expect(row["Verdient"]).toBeUndefined();
  });

  test("buildDayRow uses the title property name and skips columns that do not fit", () => {
    const row = buildDayRow(day(), "Tag", new Set(["Social-Media-Zeit (Min)", "Notiz"]));
    expect(Object.keys(row).sort()).toEqual(["Notiz", "Social-Media-Zeit (Min)", "Tag"]);
    expect(row["Notiz"]).toEqual({ rich_text: [{ text: { content: "Langeweile" } }] });
  });

  test("schemaPlan maps the real database and creates only the two new columns", () => {
    const plan = schemaPlan(REAL_SCHEMA);
    expect(plan.titleProp).toBe("Tag");
    expect(Object.keys(plan.create).sort()).toEqual(["Manuell (Min)", "Vietnamesisch richtig"]);
    expect(plan.create["Genutzt"]).toBeUndefined();
    expect(plan.create["Verdient"]).toBeUndefined();
    expect(plan.create["Manuell (Min)"]).toEqual({ number: { format: "number" } });
    expect(plan.usable.has("Tag")).toBe(false);
    expect(plan.usable.has("Datum")).toBe(true);
    expect(plan.usable.has("Social-Media-Zeit (Min)")).toBe(true);
    expect(plan.usable.has("Stimmung")).toBe(false);
    expect(plan.usable.has("Manuell (Min)")).toBe(true);
    expect(plan.usable.has("Vietnamesisch richtig")).toBe(true);
  });

  test("schemaPlan never creates legacy or wrong-typed near-duplicates", () => {
    const plan = schemaPlan({
      Tag: { type: "title" },
      Datum: { type: "date" },
      Genutzt: { type: "number" },
      "Social-Media-Zeit (Min)": { type: "text" },
    });
    expect(plan.titleProp).toBe("Tag");
    expect(Object.keys(plan.create).sort()).toEqual(["Manuell (Min)", "Vietnamesisch richtig"]);
    expect(plan.usable.has("Genutzt")).toBe(false);
    expect(plan.usable.has("Social-Media-Zeit (Min)")).toBe(false);
    expect(plan.usable.has("Datum")).toBe(true);
    expect(plan.usable.has("Notiz")).toBe(false);
  });

  test("lastNoteOf takes the last reason of that day only", () => {
    const at = (d: number, hour: number) => new Date(2026, 11, d, hour, 0).getTime();
    const entries = [
      { at: at(15, 20), group: "Social", chip: "Langeweile", text: "" },
      { at: at(16, 9), group: "Social", chip: "Etwas Bestimmtes", text: "" },
      { at: at(16, 21), group: "Video", chip: "", text: "Nur kurz" },
      { at: at(17, 1), group: "Video", chip: "5 Min Pause", text: "" },
    ];
    expect(lastNoteOf(entries, "2026-12-16")).toBe("Nur kurz");
    expect(lastNoteOf([], "2026-12-16")).toBe("");
    expect(lastNoteOf([{ at: at(16, 8), group: "Social", chip: "Langeweile", text: "kurz" }], "2026-12-16")).toBe(
      "Langeweile: kurz",
    );
  });

  test("errors are short and calm", () => {
    expect(notionError(401, null)).toContain("Token");
    expect(notionError(404, null)).toContain("Datenbank");
    expect(notionError(429, null)).toContain("ausgelastet");
    expect(notionError(500, null)).toContain("antwortet");
  });
});

describe("notion sync", () => {
  test("a missing token writes nothing", async () => {
    const { request, calls } = fakeNotion();
    const result = await syncNotion(baseState(), { token: "", request });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Token");
    expect(calls.length).toBe(0);
  });

  test("first sync creates only the two new columns and one page per day", async () => {
    const { request, calls, pages } = fakeNotion();
    const result = await syncNotion(baseState(), { token: "ntn_test", request, now: new Date(2026, 11, 16, 12, 0) });
    expect(result.ok).toBe(true);
    expect(result.created).toBe(1);
    expect(result.updated).toBe(0);
    expect(pages.has("2026-12-16")).toBe(true);
    const patch = calls.find((call) => call.method === "PATCH" && call.path === `/databases/${NOTION_DB_ID}`);
    expect(patch).toBeTruthy();
    const patched = Object.keys((patch?.body as { properties: Record<string, unknown> }).properties).sort();
    expect(patched).toEqual(["Manuell (Min)", "Vietnamesisch richtig"]);
    const created = calls.find((call) => call.method === "POST" && call.path === "/pages");
    const props = (created?.body as { properties: Record<string, unknown> }).properties;
    expect(props["Tag"]).toEqual({ title: [{ text: { content: "2026-12-16" } }] });
    expect(props["Manuell (Min)"]).toEqual({ number: 4 });
    expect(props["Vietnamesisch richtig"]).toEqual({ number: 7 });
    expect(props["Social-Media-Zeit (Min)"]).toEqual({ number: 40 });
    expect(props["Verdient (Min)"]).toEqual({ number: 12 });
    expect(props["Unter Limit"]).toEqual({ checkbox: true });
    expect(props["Genutzt"]).toBeUndefined();
    const query = calls.find((call) => call.method === "POST" && call.path === `/databases/${NOTION_DB_ID}/query`);
    expect((query?.body as { filter: { property: string } }).filter.property).toBe("Tag");
  });

  test("second sync updates the same page instead of creating another", async () => {
    const { request, calls, pages } = fakeNotion();
    await syncNotion(baseState(), { token: "ntn_test", request });
    calls.length = 0;
    const again = await syncNotion(baseState(), { token: "ntn_test", request });
    expect(again.ok).toBe(true);
    expect(again.created).toBe(0);
    expect(again.updated).toBe(1);
    expect(pages.size).toBe(1);
    expect(calls.some((call) => call.method === "POST" && call.path === "/pages")).toBe(false);
    expect(calls.some((call) => call.method === "PATCH" && call.path === "/pages/page-1")).toBe(true);
  });

  test("an existing complete schema is not patched", async () => {
    const full: Record<string, { type?: string }> = {
      ...REAL_SCHEMA,
      "Manuell (Min)": { type: "number" },
      "Vietnamesisch richtig": { type: "number" },
    };
    const { request, calls } = fakeNotion(full);
    const result = await syncNotion(baseState(), { token: "ntn_test", request });
    expect(result.ok).toBe(true);
    expect(calls.some((call) => call.method === "PATCH" && call.path === `/databases/${NOTION_DB_ID}`)).toBe(false);
  });

  test("a 401 returns a calm message and stops", async () => {
    const request: NotionRequest = async () => ({ status: 401, data: { code: "unauthorized" } });
    const result = await syncNotion(baseState(), { token: "bad", request });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Token");
  });

  test("the connection test reads the database without writing", async () => {
    const ok = await testNotionConnection("ntn_test", async () => ({
      status: 200,
      data: { title: [{ plain_text: "Social Media Killer" }] },
    }));
    expect(ok.ok).toBe(true);
    expect(ok.title).toBe("Social Media Killer");
    const missing = await testNotionConnection("", async () => ({ status: 200, data: {} }));
    expect(missing.ok).toBe(false);
    const denied = await testNotionConnection("bad", async () => ({ status: 401, data: {} }));
    expect(denied.ok).toBe(false);
    expect(denied.error).toContain("Token");
  });
});
