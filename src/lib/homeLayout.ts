import type { HomeCardId, HomeTileId } from "./types";

/** The cards on Home that can be switched off and reordered. */
export const HOME_CARDS: { id: HomeCardId; label: string; hint: string }[] = [
  { id: "today", label: "Heute", hint: "Der Tagesplan mit Aufgaben und Haken." },
  { id: "streak", label: "Serie", hint: "Die Serie und die sieben Tage der Woche." },
  { id: "tiles", label: "Kacheln", hint: "Die kleine Reihe mit Vietnamesisch, To-Do, Sounds und Borgen." },
  { id: "party", label: "Party", hint: "Die schmale Zeile „Party starten“ ganz unten." },
];

/** The small tiles on Home. Four of them fit in the row. */
export const HOME_TILES: { id: HomeTileId; label: string }[] = [
  { id: "learn", label: "Vietnamesisch" },
  { id: "tasks", label: "To-Do" },
  { id: "sounds", label: "Sounds" },
  { id: "borrow", label: "15 Min borgen" },
  { id: "stats", label: "Statistik" },
  { id: "party", label: "Party" },
];

export const HOME_TILE_SLOTS = 4;

export const DEFAULT_HOME_ORDER: HomeCardId[] = ["today", "streak", "tiles", "party"];
export const DEFAULT_HOME_TILES: HomeTileId[] = ["learn", "tasks", "sounds", "borrow"];

const CARD_IDS: HomeCardId[] = ["today", "streak", "tiles", "party"];
const TILE_IDS: HomeTileId[] = ["learn", "tasks", "sounds", "borrow", "stats", "party"];

const isCard = (value: unknown): value is HomeCardId => CARD_IDS.includes(value as HomeCardId);
const isTile = (value: unknown): value is HomeTileId => TILE_IDS.includes(value as HomeTileId);

/** Saved card order: known ids first, then any missing card in the default place. */
export function sanitizeHomeOrder(raw: unknown): HomeCardId[] {
  const out: HomeCardId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isCard(item) && !out.includes(item)) out.push(item);
    }
  }
  for (const id of DEFAULT_HOME_ORDER) {
    if (!out.includes(id)) out.push(id);
  }
  return out;
}

export function sanitizeHomeHidden(raw: unknown): HomeCardId[] {
  const out: HomeCardId[] = [];
  if (Array.isArray(raw)) {
    for (const item of raw) {
      if (isCard(item) && !out.includes(item)) out.push(item);
    }
  }
  return out;
}

/** The tile choice: known tiles, at most four; an empty old store gets the defaults. */
export function sanitizeHomeTiles(raw: unknown): HomeTileId[] {
  if (!Array.isArray(raw)) return [...DEFAULT_HOME_TILES];
  const out: HomeTileId[] = [];
  for (const item of raw) {
    if (isTile(item) && !out.includes(item) && out.length < HOME_TILE_SLOTS) out.push(item);
  }
  return out;
}

/** Moves one card one step up (-1) or down (+1); stays put at the ends. */
export function moveCard(order: HomeCardId[], id: HomeCardId, dir: -1 | 1): HomeCardId[] {
  const index = order.indexOf(id);
  const target = index + dir;
  if (index < 0 || target < 0 || target >= order.length) return order;
  const next = [...order];
  [next[index], next[target]] = [next[target], next[index]];
  return next;
}

export function toggleCardHidden(hidden: HomeCardId[], id: HomeCardId): HomeCardId[] {
  return hidden.includes(id) ? hidden.filter((item) => item !== id) : [...hidden, id];
}

/**
 * Adds or removes one tile. Four fit in the row, so a fifth is ignored until
 * another one is switched off.
 */
export function toggleTile(tiles: HomeTileId[], id: HomeTileId): HomeTileId[] {
  if (tiles.includes(id)) return tiles.filter((item) => item !== id);
  if (tiles.length >= HOME_TILE_SLOTS) return tiles;
  return [...tiles, id];
}

export function isCardShown(hidden: HomeCardId[], id: HomeCardId): boolean {
  return !hidden.includes(id);
}
