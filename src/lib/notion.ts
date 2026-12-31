/**
 * Notion sync: one page per day in a fixed database.
 *
 * The day log maps to the column names of the existing database (Tag, Datum,
 * "Social-Media-Zeit (Min)", "Verdient (Min)", ...). Only the two genuinely
 * new columns "Manuell (Min)" and "Vietnamesisch richtig" are created when
 * they are missing; no near-duplicates like "Genutzt" are added.
 *
 * The token helpers and the HTTP transport live in `notionHttp.ts` and are
 * re-exported here so existing callers keep working.
 */
import type { AppState } from "./types";
import { dayKey } from "./store";
import { guardReasons, guardStats, isNativeApp, type GuardReason } from "./guard";
import { manualMinutes } from "./manual";
import { cleanNotionToken, notionError, notionRequest, notionToken, type NotionRequest } from "./notionHttp";

export {
  NOTION_API,
  NOTION_VERSION,
  cleanNotionToken,
  clearNotionToken,
  markNotionAuto,
  notionAutoDue,
  notionConfigured,
  notionError,
  notionRequest,
  notionToken,
  saveNotionToken,
} from "./notionHttp";
export type { NotionReply, NotionRequest } from "./notionHttp";

export const NOTION_DB_ID = "0ce4102de7f482f18b3b81368cf5c536";

/* ------------------------------------------------------------ schema */

interface ColumnDef {
  name: string;
  /** Only genuinely new columns carry a `create` definition. */
  create?: Record<string, unknown>;
  accepts: string[];
}

/**
 * The columns the sync writes, with the exact names of the database.
 * Missing existing-style columns are left out (never created as duplicates).
 */
export const NOTION_COLUMNS: ColumnDef[] = [
  { name: "Datum", accepts: ["date"] },
  { name: "Social-Media-Zeit (Min)", accepts: ["number"] },
  { name: "Limit (Min)", accepts: ["number"] },
  { name: "Unter Limit", accepts: ["checkbox"] },
  { name: "Verdient (Min)", accepts: ["number"] },
  { name: "Geborgt (Min)", accepts: ["number"] },
  { name: "Schulden (Min)", accepts: ["number"] },
  { name: "Manuell (Min)", create: { number: { format: "number" } }, accepts: ["number"] },
  { name: "Vietnamesisch richtig", create: { number: { format: "number" } }, accepts: ["number"] },
  { name: "Liegestütze", accepts: ["number"] },
  { name: "Kniebeugen", accepts: ["number"] },
  { name: "Klimmzüge", accepts: ["number"] },
  { name: "Geöffnet", accepts: ["number"] },
  { name: "Doch nicht", accepts: ["number"] },
  { name: "Party (Min)", accepts: ["number"] },
  { name: "Späteste Uhrzeit", accepts: ["rich_text"] },
  { name: "Serie (Tage)", accepts: ["number"] },
  { name: "Notiz", accepts: ["rich_text"] },
];

export interface SchemaPlan {
  /** Name of the database's title property (looked up, here "Tag"). */
  titleProp: string;
  /** Columns that do not exist yet and are created with one PATCH. */
  create: Record<string, unknown>;
  /** Written columns that exist with a fitting type (or are created now). */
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
      if (column.create) {
        create[column.name] = column.create;
        usable.add(column.name);
      }
      continue;
    }
    if (column.accepts.includes(`${existing.type ?? ""}`)) usable.add(column.name);
  }
  return { titleProp: titleProp || "Tag", create, usable };
}

/* --------------------------------------------------------------- row */

export interface NotionDay {
  /** YYYY-MM-DD. */
  day: string;
  used: number;
  /** Sum of the group limits that day. */
  limit: number;
  /** Used time stayed inside the allowance of the day. */
  underLimit: boolean;
  /** Total earned minutes: training, manual, learning, maths, mail. */
  earned: number;
  borrowed: number;
  /** Debt that came off that day. */
  debt: number;
  /** Manual training minutes of the day. */
  manual: number;
  /** Right answers in the Vietnamese course that day. */
  learnCorrect: number;
  reps: { pushup: number; squat: number; pullup: number };
  /** Openings of watched apps that day. */
  opens: number;
  /** Openings the person did not go through with ("Doch nicht"). */
  resisted: number;
  party: number;
  /** Latest clock time a watched app was in front, e.g. "22:14". */
  late: string;
  /** Consecutive days under the limit up to and including this day. */
  series?: number;
  /** Last "why" answer of the day. */
  note: string;
}

const whole = (value: number): number => (Number.isFinite(value) ? Math.max(0, Math.round(value)) : 0);
const text = (value: string): string => `${value ?? ""}`.trim().slice(0, 140);

function richText(value: string): unknown {
  const line = text(value);
  return line ? [{ text: { content: line } }] : [];
}

/** The Notion property object for one day. `usable` filters columns that fit. */
export function buildDayRow(day: NotionDay, titleProp = "Tag", usable?: Set<string>): Record<string, unknown> {
  const keep = (name: string) => !usable || usable.has(name);
  const properties: Record<string, unknown> = {};
  properties[titleProp || "Tag"] = { title: [{ text: { content: day.day } }] };
  if (keep("Datum")) properties["Datum"] = { date: { start: day.day } };
  if (keep("Social-Media-Zeit (Min)")) properties["Social-Media-Zeit (Min)"] = { number: whole(day.used) };
  if (keep("Limit (Min)")) properties["Limit (Min)"] = { number: whole(day.limit) };
  if (keep("Unter Limit")) properties["Unter Limit"] = { checkbox: day.underLimit === true };
  if (keep("Verdient (Min)")) properties["Verdient (Min)"] = { number: whole(day.earned) };
  if (keep("Geborgt (Min)")) properties["Geborgt (Min)"] = { number: whole(day.borrowed) };
  if (keep("Schulden (Min)")) properties["Schulden (Min)"] = { number: whole(day.debt) };
  if (keep("Manuell (Min)")) properties["Manuell (Min)"] = { number: whole(day.manual) };
  if (keep("Vietnamesisch richtig")) properties["Vietnamesisch richtig"] = { number: whole(day.learnCorrect) };
  if (keep("Liegestütze")) properties["Liegestütze"] = { number: whole(day.reps?.pushup ?? 0) };
  if (keep("Kniebeugen")) properties["Kniebeugen"] = { number: whole(day.reps?.squat ?? 0) };
  if (keep("Klimmzüge")) properties["Klimmzüge"] = { number: whole(day.reps?.pullup ?? 0) };
  if (keep("Geöffnet")) properties["Geöffnet"] = { number: whole(day.opens) };
  if (keep("Doch nicht")) properties["Doch nicht"] = { number: whole(day.resisted) };
  if (keep("Party (Min)")) properties["Party (Min)"] = { number: whole(day.party) };
  if (keep("Späteste Uhrzeit")) properties["Späteste Uhrzeit"] = { rich_text: richText(day.late) };
  if (keep("Serie (Tage)")) properties["Serie (Tage)"] = { number: whole(day.series ?? 0) };
  if (keep("Notiz")) properties["Notiz"] = { rich_text: richText(day.note) };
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
  const txt = `${best.text ?? ""}`.trim();
  if (chip && txt) return `${chip}: ${txt}`.slice(0, 140);
  return (txt || chip).slice(0, 140);
}

/* ------------------------------------------------------ connection test */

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

export interface NotionDatabase {
  id: string;
  title: string;
}

/** Temporary diagnostic: lists the databases the token can access. Writes nothing. */
export async function listNotionDatabases(
  token: string,
  request?: NotionRequest,
): Promise<{ ok: boolean; databases?: NotionDatabase[]; error?: string }> {
  const clean = cleanNotionToken(token);
  if (!clean) return { ok: false, error: "Kein Notion-Token eingetragen." };
  try {
    const res = await (request ?? notionRequest(clean))("POST", "/search", {
      filter: { property: "object", value: "database" },
      page_size: 100,
    });
    if (res.status < 200 || res.status >= 300) return { ok: false, error: notionError(res.status, res.data) };
    const results = Array.isArray(res.data?.results) ? (res.data.results as Record<string, unknown>[]) : [];
    const databases = results
      .filter((r) => `${r?.object ?? ""}` === "database")
      .map((r) => ({
        id: `${r.id ?? ""}`.replace(/-/g, ""),
        title: databaseTitle(r) || "(ohne Namen)",
      }));
    return { ok: true, databases };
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

const zeroReps = () => ({ pushup: 0, squat: 0, pullup: 0 });

/** All day rows that exist in the app, one per day. */
export async function collectNotionDays(
  state: AppState,
  scope: "today" | "all" = "all",
  now: Date = new Date(),
): Promise<NotionDay[]> {
  const today = dayKey(now);
  const notes: GuardReason[] = isNativeApp() ? await guardReasons() : [];
  const learnCorrect = (day: string) => Math.max(0, Math.round(state.learn.days[day]?.correct ?? 0));
  const manualOf = (day: string) => manualMinutes(state.days[day]?.manual ?? [], state.settings.manualMaxMinutes);
  const repsOf = (day: string) => state.days[day]?.reps ?? zeroReps();
  const byDay = new Map<string, NotionDay>();

  if (isNativeApp()) {
    const stats = await guardStats();
    for (const row of stats) {
      if (!row.recorded) continue;
      if (scope === "today" && row.day !== today) continue;
      let opens = 0;
      let resisted = 0;
      for (const app of row.apps ?? []) {
        opens += app.opens;
        resisted += app.resisted;
      }
      byDay.set(row.day, {
        day: row.day,
        used: row.used,
        limit: row.limit,
        underLimit: row.used <= row.allowed,
        earned: row.earned + row.earnedAlt,
        borrowed: row.borrowed,
        debt: row.debt,
        manual: manualOf(row.day),
        learnCorrect: learnCorrect(row.day),
        reps: repsOf(row.day),
        opens,
        resisted,
        party: row.party,
        late: row.late,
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
        limit: record.budget,
        underLimit: record.used <= record.budget,
        earned: record.earned,
        borrowed: record.borrowed,
        debt: 0,
        manual: manualOf(day),
        learnCorrect: learnCorrect(day),
        reps: record.reps ?? zeroReps(),
        opens: Math.max(0, state.opens[day] ?? 0),
        resisted: 0,
        party: record.party ?? 0,
        late: "",
        note: lastNoteOf(notes, day),
      });
    }
  } else if (!byDay.has(today)) {
    // No guard row for today yet: write what the app itself knows.
    const record = state.days[today];
    byDay.set(today, {
      day: today,
      used: record?.used ?? 0,
      limit: state.settings.budget,
      underLimit: (record?.used ?? 0) <= state.settings.budget,
      earned: record?.earned ?? 0,
      borrowed: record?.borrowed ?? 0,
      debt: 0,
      manual: manualOf(today),
      learnCorrect: learnCorrect(today),
      reps: repsOf(today),
      opens: Math.max(0, state.opens[today] ?? 0),
      resisted: 0,
      party: record?.party ?? 0,
      late: "",
      note: lastNoteOf(notes, today),
    });
  }

  const sorted = [...byDay.values()].sort((a, b) => a.day.localeCompare(b.day));
  // The series up to each day: consecutive days that stayed under the limit.
  let lastDay = "";
  let run = 0;
  for (const row of sorted) {
    const previous = (() => {
      const [y, m, d] = row.day.split("-").map(Number);
      return dayKey(new Date(y, (m || 1) - 1, (d || 1) - 1));
    })();
    if (row.underLimit && lastDay && previous === lastDay) run += 1;
    else run = row.underLimit ? 1 : 0;
    row.series = run;
    lastDay = row.day;
  }
  return sorted;
}

/**
 * Writes one page per day: updates the page with the same title, or creates
 * it. The two new columns are added to the database once when missing.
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
