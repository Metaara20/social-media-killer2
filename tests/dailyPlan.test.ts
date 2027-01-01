import { beforeEach, describe, expect, test } from "bun:test";

// Small in-memory localStorage so the cache can be tested in bun.
const mem = new Map<string, string>();
(globalThis as unknown as { localStorage: unknown }).localStorage = {
  getItem: (key: string) => (mem.has(key) ? (mem.get(key) as string) : null),
  setItem: (key: string, value: string) => void mem.set(key, String(value)),
  removeItem: (key: string) => void mem.delete(key),
};

import {
  PLAN_CACHE_KEY,
  PlanFailure,
  canonicalId,
  clearPlanCache,
  databaseSchema,
  fetchPageItems,
  markPlanItemChecked,
  openPlanItems,
  parseBlocks,
  parseNotionSource,
  parseTaskPages,
  planCacheFresh,
  planTasksForGuard,
  readPlanCache,
  taskBonusMinutes,
  refreshDailyPlan,
  taskQueryBody,
  tickPlanItem,
  writePlanCache,
  type PlanCache,
  type PlanItem,
} from "../src/lib/dailyPlan";
import type { NotionReply, NotionRequest } from "../src/lib/notionHttp";

const DB_ID = "42f4102de7f4816b8423d155a67bdac9";

const todo = (id: string, text: string, checked = false): PlanItem => ({
  id,
  kind: "todo",
  text,
  checked,
});

const cacheWith = (items: PlanItem[], fetchedAt = 1000): PlanCache => ({
  source: "https://www.notion.so/Plan-" + DB_ID,
  mode: "page",
  fetchedAt,
  day: "2026-12-18",
  items,
});

beforeEach(() => {
  mem.clear();
});

describe("Daily Plan source and blocks", () => {
  test("reads page URLs, database view URLs, page links and plain ids", () => {
    expect(parseNotionSource(`https://www.notion.so/ws/Plan-${DB_ID}?v=abc`)).toEqual({
      mode: "database",
      id: DB_ID,
    });
    expect(parseNotionSource(`https://www.notion.so/ws/Plan-${DB_ID}`)).toEqual({ mode: "unknown", id: DB_ID });
    expect(parseNotionSource(`https://www.notion.so/ws/Other-page-${DB_ID}?p=${DB_ID}`)).toEqual({
      mode: "page",
      id: DB_ID,
    });
    expect(parseNotionSource("42f4102d-e7f4-816b-8423-d155a67bdac9")).toEqual({ mode: "unknown", id: DB_ID });
    expect(parseNotionSource("kein link")).toBeNull();
    expect(parseNotionSource("")).toBeNull();
    expect(canonicalId("x 42f4102d-e7f4-816b-8423-d155a67bdac9 y")).toBe(DB_ID);
  });

  test("parses headings, paragraphs and to-dos; skips other blocks", () => {
    const items = parseBlocks([
      {
        id: "h1",
        type: "heading_1",
        heading_1: { rich_text: [{ plain_text: "Heute" }] },
      },
      {
        id: "p1",
        type: "paragraph",
        paragraph: { rich_text: [{ plain_text: "Erst die " }, { plain_text: "wichtige Aufgabe." }] },
      },
      {
        id: "t1",
        type: "to_do",
        to_do: { rich_text: [{ plain_text: "Mathe üben" }], checked: false },
      },
      {
        id: "t2",
        type: "to_do",
        to_do: { rich_text: [{ plain_text: "Fertig" }], checked: true },
      },
      { id: "img", type: "image", image: {} },
      { id: "div", type: "divider", divider: {} },
    ]);
    expect(items.map((item) => `${item.kind}:${item.text}:${item.checked}`)).toEqual([
      "heading:Heute:false",
      "paragraph:Erst die wichtige Aufgabe.:false",
      "todo:Mathe üben:false",
      "todo:Fertig:true",
    ]);
  });

  test("page blocks follow pagination (has_more + next_cursor)", async () => {
    const calls: string[] = [];
    const request: NotionRequest = async (_method, path) => {
      calls.push(path);
      if (!path.includes("start_cursor=")) {
        return {
          status: 200,
          data: {
            has_more: true,
            next_cursor: "cursor-2",
            results: [{ id: "b1", type: "heading_2", heading_2: { rich_text: [{ plain_text: "Teil 1" }] } }],
          },
        };
      }
      return {
        status: 200,
        data: {
          has_more: false,
          next_cursor: null,
          results: [{ id: "b2", type: "to_do", to_do: { rich_text: [{ plain_text: "Teil 2" }], checked: false } }],
        },
      };
    };
    const items = await fetchPageItems(DB_ID, request);
    expect(calls.length).toBe(2);
    expect(calls[0]).toContain("/blocks/" + DB_ID + "/children");
    expect(calls[1]).toContain("start_cursor=cursor-2");
    expect(items.map((item) => item.id)).toEqual(["b1", "b2"]);
  });
});

describe("Daily Plan database mode", () => {
  const schema = {
    Aufgabe: { type: "title" },
    Datum: { type: "date" },
    Erledigt: { type: "checkbox" },
    Status: { type: "status" },
    Notizen: { type: "rich_text" },
  };

  test("finds the title, done and date properties; honest about missing ones", () => {
    expect(databaseSchema(schema)).toEqual({
      titleProp: "Aufgabe",
      doneProp: "Erledigt",
      doneType: "checkbox",
      dateProp: "Datum",
    });
    expect(databaseSchema(schema, { doneProp: "Status" }).doneType).toBe("status");
    expect(databaseSchema(schema, { doneProp: "Status", dateProp: "Datum" }).doneProp).toBe("Status");
    expect(() => databaseSchema(schema, { doneProp: "Notizen" })).toThrow(PlanFailure);
    expect(() => databaseSchema({ Aufgabe: { type: "title" } })).toThrow(PlanFailure);
    expect(() => databaseSchema(schema, { dateProp: "Erledigt" })).toThrow(PlanFailure);
  });

  test("query body asks for today's date or empty date", () => {
    const found = databaseSchema(schema);
    const body = taskQueryBody(found, "2026-12-18", "cur");
    expect(body.page_size).toBe(100);
    expect(body.start_cursor).toBe("cur");
    expect(body.filter).toEqual({
      or: [
        { property: "Datum", date: { equals: "2026-12-18" } },
        { property: "Datum", date: { is_empty: true } },
      ],
    });
    const noDate = taskQueryBody({ ...found, dateProp: "" }, "2026-12-18");
    expect(noDate.filter).toBeUndefined();
  });

  test("today's open tasks come first, then other open, then done", () => {
    const page = (id: string, text: string, done: boolean, date?: string) => ({
      id,
      properties: {
        Aufgabe: { title: [{ plain_text: text }] },
        Erledigt: { checkbox: done },
        Datum: { date: date ? { start: date } : null },
      },
    });
    const tasks = parseTaskPages(
      [
        page("done", "Fertig", true, "2026-12-18"),
        page("later", "Ohne Datum", false),
        page("today", "Heute offen", false, "2026-12-18"),
        page("tomorrow", "Morgen", false, "2026-12-19"),
      ],
      databaseSchema(schema),
      "2026-12-18",
    );
    expect(tasks.map((task) => task.id)).toEqual(["today", "later", "tomorrow", "done"]);
    expect(tasks[0]).toMatchObject({ kind: "task", doneProp: "Erledigt", doneType: "checkbox", checked: false });
  });

  test("status property counts Done/Erledigt as checked", () => {
    const rows = [
      {
        id: "s1",
        properties: {
          Aufgabe: { title: [{ plain_text: "Status Aufgabe" }] },
          Status: { status: { name: "Erledigt" } },
        },
      },
    ];
    const tasks = parseTaskPages(rows, databaseSchema(schema, { doneProp: "Status" }), "2026-12-18");
    expect(tasks[0].checked).toBe(true);
    expect(tasks[0].doneType).toBe("status");
  });
});

describe("Daily Plan habit tracker", () => {
  const habitProps = {
    Summary: { type: "formula" },
    Date: { type: "date" },
    Record: { type: "relation", relation: { database_id: "rec-db-id" } },
    "Show Completion": { type: "checkbox" },
    "Done?": { type: "formula" },
    "Do Now": { type: "button" },
    Habit: { type: "title" },
  };

  test("a formula Done? plus a relation is a habit tracker; no date filter", () => {
    const found = databaseSchema(habitProps);
    expect(found.habit).toEqual({ formula: "Done?", relationProp: "Record", recordDb: "rec-db-id" });
    expect(found.titleProp).toBe("Habit");
    expect(taskQueryBody(found, "2027-01-01").filter).toBeUndefined();
  });

  test("done comes from the Done? formula", () => {
    const rows = [
      {
        id: "h1",
        properties: { Habit: { title: [{ plain_text: "Yoga" }] }, "Done?": { formula: { type: "boolean", boolean: true } } },
      },
      {
        id: "h2",
        properties: { Habit: { title: [{ plain_text: "Room" }] }, "Done?": { formula: { type: "boolean", boolean: false } } },
      },
    ];
    const tasks = parseTaskPages(rows, databaseSchema(habitProps), "2027-01-01");
    // open first, then done
    expect(tasks.map((task) => `${task.text}:${task.checked}`)).toEqual(["Room:false", "Yoga:true"]);
  });

  test("the guard list carries habit rows with the record database and its columns", () => {
    const habit: PlanItem = {
      id: "h2",
      kind: "task",
      text: "Room",
      checked: false,
      habit: {
        formula: "Done?",
        recordDb: "rec-db-id",
        trackerDb: "tracker-db",
        relationProp: "Habit",
        dateProp: "Datum",
      },
    };
    writePlanCache(cacheWith([habit, todo("b1", "Mathe üben")]));
    expect(planTasksForGuard()).toContainEqual({
      id: "h2",
      text: "Room",
      mode: "habit",
      doneProp: "",
      doneType: "checkbox",
      recordDb: "rec-db-id",
      relationProp: "Habit",
      dateProp: "Datum",
    });
    // Without the record columns the guard cannot add the record page.
    writePlanCache(cacheWith([{ ...habit, habit: { formula: "Done?", recordDb: "rec-db-id", trackerDb: "tracker-db" } }]));
    expect(planTasksForGuard()).toEqual([]);
  });

  test("a task with its own minutes carries them to the guard", () => {
    writePlanCache(cacheWith([todo("b1", "Mathe üben"), todo("b2", "Aufräumen")]));
    const tasks = planTasksForGuard(readPlanCache(), { b1: 12, b2: 99 });
    expect(tasks).toContainEqual({
      id: "b1",
      text: "Mathe üben",
      mode: "block",
      doneProp: "",
      doneType: "checkbox",
      bonus: 12,
    });
    // A wild value is clamped; a task without its own value has no bonus field.
    expect(tasks.find((task) => task.id === "b2")?.bonus).toBe(30);
    expect(planTasksForGuard(readPlanCache())[0]).not.toHaveProperty("bonus");
    expect(taskBonusMinutes("b1", { b1: 12 }, 3)).toBe(12);
    expect(taskBonusMinutes("b2", { b1: 12 }, 3)).toBe(3);
    expect(taskBonusMinutes("b1", {}, 3)).toBe(3);
  });

  test("ticking a habit adds a record page with today's date", async () => {
    const calls: { method: string; path: string; body?: unknown }[] = [];
    const request: NotionRequest = async (method, path, body) => {
      calls.push({ method, path, body });
      if (path === "/databases/rec-db-id") {
        return {
          status: 200,
          data: {
            properties: {
              Name: { type: "title" },
              Habit: { type: "relation", relation: { database_id: "tracker-db" } },
              Datum: { type: "date" },
            },
          },
        };
      }
      return { status: 200, data: { id: "new-page" } };
    };
    const item: PlanItem = {
      id: "h2",
      kind: "task",
      text: "Room",
      checked: false,
      habit: { formula: "Done?", recordDb: "rec-db-id", trackerDb: "tracker-db" },
    };
    expect((await tickPlanItem("ntn_test", item, request)).ok).toBe(true);
    expect(calls[0]).toEqual({ method: "GET", path: "/databases/rec-db-id", body: undefined });
    expect(calls[1]?.method).toBe("POST");
    expect(calls[1]?.path).toBe("/pages");
    const body = calls[1]?.body as { parent: unknown; properties: Record<string, { relation?: { id: string }[]; date?: { start: string } }> };
    expect(body.parent).toEqual({ database_id: "rec-db-id" });
    expect(body.properties.Habit.relation).toEqual([{ id: "h2" }]);
    expect(body.properties.Datum.date?.start).toMatch(/^\d{4}-\d{2}-\d{2}$/);
  });
});

describe("Daily Plan tick (only Notion's confirmation counts)", () => {
  test("a page to-do is ticked with PATCH /blocks/{id}", async () => {
    const calls: { method: string; path: string; body?: unknown }[] = [];
    const request: NotionRequest = async (method, path, body) => {
      calls.push({ method, path, body });
      return { status: 200, data: { id: "b1" } };
    };
    const result = await tickPlanItem("ntn_test", todo("b1", "Mathe üben"), request);
    expect(result.ok).toBe(true);
    expect(calls).toEqual([{ method: "PATCH", path: "/blocks/b1", body: { to_do: { checked: true } } }]);
  });

  test("a database checkbox task and a status task send the right properties", async () => {
    const calls: { method: string; path: string; body?: unknown }[] = [];
    const request: NotionRequest = async (method, path, body) => {
      calls.push({ method, path, body });
      return { status: 200, data: { id: "p1" } };
    };
    const checkboxTask: PlanItem = {
      id: "p1",
      kind: "task",
      text: "Aufgabe",
      checked: false,
      doneProp: "Erledigt",
      doneType: "checkbox",
    };
    expect((await tickPlanItem("ntn_test", checkboxTask, request)).ok).toBe(true);
    const statusTask: PlanItem = { ...checkboxTask, id: "p2", doneProp: "Status", doneType: "status" };
    expect((await tickPlanItem("ntn_test", statusTask, request)).ok).toBe(true);
    expect(calls[0]).toEqual({
      method: "PATCH",
      path: "/pages/p1",
      body: { properties: { Erledigt: { checkbox: true } } },
    });
    expect(calls[1]).toEqual({
      method: "PATCH",
      path: "/pages/p2",
      body: { properties: { Status: { status: { name: "Done" } } } },
    });
  });

  test("a heading or paragraph cannot be ticked", async () => {
    let called = false;
    const request: NotionRequest = async () => {
      called = true;
      return { status: 200, data: {} };
    };
    const result = await tickPlanItem("ntn_test", { id: "h1", kind: "heading", text: "Titel", checked: false }, request);
    expect(result.ok).toBe(false);
    expect(called).toBe(false);
  });

  test("a failed write is not confirmed and leaves the cache open", async () => {
    writePlanCache(cacheWith([todo("b1", "Mathe üben")]));
    const failing: NotionRequest = async () => ({ status: 500, data: null });
    const item = openPlanItems(readPlanCache()!.items)[0];
    const result = await tickPlanItem("ntn_test", item, failing);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Notion");
    // Not marked: the cache still lists the task as open.
    expect(openPlanItems(readPlanCache()!.items).length).toBe(1);

    const networkDown: NotionRequest = async () => {
      throw new Error("offline");
    };
    const offline = await tickPlanItem("ntn_test", item, networkDown);
    expect(offline.ok).toBe(false);
    expect(openPlanItems(readPlanCache()!.items).length).toBe(1);
  });

  test("after a confirmed write the cache marks the item done and the guard list shrinks", async () => {
    writePlanCache(
      cacheWith([
        todo("b1", "Mathe üben"),
        { id: "p1", kind: "task", text: "Aufgabe", checked: false, doneProp: "Erledigt", doneType: "checkbox" },
      ]),
    );
    const before = planTasksForGuard();
    expect(before.map((task) => `${task.mode}:${task.id}`)).toEqual(["block:b1", "page:p1"]);
    const confirming: NotionRequest = async () => ({ status: 200, data: { id: "b1" } });
    const result = await tickPlanItem("ntn_test", todo("b1", "Mathe üben"), confirming);
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    markPlanItemChecked("b1");
    expect(openPlanItems(readPlanCache()!.items).map((item) => item.id)).toEqual(["p1"]);
    expect(planTasksForGuard().map((task) => task.id)).toEqual(["p1"]);
  });

  test("without a token no request is made", async () => {
    let called = false;
    const request: NotionRequest = async () => {
      called = true;
      return { status: 200, data: {} };
    };
    const result = await tickPlanItem("", todo("b1", "x"), request);
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Token");
    expect(called).toBe(false);
  });
});

describe("Daily Plan cache and refresh", () => {
  test("the cache survives a read/write round trip and never holds a token", () => {
    writePlanCache(cacheWith([todo("b1", "Mathe üben")], 5000));
    const raw = mem.get(PLAN_CACHE_KEY) ?? "";
    expect(raw).not.toContain("token");
    expect(raw).not.toContain("ntn_");
    const cache = readPlanCache();
    expect(cache?.items.length).toBe(1);
    expect(cache?.fetchedAt).toBe(5000);
    clearPlanCache();
    expect(readPlanCache()).toBeNull();
  });

  test("offline keeps the old cache and returns one calm line", async () => {
    writePlanCache(cacheWith([todo("b1", "Mathe üben")], 1000));
    const offline: NotionRequest = async () => {
      throw new Error("no network");
    };
    const result = await refreshDailyPlan({
      token: "ntn_test",
      source: cacheWith([]).source,
      force: true,
      request: offline,
    });
    expect(result.ok).toBe(false);
    expect(result.error).toContain("Verbindung");
    expect(readPlanCache()?.items[0]?.text).toBe("Mathe üben");
    expect(result.cache?.fetchedAt).toBe(1000);
  });

  test("a fresh cache is reused on resume; after 10 minutes or with force it refreshes", async () => {
    let calls = 0;
    const request: NotionRequest = async (method, path) => {
      if (method === "GET" && path.startsWith("/blocks/")) {
        calls += 1;
        return { status: 200, data: { results: [], has_more: false, next_cursor: null } };
      }
      // Not a database: the plain id is treated as a page.
      return { status: 404, data: { code: "object_not_found" } };
    };
    const base = cacheWith([]);
    writePlanCache(base);
    // 5 minutes later: no request (cache is fresh).
    const early = await refreshDailyPlan({ token: "ntn_test", source: base.source, now: base.fetchedAt + 5 * 60_000, request });
    expect(early.ok).toBe(true);
    expect(calls).toBe(0);
    // 10 minutes later: resumes refresh.
    const late = await refreshDailyPlan({ token: "ntn_test", source: base.source, now: base.fetchedAt + 10 * 60_000, request });
    expect(late.ok).toBe(true);
    expect(calls).toBe(1);
    // forced refresh always goes out.
    await refreshDailyPlan({ token: "ntn_test", source: base.source, now: base.fetchedAt + 10 * 60_000 + 1, force: true, request });
    expect(calls).toBe(2);
    const latest = readPlanCache()!;
    expect(planCacheFresh(latest, latest.fetchedAt + 5 * 60_000)).toBe(true);
    expect(planCacheFresh(latest, latest.fetchedAt + 11 * 60_000)).toBe(false);
  });

  test("a cached page plan refreshes and stores items for the guard", async () => {
    const source = `https://www.notion.so/ws/Plan-${DB_ID}`;
    const request: NotionRequest = async (method, path) => {
      if (method === "GET" && path.startsWith(`/blocks/${DB_ID}/children`)) {
        return {
          status: 200,
          data: {
            has_more: false,
            next_cursor: null,
            results: [
              { id: "t1", type: "to_do", to_do: { rich_text: [{ plain_text: "Mathe üben" }], checked: false } },
              { id: "t2", type: "to_do", to_do: { rich_text: [{ plain_text: "Schon fertig" }], checked: true } },
            ],
          },
        };
      }
      // probe for unknown mode: it is not a database, so treat it as a page.
      return { status: 404, data: { code: "object_not_found" } };
    };
    const result = await refreshDailyPlan({
      token: "ntn_test",
      source,
      today: "2026-12-18",
      now: 12_345,
      force: true,
      request,
    });
    expect(result.ok).toBe(true);
    expect(result.cache?.mode).toBe("page");
    expect(result.cache?.fetchedAt).toBe(12_345);
    expect(openPlanItems(result.cache?.items ?? []).map((item) => item.id)).toEqual(["t1"]);
    expect(planTasksForGuard(result.cache)).toEqual([
      { id: "t1", text: "Mathe üben", mode: "block", doneProp: "", doneType: "checkbox" },
    ]);
  });

  test("a bad source or missing token gives one calm line instead of throwing", async () => {
    const bad = await refreshDailyPlan({ token: "ntn_test", source: "kein link", force: true });
    expect(bad.ok).toBe(false);
    expect(bad.error).toContain("Link");
    const noToken = await refreshDailyPlan({ token: "", source: "abc", force: true });
    expect(noToken.ok).toBe(false);
    expect(noToken.error).toContain("Token");
    const tooMany: NotionReply = { status: 429, data: { code: "rate_limited" } };
    const limited: NotionRequest = async () => tooMany;
    const res = await refreshDailyPlan({
      token: "ntn_test",
      source: `https://www.notion.so/ws/Plan-${DB_ID}?v=abc`,
      force: true,
      request: limited,
    });
    expect(res.ok).toBe(false);
    expect(res.error).toContain("ausgelastet");
  });
});
