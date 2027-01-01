import { searchSettings, SETTINGS_GROUPS } from "./settingsCatalog";

export type SearchGroupId = "settings" | "exercises" | "words" | "tasks" | "sounds";

export interface SearchItem {
  /** Prefixed id, e.g. "setting:pause" or "word:vi-001". */
  id: string;
  title: string;
  sub: string;
}

export interface SearchGroup {
  id: SearchGroupId;
  label: string;
  items: SearchItem[];
}

/** Everything the local search can look through. No network, no server. */
export interface SearchSources {
  words: { id: string; vi: string; deutsch: string }[];
  exercises: { id: string; label: string }[];
  tasks: { id: string; text: string }[];
  sounds: { id: string; name: string }[];
}

export const SEARCH_GROUP_LABELS: Record<SearchGroupId, string> = {
  settings: "Einstellungen",
  exercises: "Übungen",
  words: "Vokabeln",
  tasks: "Aufgaben",
  sounds: "Sounds",
};

const has = (haystack: string, needle: string): boolean => haystack.toLowerCase().includes(needle);

/**
 * One query, five groups, instant. Empty query finds nothing. A group with no
 * hit is left out, so the result list stays short.
 */
export function searchAll(query: string, sources: SearchSources): SearchGroup[] {
  const q = query.trim().toLowerCase();
  if (!q) return [];
  const groups: SearchGroup[] = [];

  const settings = searchSettings(q).map((entry) => ({
    id: `setting:${entry.id}`,
    title: entry.title,
    sub: SETTINGS_GROUPS.find((group) => group.id === entry.group)?.title ?? "",
  }));
  if (settings.length > 0) groups.push({ id: "settings", label: SEARCH_GROUP_LABELS.settings, items: settings });

  const exercises = sources.exercises
    .filter((item) => has(item.label, q))
    .map((item) => ({ id: `exercise:${item.id}`, title: item.label, sub: "Training" }));
  if (exercises.length > 0) groups.push({ id: "exercises", label: SEARCH_GROUP_LABELS.exercises, items: exercises });

  const words = sources.words
    .filter((item) => has(item.vi, q) || has(item.deutsch, q))
    .map((item) => ({ id: `word:${item.id}`, title: item.vi, sub: item.deutsch }));
  if (words.length > 0) groups.push({ id: "words", label: SEARCH_GROUP_LABELS.words, items: words });

  const tasks = sources.tasks
    .filter((item) => has(item.text, q))
    .map((item) => ({ id: `task:${item.id}`, title: item.text, sub: "Aufgabe" }));
  if (tasks.length > 0) groups.push({ id: "tasks", label: SEARCH_GROUP_LABELS.tasks, items: tasks });

  const sounds = sources.sounds
    .filter((item) => has(item.name, q))
    .map((item) => ({ id: `sound:${item.id}`, title: item.name, sub: "Sound" }));
  if (sounds.length > 0) groups.push({ id: "sounds", label: SEARCH_GROUP_LABELS.sounds, items: sounds });

  return groups;
}
