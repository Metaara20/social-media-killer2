/**
 * Low-level Notion helpers: the API constants, the token on this device and
 * the HTTP transport (CapacitorHttp on the phone, fetch in the browser).
 *
 * The token is typed into the app and stays in this device's local storage.
 * It is never logged, never part of the app state and never written into a
 * backup.
 */
import { Capacitor, CapacitorHttp } from "@capacitor/core";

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
  if (status === 403) return "Die Integration hat keinen Zugriff auf diese Seite. Teile sie in Notion mit der Integration.";
  if (status === 404) return "Seite oder Datenbank nicht gefunden. Prüfe den Link und teile sie in Notion mit der Integration.";
  if (status === 429) return "Notion ist gerade ausgelastet. Bitte gleich noch einmal.";
  if (status >= 500) return "Notion antwortet gerade nicht. Bitte später noch einmal.";
  const code = `${(data as { code?: string } | null)?.code ?? ""}`;
  if (code === "object_not_found") return "Seite oder Datenbank nicht gefunden. Teile sie in Notion mit der Integration.";
  return `Notion meldet einen Fehler (${status}).`;
}
