/**
 * Notion sync: one page per day in a fixed database.
 *
 * The token is typed into the app and stays in this device's local storage.
 * It is never logged, never part of the app state and never written into a
 * backup. Requests go through CapacitorHttp on the phone (no CORS) and through
 * fetch in the browser preview.
 *
 * `buildDayRow`, `schemaPlan` and `lastNoteOf` are pure and tested.
 */
import { Capacitor, CapacitorHttp } from "@capacitor/core";
import type { AppState } from "./types";
import { dayKey } from "./store";
import { guardReasons, guardStats, isNativeApp, type GuardReason } from "./guard";
import { manualMinutes } from "./manual";

export const NOTION_DB_ID = "42f4102de7f4816b8423d155a67bdac9";
export const NOTION_API = "https://api.notion.com/v1";
export const NOTION_VERSION = "2022-06-28";

const TOKEN_KEY = "smk.notion.token";
const AUTO_KEY = "smk.notion.auto";

/* ------------------------------------------------------------- token */

/** Trims a pasted token and drops a "Bearer " prefix or surrounding quotes. */
export function cleanNotionToken(raw: string): string {
  return `${raw ?? ""}`
    .trim()
    .replace(/^bearer\s+/i, "")
    .replace(/^["']|["']$/g, "")
    .trim();
}

export function notionToken(): string {
  try {
    return cleanNotionToken(localStorage.getItem(TOKEN_KEY) ?? "");
  } catch {
    return "";
  }
}

/** Saves the token on this device (empty removes it). Returns the clean token. */
export function saveNotionToken(raw: string): string {
  const token = cleanNotionToken(raw);
  try {
    if (token) localStorage.setItem(TOKEN_KEY, token);
    else localStorage.removeItem(TOKEN_KEY);
  } catch {
    // private mode: the token lives for this view only
  }
  return token;
}

export function clearNotionToken(): void {
  try {
    localStorage.removeItem(TOKEN_KEY);
    localStorage.removeItem(AUTO_KEY);
  } catch {
    // nothing stored
  }
}

export function notionConfigured(): boolean {
  return notionToken().length > 0;
}

/** The automatic sync runs once per day; the manual button can always run. */
export function notionAutoDue(day: string): boolean {
  try {
    return localStorage.getItem(AUTO_KEY) !== day;
  } catch {
    return false;
  }
}

export function markNotionAuto(day: string): void {
  try {
    localStorage.setItem(AUTO_KEY, day);
  } catch {
    // private mode: auto sync simply runs again next start
  }
}

/* ------------------------------------------------------------ schema */

interface ColumnDef {
  name: string;
  create: Record<string, unknown>;
  accepts: string[];
}

/** The columns the sync writes. Missing ones are created with a PATCH. */
export const NOTION_COLUMNS: ColumnDef[] = [
  { name: "Datum", create: { date: {} }, accepts: ["date"] },
  { name: "Genutzt", create: { number: { format: "number" } }, accepts: ["number"] },
  { name: "Verdient", create: { number: { format: "number" } }, accepts: ["number"] },
  { name: "Geborgt", create: { number: { format: "number" } }, accepts: ["number"] },
  { name: "Manuell", create: { number: { format: "number" } }, accepts: ["number"] },
  { name: "Vietnamesisch richtig", create: { number: { format: "number" } }, accepts: ["number"] },
  { name: "Notiz", create: { rich_text: {} }, accepts: ["rich_text"] },
];

export interface SchemaPlan {
  /** Name of the database's title property. */
  titleProp: string;
  /** Columns that do not exist yet and are created with one PATCH. */
  create: Record<string, unknown>;
  /** Written columns whose type fits. Existing columns of another type are left alone. */
  usable: Set<string>;
}

export function schemaPlan(properties: Record<string, { type?: string } | undefined> = {}): SchemaPlan {
  let titleProp = "";
  for (const [name, property] of Object.entries(properties ?? {})) {
    if (property?.type === "title") {
      titleProp = name;
      break;
    }
  }
  const create: Record<string, unknown> = {};
  const usable = new Set<string>();
  for (const column of NOTION_COLUMNS) {
    const existing = properties?.[column.name];
    if (!existing) {
      create[column.name] = column.create;
      usable.add(column.name);
    } else if (column.accepts.includes(`${existing.type ?? ""}`)) {
      usable.add(column.name);
    }
  }
  return { titleProp: titleProp || "Name", create, usable };
}

/* --------------------------------------------------------------- row */

export interface NotionDay {
  /** YYYY-MM-DD. */
  day: string;
  used: number;
  /** Total earned minutes: training, manual, learning, maths, mail. */
  earned: number;
  borrowed: number;
  /** Manual training minutes of the day. */
  manual: number;
  /** Right answers in the Vietnamese course that day. */
  learnCorrect: number;
  /** Last "why" answer of the day. */
  note: string;
}

const whole = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);

/** The Notion property object for one day. `usable` filters columns that fit. */
export function buildDayRow(day: NotionDay, titleProp = "Name", usable?: Set<string>): Record<string, unknown> {
  const keep = (name: string) => !usable || usable.has(name);
  const properties: Record<string, unknown> = {};
  properties[titleProp || "Name"] = { title: [{ text: { content: day.day } }] };
  if (keep("Datum")) properties["Datum"] = { date: { start: day.day } };
  if (keep("Genutzt")) properties["Genutzt"] = { number: whole(day.used) };
  if (keep("Verdient")) properties["Verdient"] = { number: whole(day.earned) };
  if (keep("Geborgt")) properties["Geborgt"] = { number: whole(day.borrowed) };
  if (keep("Manuell")) properties["Manuell"] = { number: whole(day.manual) };
  if (keep("Vietnamesisch richtig")) properties["Vietnamesisch richtig"] = { number: whole(day.learnCorrect) };
  if (keep("Notiz")) {
    const note = `${day.note ?? ""}`.trim().slice(0, 140);
    properties["Notiz"] = { rich_text: note ? [{ text: { content: note } }] : [] };
  }
  return properties;
}

/** The last "why" answer of one day, ready for the Notiz column. */
export function lastNoteOf(entries: GuardReason[], day: string): string {
  let best: GuardReason | null = null;
  for (const entry of entries) {
    if (!entry || !Number.isFinite(entry.at)) continue;
    if (dayKey(new Date(entry.at)) !== day) continue;
    if (!best || entry.at >= best.at) best = entry;
  }
  if (!best) return "";
  const chip = `${best.chip ?? ""}`.trim();
  const text = `${best.text ?? ""}`.trim();
  if (chip && text) return `${chip}: ${text}`.slice(0, 140);
  return (text || chip).slice(0, 140);
}

/* ----------------------------------------------------------- requests */

export interface NotionReply {
  status: number;
  data: Record<string, unknown> | null;
}

export type NotionRequest = (method: string, path: string, body?: unknown) => Promise<NotionReply>;

/** The default transport: CapacitorHttp on the phone, fetch in the browser. */
export function notionRequest(token: string): NotionRequest {
  const clean = cleanNotionToken(token);
  return async (method, path, body) => {
    const url = `${NOTION_API}${path}`;
    const headers: Record<string, string> = {
      Authorization: `Bearer ${clean}`,
      "Notion-Version": NOTION_VERSION,
      "Content-Type": "application/json",
    };
    if (Capacitor.isNativePlatform()) {
      const response = await CapacitorHttp.request({
        url,
        method,
        headers,
        data: body,
        connectTimeout: 15000,
        readTimeout: 20000,
      });
      let data: Record<string, unknown> | null = null;
      if (typeof response.data === "string") {
        try {
          data = response.data ? (JSON.parse(response.data) as Record<string, unknown>) : null;
        } catch {
          data = null;
        }
      } else if (response.data && typeof response.data === "object") {
        data = response.data as Record<string, unknown>;
      }
      return { status: response.status, data };
    }
    const response = await fetch(url, {
      method,
      headers,
      body: body === undefined ? undefined : JSON.stringify(body),
    });
    let data: Record<string, unknown> | null = null;
    try {
      data = (await response.json()) as Record<string, unknown>;
    } catch {
      data = null;
    }
    return { status: response.status, data };
  };
}

/** A calm one-line reason for a failed Notion call. */
export function notionError(status: number, data: Record<string, unknown> | null): string {
  if (status === 401) return "Der Notion-Token ist ungültig. Bitte neu einfügen.";
  if (status === 403) return "Die Integration hat keinen Zugriff auf diese Datenbank. Teile sie in Notion mit der Integration.";
  if (status === 404) return "Datenbank nicht gefunden. Prüfe die ID und teile die Datenbank mit der Integration.";
  if (status === 429) return "Notion ist gerade ausgelastet. Bitte gleich noch einmal.";
  if (status >= 500) return "Notion antwortet gerade nicht. Bitte später noch einmal.";
  const code = `${(data as { code?: string } | null)?.code ?? ""}`;
  if (code === "object_not_found") return "Datenbank nicht gefunden. Teile die Datenbank mit der Integration.";
  return `Notion meldet einen Fehler (${status}).`;
}

function databaseTitle(data: Record<string, unknown> | null): string {
  const title = data?.title;
  if (Array.isArray(title)) {
    return title
      .map((part) => `${(part as { plain_text?: string })?.plain_text ?? ""}`)
      .join("")
      .trim();
  }
  return "";
}

export interface NotionTest {
  ok: boolean;
  title?: string;
  error?: string;
}

/** Checks the token and the access to the database. Writes nothing. */
export async function testNotionConnection(token: string, request?: NotionRequest): Promise<NotionTest> {
  const clean = cleanNotionToken(token);
  if (!clean) return { ok: false, error: "Kein Notion-Token eingetragen." };
  try {
    const res = await (request ?? notionRequest(clean))("GET", `/databases/${NOTION_DB_ID}`);
    if (res.status < 200 || res.status >= 300) return { ok: false, error: notionError(res.status, res.data) };
    return { ok: true, title: databaseTitle(res.data) };
  } catch {
    return { ok: false, error: "Keine Verbindung zu Notion. Prüfe das Internet." };
  }
}

/* --------------------------------------------------------------- sync */

export interface NotionSyncResult {
  ok: boolean;
  created: number;
  updated: number;
  days: number;
  message?: string;
  error?: string;
}

/** All day rows that exist in the app, one per day. */
export async function collectNotionDays(
  state: AppState,
  scope: "today" | "all" = "all",
  now: Date = new Date(),
): Promise<NotionDay[]> {
  const today = dayKey(now);
  const notes: GuardReason[] = isNativeApp() ? await guardReasons() : [];
  const learnCorrect = (day: string) => Math.max(0, Math.round(state.learn.days[day]?.correct ?? 0));
  const manualOf = (day: string) =>
    manualMinutes(state.days[day]?.manual ?? [], state.settings.manualMaxMinutes);
  const byDay = new Map<string, NotionDay>();

  if (isNativeApp()) {
    const stats = await guardStats();
    for (const row of stats) {
      if (!row.recorded) continue;
      if (scope === "today" && row.day !== today) continue;
      byDay.set(row.day, {
        day: row.day,
        used: row.used,
        earned: row.earned + row.earnedAlt,
        borrowed: row.borrowed,
        manual: manualOf(row.day),
        learnCorrect: learnCorrect(row.day),
        note: lastNoteOf(notes, row.day),
      });
    }
  }

  if (!isNativeApp()) {
    // Browser preview: the local day records are the only source.
    for (const [day, record] of Object.entries(state.days)) {
      if (scope === "today" && day !== today) continue;
      byDay.set(day, {
        day,
        used: record.used,
        earned: record.earned,
        borrowed: record.borrowed,
        manual: manualOf(day),
        learnCorrect: learnCorrect(day),
        note: lastNoteOf(notes, day),
      });
    }
  } else if (!byDay.has(today)) {
    // No guard row for today yet: write what the app itself knows.
    const record = state.days[today];
    byDay.set(today, {
      day: today,
      used: record?.used ?? 0,
      earned: record?.earned ?? 0,
      borrowed: record?.borrowed ?? 0,
      manual: manualOf(today),
      learnCorrect: learnCorrect(today),
      note: lastNoteOf(notes, today),
    });
  }

  return [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
}

/**
 * Writes one page per day: updates the page with the same title, or creates
 * it. Missing columns are added to the database once.
 */
export async function syncNotion(
  state: AppState,
  options: { token?: string; request?: NotionRequest; scope?: "today" | "all"; now?: Date } = {},
): Promise<NotionSyncResult> {
  const token = cleanNotionToken(options.token ?? notionToken());
  if (!token) return { ok: false, created: 0, updated: 0, days: 0, error: "Kein Notion-Token eingetragen." };
  const request = options.request ?? notionRequest(token);
  let created = 0;
  let updated = 0;
  try {
    const db = await request("GET", `/databases/${NOTION_DB_ID}`);
    if (db.status < 200 || db.status >= 300) {
      return { ok: false, created, updated, days: created + updated, error: notionError(db.status, db.data) };
    }
    const properties = (db.data?.properties ?? {}) as Record<string, { type?: string } | undefined>;
    const plan = schemaPlan(properties);
    if (Object.keys(plan.create).length > 0) {
      const patch = await request("PATCH", `/databases/${NOTION_DB_ID}`, { properties: plan.create });
      if (patch.status < 200 || patch.status >= 300) {
        return { ok: false, created, updated, days: created + updated, error: notionError(patch.status, patch.data) };
      }
    }

    const days = await collectNotionDays(state, options.scope ?? "all", options.now ?? new Date());
    for (const day of days) {
      const row = buildDayRow(day, plan.titleProp, plan.usable);
      const query = await request("POST", `/databases/${NOTION_DB_ID}/query`, {
        filter: { property: plan.titleProp, title: { equals: day.day } },
        page_size: 1,
      });
      if (query.status < 200 || query.status >= 300) {
        return { ok: false, created, updated, days: created + updated, error: notionError(query.status, query.data) };
      }
      const results = Array.isArray(query.data?.results) ? (query.data?.results as { id?: string }[]) : [];
      const pageId = typeof results[0]?.id === "string" ? results[0].id : "";
      if (pageId) {
        const res = await request("PATCH", `/pages/${pageId}`, { properties: row });
        if (res.status < 200 || res.status >= 300) {
          return { ok: false, created, updated, days: created + updated, error: notionError(res.status, res.data) };
        }
        updated += 1;
      } else {
        const res = await request("POST", "/pages", {
          parent: { database_id: NOTION_DB_ID },
          properties: row,
        });
        if (res.status < 200 || res.status >= 300) {
          return { ok: false, created, updated, days: created + updated, error: notionError(res.status, res.data) };
        }
        created += 1;
      }
    }
    const total = created + updated;
    return {
      ok: true,
      created,
      updated,
      days: total,
      message: `${total} ${total === 1 ? "Tag" : "Tage"} nach Notion geschrieben (${created} neu, ${updated} aktualisiert).`,
    };
  } catch {
    return {
      ok: false,
      created,
      updated,
      days: created + updated,
      error: "Keine Verbindung zu Notion. Prüfe das Internet.",
    };
  }
}
