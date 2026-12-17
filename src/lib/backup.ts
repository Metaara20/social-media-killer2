import { parseState } from "./store";
import type { AppState } from "./types";

/**
 * Full backup of the app's own data as one JSON file. It holds settings,
 * days, training, learning and streaks — never a token: Google's token lives
 * only in the encrypted store on the phone.
 */
export const BACKUP_APP = "social-media-killer";
export const BACKUP_VERSION = 1;

export interface BackupFile {
  app: string;
  version: number;
  exportedAt: string;
  state: AppState;
}

export function makeBackup(state: AppState, now: Date = new Date()): string {
  const file: BackupFile = { app: BACKUP_APP, version: BACKUP_VERSION, exportedAt: now.toISOString(), state };
  return JSON.stringify(file, null, 2);
}

export type BackupResult = { ok: true; state: AppState } | { ok: false; error: string };

/** True when any object key in the file looks like a token field. */
function hasTokenField(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasTokenField);
  if (!value || typeof value !== "object") return false;
  for (const [key, inner] of Object.entries(value as Record<string, unknown>)) {
    if (/token/i.test(key)) return true;
    if (hasTokenField(inner)) return true;
  }
  return false;
}

/** Reads a backup file; anything that is not a valid backup is rejected with one calm line. */
export function readBackup(text: string): BackupResult {
  let raw: unknown;
  try {
    raw = JSON.parse(text);
  } catch {
    return { ok: false, error: "Die Datei ist keine lesbare Sicherung." };
  }
  if (!raw || typeof raw !== "object") return { ok: false, error: "Die Datei ist keine Sicherung." };
  const file = raw as Partial<BackupFile>;
  if (file.app !== BACKUP_APP) return { ok: false, error: "Die Datei ist keine Sicherung dieser App." };
  if (file.version !== BACKUP_VERSION) return { ok: false, error: "Diese Sicherung hat eine andere Version." };
  if (hasTokenField(raw)) {
    return { ok: false, error: "Diese Sicherung enthält ein Zugangs-Token und wird nicht geladen." };
  }
  if (!file.state || typeof file.state !== "object" || (file.state as { v?: unknown }).v !== 2) {
    return { ok: false, error: "Der Inhalt der Sicherung fehlt oder ist unvollständig." };
  }
  return { ok: true, state: parseState(JSON.stringify(file.state)) };
}
