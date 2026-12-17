import type { ManualEntry, ManualPreset, ManualUnit } from "./types";

/** Daily cap for manual training minutes. */
export const MANUAL_MAX_DEFAULT = 30;

/** The five presets an install starts with; all of them can be edited or deleted. */
export const DEFAULT_MANUAL_PRESETS: ManualPreset[] = [
  { id: "pushup", name: "Liegestütze", unit: "reps", rate: 5 },
  { id: "squat", name: "Kniebeugen", unit: "reps", rate: 3 },
  { id: "pullup", name: "Klimmzüge", unit: "reps", rate: 5 },
  { id: "plank", name: "Plank", unit: "minutes", rate: 1 },
  { id: "row", name: "Rudern", unit: "reps", rate: 5 },
];

const whole = (value: unknown, fallback = 0): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : fallback;

const clampRate = (value: unknown): number => {
  const rate = typeof value === "number" && Number.isFinite(value) ? value : 1;
  return Math.min(100, Math.max(0.1, Math.round(rate * 10) / 10));
};

const unitOf = (value: unknown): ManualUnit => (value === "minutes" ? "minutes" : "reps");

/** Reads saved presets; anything broken falls back to the five defaults. */
export function sanitizePresets(raw: unknown, fallback: ManualPreset[] = DEFAULT_MANUAL_PRESETS): ManualPreset[] {
  if (!Array.isArray(raw)) return fallback.map((preset) => ({ ...preset }));
  const presets: ManualPreset[] = [];
  const ids = new Set<string>();
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const value = item as Partial<ManualPreset>;
    const name = typeof value.name === "string" ? value.name.trim().slice(0, 28) : "";
    if (!name) continue;
    let id = typeof value.id === "string" && value.id.trim() ? value.id.trim().slice(0, 32) : `preset-${presets.length}`;
    while (ids.has(id)) id = `${id}-${presets.length}`;
    ids.add(id);
    presets.push({ id, name, unit: unitOf(value.unit), rate: clampRate(value.rate) });
  }
  return presets.length > 0 ? presets : fallback.map((preset) => ({ ...preset }));
}

/** Reads saved manual entries of one day; broken rows are dropped. */
export function sanitizeEntries(raw: unknown): ManualEntry[] {
  if (!Array.isArray(raw)) return [];
  const entries: ManualEntry[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const value = item as Partial<ManualEntry>;
    const id = typeof value.id === "string" ? value.id.trim() : "";
    const name = typeof value.name === "string" ? value.name.trim().slice(0, 28) : "";
    const presetId = typeof value.presetId === "string" ? value.presetId.trim() : "";
    const amount = whole(value.amount);
    const at = whole(value.at);
    if (!id || !name || !presetId || amount <= 0 || at <= 0) continue;
    entries.push({
      id: id.slice(0, 48),
      presetId: presetId.slice(0, 32),
      name,
      unit: unitOf(value.unit),
      amount: Math.min(10000, amount),
      rate: clampRate(value.rate),
      minutes: Math.max(0, whole(value.minutes)),
      at,
    });
  }
  return entries;
}

/** A fresh preset id that is not in use yet. */
export function nextPresetId(existing: ManualPreset[]): string {
  const used = new Set(existing.map((preset) => preset.id));
  for (let index = existing.length + 1; ; index += 1) {
    const id = `eigen-${index}`;
    if (!used.has(id)) return id;
  }
}

/** Whole screen minutes for a number of units; rates may be fractional. */
export function minutesOf(units: number, rate: number): number {
  const safeRate = Math.max(0.1, Number.isFinite(rate) ? rate : 1);
  return Math.floor(Math.max(0, units) / safeRate + 1e-9);
}

/** Credited manual minutes of a day, per exercise, capped at the daily limit. */
export function manualMinutes(entries: ManualEntry[], cap: number = MANUAL_MAX_DEFAULT): number {
  const groups = new Map<string, { units: number; rate: number }>();
  for (const entry of entries) {
    const key = `${entry.presetId}|${entry.rate}`;
    const group = groups.get(key) ?? { units: 0, rate: entry.rate };
    group.units += Math.max(0, entry.amount);
    groups.set(key, group);
  }
  let total = 0;
  for (const group of groups.values()) total += minutesOf(group.units, group.rate);
  return Math.min(Math.max(0, Math.round(cap)), total);
}

/** Minutes a new entry adds: the difference before and after, so fractions add up. */
export function addedMinutes(before: ManualEntry[], after: ManualEntry[], cap: number): number {
  return Math.max(0, manualMinutes(after, cap) - manualMinutes(before, cap));
}
