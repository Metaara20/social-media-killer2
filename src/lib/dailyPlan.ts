/**
 * Daily Plan: reads a Notion page or a Notion task database with the token
 * that already lives on this device, caches the result locally and writes a
 * tick back to Notion. Pure parsing, request building, caching and ticking
 * are separated so they can be tested with a fake request.
 *
 * The cache holds only text and ids — never the token. The home card works
 * offline from the cache and shows the time of the last update.
 */
import { dayKey } from "./store";
import {
  cleanNotionToken,
  notionError,
  notionRequest,
  notionToken,
  type NotionReply,
  type NotionRequest,
} from "./notionHttp";

export const PLAN_CACHE_KEY = "smk.notion.plan.cache.v1";
export const PLAN_MAX_AGE_MS = 10 * 60 * 1000;
const PLAN_EVENT = "smk-plan-updated";

export type PlanMode = "page" | "database";
export type PlanItemKind = "heading" | "paragraph" | "todo" | "task";

export interface PlanItem {
  /** Block id (page to-dos) or page id (database tasks). */
  id: string;
  kind: PlanItemKind;
  text: string;
  checked: boolean;
  /** Database mode only: the property that stores "done". */
  doneProp?: string;
  doneType?: "checkbox" | "status";
  /** Database mode only: YYYY-MM-DD of the row's date, empty when none. */
  date?: string;
  /**
   * Habit tracker rows: the done state is a formula and ticking adds a record
   * page in the linked records database (like Notion's "Do Now" button).
   * relationProp and dateProp are the column names in the records database.
   */
  habit?: {
    formula: string;
    recordDb: string;
    trackerDb: string;
    relationProp?: string;
    dateProp?: string;
  };
}

export interface PlanCache {
  source: string;
  mode: PlanMode;
  fetchedAt: number;
  /** Local day of the fetch. */
  day: string;
  items: PlanItem[];
  /** Short diagnostic text: what was read and found (temporary, helps setup). */
  diag?: string;
}

export interface PlanSource {
  mode: PlanMode | "unknown";
  id: string;
}

export interface PlanDbProps {
  /** Name of the checkbox or status property; empty = look it up. */
  doneProp?: string;
  /** Name of the date property; empty = look it up. */
  dateProp?: string;
  today?: string;
}

/** A failed Notion call with a calm message. */
export class PlanFailure extends Error {
  status: number;
  data: Record<string, unknown> | null;

  constructor(message: string, status = 0, data: Record<string, unknown> | null = null) {
    super(message);
    this.name = "PlanFailure";
    this.status = status;
    this.data = data;
  }
}

export function planErrorLine(error: unknown): string {
  if (error instanceof PlanFailure) return error.message;
  return "Keine Verbindung zu Notion. Prüfe das Internet.";
}

/* ------------------------------------------------------------ source */

/** Canonical 32-hex Notion id from a raw id, a UUID or a URL slug. */
export function canonicalId(raw: string): string {
  const text = `${raw ?? ""}`.trim();
  if (!text) return "";
  const dashed = text.match(/[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}/gi) ?? [];
  const plain = text.match(/[0-9a-f]{32}/gi) ?? [];
  const all = [...dashed.map((id) => id.replace(/-/g, "")), ...plain].map((id) => id.toLowerCase());
  return all.length > 0 ? all[all.length - 1] : "";
}

/**
 * Reads a pasted Notion page URL, database URL or plain id.
 * A URL with `?v=` is a database view; a URL with `?p=` is a page; a plain
 * id is probed against Notion when loading (`mode: "unknown"`).
 */
export function parseNotionSource(raw: string): PlanSource | null {
  const text = `${raw ?? ""}`.trim();
  if (!text) return null;
  let url: URL | null = null;
  try {
    url = new URL(/^https?:\/\//i.test(text) ? text : `https://${text}`);
  } catch {
    url = null;
  }
  if (url && (/(^|\.)notion\.(so|site)$/i.test(url.hostname) || /^app\.notion\.com$/i.test(url.hostname))) {
    const view = url.searchParams.get("v");
    const pageParam = url.searchParams.get("p");
    const pathId = canonicalId(url.pathname);
    if (view && pathId) return { mode: "database", id: pathId };
    if (pageParam && canonicalId(pageParam)) return { mode: "page", id: canonicalId(pageParam) };
    if (pathId) return { mode: "unknown", id: pathId };
    return null;
  }
  const id = canonicalId(text);
  return id ? { mode: "unknown", id } : null;
}

/* ------------------------------------------------------------- blocks */

function plainText(value: unknown): string {
  if (!Array.isArray(value)) return "";
  return value
    .map((part) => {
      const item = part as { plain_text?: string; text?: { content?: string } } | null;
      return `${item?.plain_text ?? item?.text?.content ?? ""}`;
    })
    .join("")
    .trim();
}

/**
 * Turns page blocks into visible items: headings, paragraphs and to-dos.
 * Other blocks (images, dividers, ...) are skipped.
 */
export function parseBlocks(blocks: unknown[]): PlanItem[] {
  const items: PlanItem[] = [];
  for (const raw of Array.isArray(blocks) ? blocks : []) {
    const block = raw as { id?: string; type?: string; [key: string]: unknown } | null;
    if (!block || typeof block !== "object" || typeof block.id !== "string" || !block.id) continue;
    const type = `${block.type ?? ""}`;
    const data = (block[type] ?? {}) as { rich_text?: unknown; checked?: unknown };
    const text = plainText(data.rich_text);
    if (type === "heading_1" || type === "heading_2" || type === "heading_3") {
      if (text) items.push({ id: block.id, kind: "heading", text, checked: false });
    } else if (type === "paragraph") {
      if (text) items.push({ id: block.id, kind: "paragraph", text, checked: false });
    } else if (type === "to_do") {
      items.push({
        id: block.id,
        kind: "todo",
        text: text || "(Aufgabe ohne Text)",
        checked: data.checked === true,
      });
    }
  }
  return items;
}

/** Reads all blocks of a page, following `has_more` / `next_cursor`. */
async function fetchBlockChildren(pageId: string, request: NotionRequest): Promise<unknown[]> {
  const blocks: unknown[] = [];
  let cursor = "";
  for (let page = 0; page < 50; page += 1) {
    const query = `page_size=100${cursor ? `&start_cursor=${encodeURIComponent(cursor)}` : ""}`;
    const res = await request("GET", `/blocks/${pageId}/children?${query}`);
    if (res.status < 200 || res.status >= 300) {
      throw new PlanFailure(notionError(res.status, res.data), res.status, res.data);
    }
    blocks.push(...(Array.isArray(res.data?.results) ? res.data.results : []));
    const next = typeof res.data?.next_cursor === "string" ? res.data.next_cursor : "";
    if (res.data?.has_more === true && next) cursor = next;
    else break;
  }
  return blocks;
}

export async function fetchPageItems(pageId: string, request: NotionRequest): Promise<PlanItem[]> {
  return parseBlocks(await fetchBlockChildren(pageId, request));
}

/** Databases embedded in a page: child_database blocks and linked database views. */
export function childDatabaseIds(blocks: unknown[]): string[] {
  const ids: string[] = [];
  for (const raw of Array.isArray(blocks) ? blocks : []) {
    const block = raw as {
      id?: string;
      type?: string;
      link_to_page?: { type?: string; database_id?: string };
    } | null;
    if (!block || typeof block !== "object") continue;
    if (block.type === "child_database" && typeof block.id === "string" && block.id) ids.push(block.id);
    const link = block.link_to_page;
    if (block.type === "link_to_page" && link?.type === "database_id" && typeof link.database_id === "string" && link.database_id) {
      ids.push(link.database_id.replace(/-/g, ""));
    }
  }
  return ids;
}

/** Like childDatabaseIds, but also looks into nested blocks (columns, toggles). */
async function collectDatabaseIds(
  blocks: unknown[],
  request: NotionRequest,
  depth: number,
  budget: { left: number },
): Promise<string[]> {
  const ids = childDatabaseIds(blocks);
  if (depth <= 0) return ids;
  for (const raw of blocks) {
    const block = raw as { id?: string; type?: string; has_children?: boolean } | null;
    if (!block || !block.has_children || typeof block.id !== "string" || !block.id) continue;
    if (block.type === "child_page" || block.type === "child_database") continue;
    if (budget.left <= 0) break;
    budget.left -= 1;
    try {
      const kids = await fetchBlockChildren(block.id, request);
      ids.push(...(await collectDatabaseIds(kids, request, depth - 1, budget)));
    } catch {
      // a block we cannot read is simply skipped
    }
  }
  return ids;
}

/** One calm line about a database: its title and its columns with types. */
async function databaseDiag(dbId: string, request: NotionRequest): Promise<string> {
  try {
    const res = await request("GET", `/databases/${dbId}`);
    if (res.status < 200 || res.status >= 300) return `Datenbank ${dbId}: Fehler ${res.status}`;
    const properties = (res.data?.properties ?? {}) as Record<string, { type?: string }>;
    const cols = Object.entries(properties)
      .map(([name, prop]) => `${name} (${prop?.type ?? "?"})`)
      .join(", ");
    const title = Array.isArray(res.data?.title)
      ? (res.data.title as { plain_text?: string }[]).map((part) => part?.plain_text ?? "").join("")
      : "";
    return `Datenbank „${title || dbId}“: ${cols || "keine Spalten"}`;
  } catch {
    return `Datenbank ${dbId}: keine Verbindung`;
  }
}

/* ----------------------------------------------------------- database */

type PropertyDef = { type?: string; [key: string]: unknown };

function isDoneStatus(value: unknown): boolean {
  const name = `${(value as { name?: string } | null)?.name ?? ""}`.trim().toLowerCase();
  return ["done", "fertig", "erledigt", "complete", "completed", "abgeschlossen"].includes(name);
}

export interface DatabaseSchema {
  titleProp: string;
  doneProp: string;
  doneType: "checkbox" | "status";
  dateProp: string;
  /** Set when the database is a habit tracker: done is a formula, ticking adds a record. */
  habit?: { formula: string; relationProp: string; recordDb: string };
}

const plainName = (name: string): string => name.trim().replace(/[?!.:]+$/, "").trim();
const normId = (id: unknown): string => `${id ?? ""}`.replace(/-/g, "").toLowerCase();

/** Finds a habit tracker shape: a formula like "Done?" plus a relation to records. */
function habitShape(
  properties: Record<string, PropertyDef>,
  names: string[],
): { formula: string; relationProp: string; recordDb: string } | undefined {
  const formula = names.find(
    (name) =>
      properties[name]?.type === "formula" && /^(erledigt|done|fertig|completed?)$/i.test(plainName(name)),
  );
  if (!formula) return undefined;
  const relationProp = names.find((name) => {
    const relation = properties[name]?.relation as { database_id?: string } | undefined;
    return properties[name]?.type === "relation" && typeof relation?.database_id === "string" && relation.database_id.length > 0;
  });
  if (!relationProp) return undefined;
  const relation = properties[relationProp]?.relation as { database_id?: string };
  return { formula, relationProp, recordDb: `${relation.database_id}` };
}

/** Finds the title, the done (checkbox/status) and the date property. */
export function databaseSchema(properties: Record<string, PropertyDef>, wanted: PlanDbProps = {}): DatabaseSchema {
  const names = Object.keys(properties ?? {});
  const titleProp = names.find((name) => properties[name]?.type === "title") ?? "Name";
  const habit = habitShape(properties, names);
  const wantedDone = `${wanted.doneProp ?? ""}`.trim();
  let doneProp = "";
  let doneType: "checkbox" | "status" = "checkbox";
  if (wantedDone) {
    const type = `${properties[wantedDone]?.type ?? ""}`;
    if (properties[wantedDone] && (type === "checkbox" || type === "status")) {
      doneProp = wantedDone;
      doneType = type;
    } else if (habit) {
      // Habit tracker: the done state comes from the formula, not the set column.
      doneProp = habit.formula;
    } else {
      throw new PlanFailure(`Die Spalte „${wantedDone}“ gibt es nicht als Checkbox oder Status.`);
    }
  } else {
    const candidates = names.filter((name) => {
      const type = properties[name]?.type;
      return type === "checkbox" || type === "status";
    });
    doneProp = candidates.find((name) => /^(erledigt|done|fertig|completed?)$/i.test(plainName(name))) ?? candidates[0] ?? "";
    if (!doneProp) {
      if (!habit) throw new PlanFailure("Keine Erledigt-Spalte (Checkbox oder Status) in der Datenbank.");
      doneProp = habit.formula;
    }
    doneType = properties[doneProp]?.type === "status" ? "status" : "checkbox";
  }
  const wantedDate = `${wanted.dateProp ?? ""}`.trim();
  let dateProp = "";
  if (wantedDate) {
    if (properties[wantedDate]?.type === "date") dateProp = wantedDate;
    else throw new PlanFailure(`Die Spalte „${wantedDate}“ gibt es nicht als Datum.`);
  } else {
    dateProp = names.find((name) => properties[name]?.type === "date") ?? "";
  }
  const base: DatabaseSchema = { titleProp, doneProp, doneType, dateProp };
  return habit ? { ...base, habit } : base;
}

/** Reads the database schema (GET /databases/{id}). */
export async function fetchDatabaseSchema(
  databaseId: string,
  wanted: PlanDbProps,
  request: NotionRequest,
): Promise<DatabaseSchema> {
  const res = await request("GET", `/databases/${databaseId}`);
  if (res.status < 200 || res.status >= 300) {
    throw new PlanFailure(notionError(res.status, res.data), res.status, res.data);
  }
  const properties = (res.data?.properties ?? {}) as Record<string, PropertyDef>;
  return databaseSchema(properties, wanted);
}

/** The query body for today's tasks: date equals today or empty. */
export function taskQueryBody(schema: DatabaseSchema, today: string, cursor?: string): Record<string, unknown> {
  const body: Record<string, unknown> = { page_size: 100 };
  // A habit tracker lists every habit every day, whatever the rows' dates are.
  if (schema.dateProp && !schema.habit) {
    body.filter = {
      or: [
        { property: schema.dateProp, date: { equals: today } },
        { property: schema.dateProp, date: { is_empty: true } },
      ],
    };
  }
  if (cursor) body.start_cursor = cursor;
  return body;
}

/** Turns database rows into task items, open today first. */
export function parseTaskPages(rows: unknown[], schema: DatabaseSchema, today: string): PlanItem[] {
  const tasks: PlanItem[] = [];
  for (const raw of Array.isArray(rows) ? rows : []) {
    const page = raw as { id?: string; properties?: Record<string, PropertyDef> } | null;
    if (!page || typeof page !== "object" || typeof page.id !== "string" || !page.id) continue;
    const props = page.properties ?? {};
    const text = plainText(props[schema.titleProp]?.title) || "(Aufgabe ohne Text)";
    const doneValue = props[schema.doneProp];
    const formula = (props[schema.habit?.formula ?? ""]?.formula ?? null) as { type?: string; boolean?: boolean } | null;
    const checked = schema.habit
      ? formula?.type === "boolean" && formula.boolean === true
      : schema.doneType === "status"
        ? isDoneStatus(doneValue?.status)
        : doneValue?.checkbox === true;
    const dateStart = `${((props[schema.dateProp]?.date as { start?: string } | undefined)?.start ?? "")}`.slice(0, 10);
    tasks.push({
      id: page.id,
      kind: "task",
      text,
      checked,
      doneProp: schema.doneProp,
      doneType: schema.doneType,
      date: dateStart,
    });
  }
  const rank = (task: PlanItem): number => {
    if (task.date === today && !task.checked) return 0;
    if (!task.date && !task.checked) return 1;
    if (!task.checked) return 2;
    return 3;
  };
  return tasks.map((task, index) => ({ task, index })).sort((a, b) => rank(a.task) - rank(b.task) || a.index - b.index).map((entry) => entry.task);
}

/** Queries a task database for today's tasks, following pagination. */
export async function fetchDatabaseTasks(
  databaseId: string,
  wanted: PlanDbProps,
  request: NotionRequest,
): Promise<PlanItem[]> {
  const today = `${wanted.today ?? ""}` || dayKey();
  const schema = await fetchDatabaseSchema(databaseId, wanted, request);
  const rows: unknown[] = [];
  let cursor = "";
  for (let page = 0; page < 50; page += 1) {
    const res = await request(
      "POST",
      `/databases/${databaseId}/query`,
      taskQueryBody(schema, today, cursor),
    );
    if (res.status < 200 || res.status >= 300) {
      throw new PlanFailure(notionError(res.status, res.data), res.status, res.data);
    }
    rows.push(...(Array.isArray(res.data?.results) ? res.data.results : []));
    const next = typeof res.data?.next_cursor === "string" ? res.data.next_cursor : "";
    if (res.data?.has_more === true && next) cursor = next;
    else break;
  }
  const tasks = parseTaskPages(rows, schema, today);
  if (!schema.habit) return tasks;
  // Learn the record columns now so the background guard can tick without a schema read.
  let columns: { relationProp?: string; dateProp?: string } = {};
  try {
    const resolved = await resolveRecordColumns(schema.habit.recordDb, databaseId, request);
    if (!("error" in resolved)) columns = resolved;
  } catch {
    // columns stay unknown; ticking looks them up later
  }
  const habit = {
    formula: schema.habit.formula,
    recordDb: schema.habit.recordDb,
    trackerDb: databaseId,
    relationProp: columns.relationProp,
    dateProp: columns.dateProp,
  };
  return tasks.map((task) => ({ ...task, habit }));
}

/** Finds the column in the records database that links back and the date column. */
async function resolveRecordColumns(
  recordDb: string,
  trackerDb: string,
  request: NotionRequest,
): Promise<{ relationProp: string; dateProp: string } | { error: string }> {
  const meta = await request("GET", `/databases/${recordDb}`);
  if (meta.status < 200 || meta.status >= 300) return { error: notionError(meta.status, meta.data) };
  const props = (meta.data?.properties ?? {}) as Record<string, PropertyDef>;
  const relationProp = Object.keys(props).find((name) => {
    const relation = props[name]?.relation as { database_id?: string } | undefined;
    return props[name]?.type === "relation" && normId(relation?.database_id) === normId(trackerDb);
  });
  const dateProp = Object.keys(props).find((name) => props[name]?.type === "date");
  if (!relationProp) return { error: "In der Datensatz-Datenbank fehlt die Verknüpfung zur Gewohnheit." };
  if (!dateProp) return { error: "In der Datensatz-Datenbank fehlt eine Datum-Spalte." };
  return { relationProp, dateProp };
}

/* --------------------------------------------------------------- tick */

export interface TickResult {
  ok: boolean;
  error?: string;
}

/**
 * Writes a tick to Notion. `ok: true` only when Notion answered 2xx; any
 * failure is reported and never counts as done.
 */
export async function tickPlanItem(
  token: string,
  item: PlanItem,
  request?: NotionRequest,
): Promise<TickResult> {
  if (!item || !item.id) return { ok: false, error: "Aufgabe ohne ID." };
  if (item.checked) return { ok: true };
  if (item.kind !== "todo" && item.kind !== "task") {
    return { ok: false, error: "Dieser Eintrag lässt sich nicht abhaken." };
  }
  const clean = cleanNotionToken(token);
  if (!clean) return { ok: false, error: "Kein Notion-Token eingetragen." };
  const req = request ?? notionRequest(clean);
  try {
    let res: NotionReply;
    if (item.kind === "todo") {
      res = await req("PATCH", `/blocks/${item.id}`, { to_do: { checked: true } });
    } else if (item.habit) {
      // Habit tracker: like the "Do Now" button, add a record page for today.
      const { recordDb, trackerDb } = item.habit;
      let columns: { relationProp: string; dateProp: string } | null =
        item.habit.relationProp && item.habit.dateProp
          ? { relationProp: item.habit.relationProp, dateProp: item.habit.dateProp }
          : null;
      if (!columns) {
        const resolved = await resolveRecordColumns(recordDb, trackerDb, req);
        if ("error" in resolved) return { ok: false, error: resolved.error };
        columns = resolved;
      }
      res = await req("POST", "/pages", {
        parent: { database_id: recordDb },
        properties: {
          [columns.relationProp]: { relation: [{ id: item.id }] },
          [columns.dateProp]: { date: { start: dayKey() } },
        },
      });
    } else {
      const prop = item.doneProp || "Erledigt";
      const value = item.doneType === "status" ? { status: { name: "Done" } } : { checkbox: true };
      res = await req("PATCH", `/pages/${item.id}`, { properties: { [prop]: value } });
    }
    if (res.status < 200 || res.status >= 300) {
      return { ok: false, error: notionError(res.status, res.data) };
    }
    return { ok: true };
  } catch {
    return { ok: false, error: "Keine Verbindung zu Notion. Prüfe das Internet." };
  }
}

/* -------------------------------------------------------------- cache */

function sanitizeItem(raw: unknown): PlanItem | null {
  const item = raw as Partial<PlanItem> | null;
  if (!item || typeof item !== "object" || typeof item.id !== "string" || !item.id) return null;
  const kinds: PlanItemKind[] = ["heading", "paragraph", "todo", "task"];
  const kind = kinds.includes(item.kind as PlanItemKind) ? (item.kind as PlanItemKind) : null;
  if (!kind) return null;
  return {
    id: item.id,
    kind,
    text: `${item.text ?? ""}`.slice(0, 2000),
    checked: item.checked === true,
    doneProp: typeof item.doneProp === "string" ? item.doneProp : undefined,
    doneType: item.doneType === "status" ? "status" : item.doneType === "checkbox" ? "checkbox" : undefined,
    date: typeof item.date === "string" ? item.date : undefined,
    habit: sanitizeHabit(item.habit),
  };
}

function sanitizeHabit(raw: unknown): PlanItem["habit"] | undefined {
  const habit = raw as Partial<NonNullable<PlanItem["habit"]>> | null;
  if (!habit || typeof habit !== "object") return undefined;
  const { formula, recordDb, trackerDb, relationProp, dateProp } = habit;
  if (typeof formula !== "string" || typeof recordDb !== "string" || typeof trackerDb !== "string") return undefined;
  if (!formula || !recordDb || !trackerDb) return undefined;
  return {
    formula,
    recordDb,
    trackerDb,
    relationProp: typeof relationProp === "string" && relationProp ? relationProp : undefined,
    dateProp: typeof dateProp === "string" && dateProp ? dateProp : undefined,
  };
}

export function readPlanCache(): PlanCache | null {
  try {
    const raw = localStorage.getItem(PLAN_CACHE_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as Partial<PlanCache> | null;
    if (!parsed || typeof parsed !== "object") return null;
    if (typeof parsed.source !== "string" || typeof parsed.fetchedAt !== "number") return null;
    if (!Number.isFinite(parsed.fetchedAt)) return null;
    const items = Array.isArray(parsed.items)
      ? parsed.items.map(sanitizeItem).filter((item): item is PlanItem => item !== null)
      : [];
    return {
      source: parsed.source,
      mode: parsed.mode === "database" ? "database" : "page",
      fetchedAt: parsed.fetchedAt,
      day: typeof parsed.day === "string" && parsed.day ? parsed.day : dayKey(new Date(parsed.fetchedAt)),
      items,
      diag: typeof parsed.diag === "string" ? parsed.diag : undefined,
    };
  } catch {
    return null;
  }
}

function notifyPlanChanged(): void {
  try {
    window.dispatchEvent(new Event(PLAN_EVENT));
  } catch {
    // no window (tests): nothing to notify
  }
}

export function onPlanChanged(listener: () => void): () => void {
  window.addEventListener(PLAN_EVENT, listener);
  return () => window.removeEventListener(PLAN_EVENT, listener);
}

export function writePlanCache(cache: PlanCache): void {
  try {
    localStorage.setItem(PLAN_CACHE_KEY, JSON.stringify(cache));
  } catch {
    // private mode: the card works for this view only
  }
  notifyPlanChanged();
}

export function clearPlanCache(): void {
  try {
    localStorage.removeItem(PLAN_CACHE_KEY);
  } catch {
    // nothing stored
  }
  notifyPlanChanged();
}

/** True while the last fetch is younger than the refresh window (10 min). */
export function planCacheFresh(cache: PlanCache | null, now: number = Date.now(), maxAgeMs: number = PLAN_MAX_AGE_MS): boolean {
  if (!cache) return false;
  const age = now - cache.fetchedAt;
  return age >= 0 && age < maxAgeMs;
}

/** Marks an item checked in the local cache (call only after Notion confirmed). */
export function markPlanItemChecked(id: string): PlanCache | null {
  const cache = readPlanCache();
  if (!cache) return null;
  const next: PlanCache = {
    ...cache,
    items: cache.items.map((item) => (item.id === id ? { ...item, checked: true } : item)),
  };
  writePlanCache(next);
  return next;
}

/* ------------------------------------------------------------ loading */

export interface PlanRefreshOptions {
  token?: string;
  source?: string;
  doneProp?: string;
  dateProp?: string;
  today?: string;
  now?: number;
  request?: NotionRequest;
  force?: boolean;
}

export interface PlanRefreshResult {
  ok: boolean;
  cache: PlanCache | null;
  error?: string;
}

/**
 * Loads the Daily Plan from Notion and stores it in the cache. Without
 * `force`, a fresh cache for the same source is reused (at most every 10
 * minutes on resume). On failure the old cache stays and one calm line is
 * returned; nothing blocks the app.
 */
export async function refreshDailyPlan(options: PlanRefreshOptions = {}): Promise<PlanRefreshResult> {
  const token = cleanNotionToken(options.token ?? notionToken());
  const existing = readPlanCache();
  if (!token) return { ok: false, cache: existing, error: "Kein Notion-Token eingetragen." };
  const source = `${options.source ?? ""}`.trim();
  if (!source) return { ok: false, cache: existing, error: "Kein Daily Plan eingetragen." };
  if (!options.force && existing && existing.source === source && planCacheFresh(existing, options.now)) {
    return { ok: true, cache: existing };
  }
  const parsed = parseNotionSource(source);
  if (!parsed) {
    return { ok: false, cache: existing, error: "Link oder ID nicht erkannt. Kopiere den Notion-Link oder die 32-stellige ID." };
  }
  const request = options.request ?? notionRequest(token);
  const today = options.today ?? dayKey();
  const now = options.now ?? Date.now();
  try {
    let mode: PlanMode;
    if (parsed.mode === "unknown") {
      const probe = await request("GET", `/databases/${parsed.id}`);
      mode = probe.status >= 200 && probe.status < 300 ? "database" : "page";
    } else {
      mode = parsed.mode;
    }
    const wanted = { doneProp: options.doneProp, dateProp: options.dateProp, today };
    let items: PlanItem[];
    let diag = "";
    if (mode === "database") {
      items = await fetchDatabaseTasks(parsed.id, wanted, request);
      const firstHabit = items.find((item) => item.habit)?.habit;
      let habitNote = "";
      if (firstHabit) {
        habitNote =
          firstHabit.relationProp && firstHabit.dateProp
            ? " · Gewohnheits-Tracker (Done? Formel) · Habit Records bereit"
            : " · Gewohnheits-Tracker (Done? Formel) · Habit Records nicht lesbar (Verknüpfung oder Datum fehlt)";
      }
      diag = `${items.length} Zeilen${habitNote} · ${await databaseDiag(parsed.id, request)}`;
    } else {
      const blocks = await fetchBlockChildren(parsed.id, request);
      items = parseBlocks(blocks);
      const types = new Map<string, number>();
      for (const raw of blocks) {
        const type = `${(raw as { type?: string } | null)?.type ?? "?"}`;
        types.set(type, (types.get(type) ?? 0) + 1);
      }
      const parts = [`Seite: ${[...types].map(([type, count]) => `${type}×${count}`).join(", ") || "leer"}`];
      // A page like a habit tracker holds its rows in an embedded database.
      const dbIds = await collectDatabaseIds(blocks, request, 2, { left: 15 });
      if (dbIds.length === 0) parts.push("keine eingebettete Datenbank gefunden");
      for (const dbId of dbIds) {
        parts.push(await databaseDiag(dbId, request));
        try {
          items.push(...(await fetchDatabaseTasks(dbId, wanted, request)));
        } catch (error) {
          parts.push(`Aufgaben-Fehler: ${planErrorLine(error)}`);
        }
      }
      diag = parts.join(" · ");
    }
    diag = diag.slice(0, 400);
    const cache: PlanCache = { source, mode, fetchedAt: now, day: today, items, diag };
    writePlanCache(cache);
    return { ok: true, cache };
  } catch (error) {
    return { ok: false, cache: existing, error: planErrorLine(error) };
  }
}

/** Today's open to-dos and tasks from the cached plan (open first, done out). */
export function openPlanItems(items: PlanItem[]): PlanItem[] {
  return (items ?? []).filter((item) => (item.kind === "todo" || item.kind === "task") && !item.checked);
}

/**
 * Open tasks as the guard needs them for "Zeit zurückholen" (max 20).
 * Habit tracker rows come as mode "habit" with the record database and its
 * columns, so the background guard can add the record page itself.
 */
export interface GuardPlanTask {
  id: string;
  text: string;
  mode: "block" | "page" | "habit";
  doneProp: string;
  doneType: "checkbox" | "status";
  recordDb?: string;
  relationProp?: string;
  dateProp?: string;
  /** Own minutes for this task; missing means the global planBonus applies. */
  bonus?: number;
}

/** Own minutes for one task: its value when set, else the global one. */
export function taskBonusMinutes(
  id: string,
  perTask: Record<string, number> | undefined,
  fallback: number,
): number {
  const own = perTask && typeof perTask === "object" ? perTask[id] : undefined;
  const value = typeof own === "number" && Number.isFinite(own) ? own : fallback;
  return Math.max(0, Math.min(30, Math.round(value)));
}

function ownTaskMinutes(id: string, perTask: Record<string, number> | undefined): number | undefined {
  const own = perTask && typeof perTask === "object" ? perTask[id] : undefined;
  if (typeof own !== "number" || !Number.isFinite(own)) return undefined;
  return Math.max(0, Math.min(30, Math.round(own)));
}

export function planTasksForGuard(
  cache: PlanCache | null = readPlanCache(),
  perTask: Record<string, number> = {},
): GuardPlanTask[] {
  if (!cache) return [];
  const tasks: GuardPlanTask[] = [];
  for (const item of openPlanItems(cache.items)) {
    if (tasks.length >= 20) break;
    const bonus = ownTaskMinutes(item.id, perTask);
    if (item.habit) {
      // Without the record columns the guard cannot add the record page.
      if (!item.habit.relationProp || !item.habit.dateProp) continue;
      tasks.push({
        id: item.id,
        text: item.text.slice(0, 120),
        mode: "habit",
        doneProp: item.doneProp ?? "",
        doneType: item.doneType ?? "checkbox",
        recordDb: item.habit.recordDb,
        relationProp: item.habit.relationProp,
        dateProp: item.habit.dateProp,
        ...(bonus !== undefined ? { bonus } : {}),
      });
      continue;
    }
    tasks.push({
      id: item.id,
      text: item.text.slice(0, 120),
      mode: item.kind === "task" ? "page" : "block",
      doneProp: item.doneProp ?? "",
      doneType: item.doneType ?? "checkbox",
      ...(bonus !== undefined ? { bonus } : {}),
    });
  }
  return tasks;
}
