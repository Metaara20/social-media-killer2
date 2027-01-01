/**
 * Short sound clips on the device: stored in IndexedDB, trimmed and played
 * locally. Nothing leaves the phone. No clip is sent anywhere.
 */

export interface StoredSound {
  id: string;
  name: string;
  blob: Blob;
  /** Full length of the file in seconds. */
  duration: number;
  /** Trim start in seconds. */
  start: number;
  /** Trim end in seconds. */
  end: number;
  /** Repeat from start when the end is reached. */
  loop: boolean;
  addedAt: number;
}

/** A playlist: sounds in a chosen order, played one after the other. */
export interface StoredCollection {
  id: string;
  name: string;
  soundIds: string[];
  addedAt: number;
}

/** The shortest piece a trim may leave, in seconds. */
export const MIN_CLIP_SECONDS = 0.3;
/** A small rest after the last sound stays, in seconds. */
export const SILENCE_TAIL_SECONDS = 0.05;
/** Samples quieter than this (of 1.0) count as silence. */
export const SILENCE_LEVEL = 0.015;

const DB_NAME = "smk-sounds";
const STORE = "sounds";
const COLLECTIONS = "collections";
const DB_VERSION = 2;

function openDb(): Promise<IDBDatabase> {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open(DB_NAME, DB_VERSION);
    request.onupgradeneeded = () => {
      const db = request.result;
      if (!db.objectStoreNames.contains(STORE)) db.createObjectStore(STORE, { keyPath: "id" });
      if (!db.objectStoreNames.contains(COLLECTIONS)) {
        db.createObjectStore(COLLECTIONS, { keyPath: "id" });
      }
    };
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => reject(request.error ?? new Error("Speicher nicht verfügbar."));
  });
}

function run<T>(
  name: string,
  mode: IDBTransactionMode,
  act: (store: IDBObjectStore) => IDBRequest<T>,
): Promise<T> {
  return openDb().then(
    (db) =>
      new Promise<T>((resolve, reject) => {
        const transaction = db.transaction(name, mode);
        const request = act(transaction.objectStore(STORE));
        request.onsuccess = () => resolve(request.result);
        request.onerror = () => reject(request.error ?? new Error("Speicher nicht verfügbar."));
      }),
  );
}

export async function listSounds(): Promise<StoredSound[]> {
  const all = await run<StoredSound[]>(STORE, "readonly", (store) => store.getAll());
  return all.sort((a, b) => b.addedAt - a.addedAt);
}

export async function putSound(sound: StoredSound): Promise<void> {
  await run(STORE, "readwrite", (store) => store.put(sound));
}

export async function removeSound(id: string): Promise<void> {
  await run(STORE, "readwrite", (store) => store.delete(id));
}

export async function listCollections(): Promise<StoredCollection[]> {
  const all = await run<StoredCollection[]>(COLLECTIONS, "readonly", (store) => store.getAll());
  return all.sort((a, b) => a.addedAt - b.addedAt);
}

export async function putCollection(collection: StoredCollection): Promise<void> {
  await run(COLLECTIONS, "readwrite", (store) => store.put(collection));
}

export async function removeCollection(id: string): Promise<void> {
  await run(COLLECTIONS, "readwrite", (store) => store.delete(id));
}

/** The ids that still exist as a sound, in the same order. */
export function cleanIds(ids: string[], existing: Set<string>): string[] {
  return ids.filter((id) => existing.has(id));
}

/** A copy of the list with one item moved by delta places; stays inside. */
export function moveItem<T>(items: T[], from: number, delta: number): T[] {
  const to = from + delta;
  if (from < 0 || from >= items.length || to < 0 || to >= items.length) return [...items];
  const next = [...items];
  const [item] = next.splice(from, 1);
  next.splice(to, 0, item);
  return next;
}

/** The name of a collection, tidy and short enough for one row. */
export function collectionName(raw: string): string {
  const name = raw.trim().replace(/\s+/g, " ");
  if (name.length === 0) return "";
  return name.length > 40 ? `${name.slice(0, 39)}…` : name;
}

/** The line the player and the lock screen show for a collection. */
export function collectionLabel(name: string): string {
  return `Sammlung: ${name}`;
}

export function round10(value: number): number {
  return Math.round(value * 10) / 10;
}

/**
 * The last moment that still has sound, in seconds. Every channel is checked;
 * the loudest moment wins. Returns 0 when the whole clip is quiet.
 */
export function audibleEnd(channels: Float32Array[], sampleRate: number, level = SILENCE_LEVEL): number {
  if (sampleRate <= 0) return 0;
  let last = -1;
  for (const data of channels) {
    for (let index = data.length - 1; index > last; index--) {
      if (Math.abs(data[index]) > level) {
        last = index;
        break;
      }
    }
  }
  return last < 0 ? 0 : last / sampleRate;
}

/** The end after cutting silence at the tail. A fully quiet clip keeps its length. */
export function autoEnd(duration: number, channels: Float32Array[], sampleRate: number, level = SILENCE_LEVEL): number {
  const last = audibleEnd(channels, sampleRate, level);
  if (last <= 0) return round10(duration);
  return round10(Math.min(duration, last + SILENCE_TAIL_SECONDS));
}

/** Keeps start and end inside the clip and at least MIN_CLIP_SECONDS apart. */
export function clampTrim(start: number, end: number, duration: number): { start: number; end: number } {
  const maxStart = Math.max(0, duration - MIN_CLIP_SECONDS);
  const safeStart = Math.min(Math.max(0, round10(start)), round10(maxStart));
  const safeEnd = Math.min(Math.max(round10(safeStart + MIN_CLIP_SECONDS), round10(end)), round10(duration));
  return { start: safeStart, end: Math.max(safeEnd, round10(Math.min(duration, safeStart + MIN_CLIP_SECONDS))) };
}

/** "0:03,4" — minutes and seconds with one decimal. */
export function formatClock(seconds: number): string {
  const safe = Math.max(0, seconds);
  const tenths = Math.round(safe * 10);
  const minutes = Math.floor(tenths / 600);
  const rest = tenths - minutes * 600;
  const whole = Math.floor(rest / 10);
  const tenth = rest % 10;
  return `${minutes}:${String(whole).padStart(2, "0")},${tenth}`;
}

/**
 * Reads a file to get its length and its audible end (silence at the tail is
 * cut). Throws when the file is no audio the device can read.
 */
export async function analyzeClip(file: Blob): Promise<{ duration: number; end: number }> {
  const Ctor: typeof AudioContext | undefined =
    window.AudioContext ??
    (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
  if (!Ctor) throw new Error("Ton geht auf diesem Gerät nicht.");
  const context = new Ctor();
  try {
    const buffer = await context.decodeAudioData(await file.arrayBuffer());
    const channels: Float32Array[] = [];
    for (let index = 0; index < buffer.numberOfChannels; index++) channels.push(buffer.getChannelData(index));
    const duration = round10(buffer.duration);
    return { duration, end: autoEnd(duration, channels, buffer.sampleRate) };
  } finally {
    void context.close().catch(() => undefined);
  }
}

/** The file name without its extension, short enough for one row. */
export function soundName(fileName: string): string {
  const base = fileName.replace(/\.[^.]+$/, "").trim();
  const name = base.length > 0 ? base : "Sound";
  return name.length > 48 ? `${name.slice(0, 47)}…` : name;
}

/**
 * The name for a clip that another app shared: the caption with links cut
 * out, else the file or sound name. A bare link is no name.
 */
export function sharedName(text: string, fileName: string): string {
  const line =
    text
      .split(/\r?\n/)
      .map((part) => part.replace(/https?:\/\/\S+/gi, " ").replace(/\s+/g, " ").trim())
      .find((part) => part.length > 0) ?? "";
  return soundName(line || fileName || "Geteilt");
}

/** File types the sound area knows, with the extension the file gets on the phone. */
const TYPE_EXT: Record<string, string> = {
  "audio/mpeg": "mp3",
  "audio/mp3": "mp3",
  "audio/mp4": "m4a",
  "audio/x-m4a": "m4a",
  "audio/aac": "aac",
  "audio/wav": "wav",
  "audio/x-wav": "wav",
  "audio/wave": "wav",
  "audio/ogg": "ogg",
  "audio/webm": "webm",
  "audio/flac": "flac",
  "audio/3gpp": "3gp",
  "video/mp4": "mp4",
  "video/webm": "webm",
  "video/quicktime": "mov",
  "video/3gpp": "3gp",
};

/** The type of a sound; takes the file name when the file carries no type. */
export function soundType(type: string, fileName: string): string {
  const clean = (type || "").split(";")[0].trim().toLowerCase();
  if (clean && clean !== "application/octet-stream") return clean;
  const ext = fileName.toLowerCase().match(/\.([a-z0-9]{1,5})$/)?.[1] ?? "";
  for (const [mime, known] of Object.entries(TYPE_EXT)) {
    if (known === ext) return mime;
  }
  return clean;
}

/** The file name a sound gets when it is saved as a file on the phone. */
export function soundFileName(name: string, type: string): string {
  const clean = name.trim().replace(/[\\/:*?"<>|]+/g, " ").replace(/\s+/g, " ").trim();
  const base = (clean.replace(/\.[a-z0-9]{2,5}$/i, "").trim() || "Sound").slice(0, 60).trim();
  const mime = (type || "").split(";")[0].trim().toLowerCase();
  const ext = TYPE_EXT[mime] ?? "mp3";
  return `${base || "Sound"}.${ext}`;
}

/** The first TikTok link inside shared text, or "" when there is none. */
export function tiktokLink(text: string): string {
  const links = text.match(/https?:\/\/[^\s<>"']+/gi) ?? [];
  for (const raw of links) {
    const link = raw.replace(/[),.;!?]+$/, "");
    try {
      const host = new URL(link).hostname.toLowerCase();
      if (host === "tiktok.com" || host.endsWith(".tiktok.com")) return link;
    } catch {
      // not a readable link
    }
  }
  return "";
}

/**
 * The length of a sound or video file the player can open, without decoding
 * it. Used for videos whose audio the decoder does not take.
 */
export function probeDuration(blob: Blob): Promise<number> {
  return new Promise<number>((resolve, reject) => {
    if (typeof Audio === "undefined" || typeof URL === "undefined") {
      reject(new Error("kein Player"));
      return;
    }
    const url = URL.createObjectURL(blob);
    const audio = new Audio();
    const clean = () => {
      audio.removeAttribute("src");
      URL.revokeObjectURL(url);
    };
    audio.preload = "metadata";
    audio.addEventListener("loadedmetadata", () => {
      const duration = round10(audio.duration);
      clean();
      if (duration > 0) resolve(duration);
      else reject(new Error("keine Länge"));
    });
    audio.addEventListener("error", () => {
      clean();
      reject(new Error("nicht lesbar"));
    });
    audio.src = url;
  });
}

export function newSoundId(): string {
  const cryptoApi = globalThis.crypto as Crypto | undefined;
  if (cryptoApi && typeof cryptoApi.randomUUID === "function") return cryptoApi.randomUUID();
  return `${Date.now()}-${Math.random().toString(36).slice(2, 10)}`;
}

/* ------------------------------------------------- playback options */

export type RepeatMode = "off" | "one" | "all";

/** Repeat, shuffle and sleep timer, remembered between starts. */
export interface SoundPlayerOptions {
  repeat: RepeatMode;
  shuffle: boolean;
  /** Chosen sleep timer in minutes: 0 (off), 15, 30 or 60. */
  sleepMinutes: number;
}

export const SOUND_OPTIONS_KEY = "smk.sounds.options.v1";
export const SLEEP_CHOICES = [15, 30, 60] as const;

export function defaultSoundOptions(): SoundPlayerOptions {
  return { repeat: "off", shuffle: false, sleepMinutes: 0 };
}

export function normalizeRepeat(value: unknown): RepeatMode {
  return value === "one" || value === "all" ? value : "off";
}

export function normalizeSleepMinutes(value: unknown): number {
  const minutes = Math.round(Number(value ?? 0));
  return (SLEEP_CHOICES as readonly number[]).includes(minutes) ? minutes : 0;
}

export function normalizeSoundOptions(raw: unknown): SoundPlayerOptions {
  const source = raw && typeof raw === "object" ? (raw as Partial<SoundPlayerOptions>) : {};
  return {
    repeat: normalizeRepeat(source.repeat),
    shuffle: source.shuffle === true,
    sleepMinutes: normalizeSleepMinutes(source.sleepMinutes),
  };
}

type StorageLike = Pick<Storage, "getItem" | "setItem">;

function optionStorage(): StorageLike | null {
  try {
    return typeof localStorage === "undefined" ? null : localStorage;
  } catch {
    return null;
  }
}

export function loadSoundOptions(storage: StorageLike | null = optionStorage()): SoundPlayerOptions {
  try {
    const raw = storage?.getItem(SOUND_OPTIONS_KEY);
    return normalizeSoundOptions(raw ? JSON.parse(raw) : null);
  } catch {
    return defaultSoundOptions();
  }
}

export function saveSoundOptions(
  options: SoundPlayerOptions,
  storage: StorageLike | null = optionStorage(),
): SoundPlayerOptions {
  const clean = normalizeSoundOptions(options);
  try {
    storage?.setItem(SOUND_OPTIONS_KEY, JSON.stringify(clean));
  } catch {
    // private mode: options still hold for this run
  }
  return clean;
}

/** Fisher-Yates shuffle on a copy, with an injectable random for tests. */
export function shuffleList<T>(items: T[], rng: () => number = Math.random): T[] {
  const copy = [...items];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const pick = Math.min(index, Math.max(0, Math.floor(rng() * (index + 1))));
    const value = copy[index];
    copy[index] = copy[pick];
    copy[pick] = value;
  }
  return copy;
}

/** The play order for a queue: shuffled with the chosen start first, or unchanged. */
export function playOrder(
  ids: string[],
  options: { shuffle: boolean; firstId?: string; rng?: () => number },
): string[] {
  const clean = (ids ?? []).filter(
    (id, index) => typeof id === "string" && id.length > 0 && ids.indexOf(id) === index,
  );
  const first = options.firstId && clean.includes(options.firstId) ? options.firstId : "";
  if (!options.shuffle) return clean;
  const rest = shuffleList(
    clean.filter((id) => id !== first),
    options.rng ?? Math.random,
  );
  return first ? [first, ...rest] : rest;
}

/** Next track after the current one. Returns -1 when the queue ends. */
export function nextTrackIndex(index: number, length: number, repeat: RepeatMode): number {
  if (length <= 0) return -1;
  const current = Math.min(Math.max(0, Math.trunc(index)), length - 1);
  if (repeat === "one") return current;
  if (current + 1 < length) return current + 1;
  return repeat === "all" ? 0 : -1;
}

/** Previous track; repeat all wraps from the first to the last. */
export function previousTrackIndex(index: number, length: number, repeat: RepeatMode): number {
  if (length <= 0) return -1;
  const current = Math.min(Math.max(0, Math.trunc(index)), length - 1);
  if (current > 0) return current - 1;
  return repeat === "all" ? length - 1 : 0;
}

/* ------------------------------------------------------- sleep timer */

export function sleepTimerMs(minutes: number): number {
  const value = Math.round(Number(minutes));
  if (!Number.isFinite(value) || value <= 0) return 0;
  return Math.min(24 * 60, value) * 60_000;
}

export function sleepRemainingMs(endsAt: number, now: number = Date.now()): number {
  if (!Number.isFinite(endsAt) || endsAt <= 0) return 0;
  return Math.max(0, Math.round(endsAt - now));
}

export function sleepMinutesLeft(endsAt: number, now: number = Date.now()): number {
  const left = sleepRemainingMs(endsAt, now);
  return left > 0 ? Math.ceil(left / 60_000) : 0;
}

/* ------------------------------------------------------------ share */

/** What the Android share sheet gets: one file via ACTION_SEND. */
export interface ShareIntentSpec {
  action: "android.intent.action.SEND";
  type: string;
  streamExtra: "android.intent.extra.STREAM";
  chooser: true;
  flags: string[];
}

export function shareIntentSpec(name: string, type: string): ShareIntentSpec {
  const mime = soundType(type, name) || "audio/mpeg";
  return {
    action: "android.intent.action.SEND",
    type: mime,
    streamExtra: "android.intent.extra.STREAM",
    chooser: true,
    flags: ["FLAG_GRANT_READ_URI_PERMISSION"],
  };
}

export interface SharePayload {
  name: string;
  type: string;
  data: string;
}

/** The exact payload the native share call sends. */
export function sharePayload(name: string, type: string, data: string): SharePayload {
  const spec = shareIntentSpec(name, type);
  return { name, type: spec.type, data };
}

export function downloadBlob(name: string, blob: Blob): void {
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = name;
  document.body.appendChild(link);
  link.click();
  link.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 10000);
}

export type BrowserShareOutcome = "shared" | "downloaded" | "cancelled" | "failed";

/**
 * Browser fallback: Web Share API with the file when the browser can share
 * files, else a normal download.
 */
export async function shareBlobInBrowser(name: string, type: string, blob: Blob): Promise<BrowserShareOutcome> {
  try {
    const nav = navigator as Navigator & {
      canShare?: (data?: { files?: File[] }) => boolean;
      share?: (data: { files?: File[]; title?: string; text?: string }) => Promise<void>;
    };
    if (typeof nav.share === "function") {
      const file = new File([blob], name, { type: type || "audio/mpeg" });
      const canShareFiles = typeof nav.canShare === "function" ? nav.canShare({ files: [file] }) : false;
      if (canShareFiles) {
        try {
          await nav.share({ files: [file], title: name, text: name });
          return "shared";
        } catch (error) {
          if (error instanceof Error && error.name === "AbortError") return "cancelled";
          return "failed";
        }
      }
    }
  } catch {
    // sharing failed: fall back to a normal download
  }
  downloadBlob(name, blob);
  return "downloaded";
}
