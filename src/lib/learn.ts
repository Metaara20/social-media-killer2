/**
 * Leitner boxes for the Vietnamese course. Pure functions only, so the
 * settings screen, the quiz and the tests agree without a clock or a store.
 *
 * Box 0 = never seen. A correct answer moves one box up, a wrong one goes
 * back to box 1 (again tomorrow). Box 1 is due after 1 day, then 2, 4, 8, 16.
 */

import type { LearnDay, LearnItemProgress } from "./types";

export const LEARN_BOX_MAX = 5;
export const LEARN_MIN_NEW = 3;
export const LEARN_MAX_NEW = 10;
export const LEARN_MAX_REVIEWS = 10;
export const LEARN_MAX_TASKS = 15;
/** A day never feels over after five cards, so a fresh day is topped up to this. */
export const LEARN_MIN_TASKS = 8;
export const LEARN_VOCAB_ITEMS = 3;

/** Days until the next review, by box. Box 0 is not scheduled. */
export const LEARN_INTERVALS: Record<number, number> = { 1: 1, 2: 2, 3: 4, 4: 8, 5: 16 };

const DAY_PATTERN = /^\d{4}-\d{2}-\d{2}$/;

export function isDayKey(value: unknown): value is string {
  return typeof value === "string" && DAY_PATTERN.test(value);
}

/** Calendar arithmetic in UTC, so a timezone or DST change cannot shift a day. */
export function addDays(day: string, days: number): string {
  const [year, month, date] = day.split("-").map(Number);
  const base = new Date(Date.UTC(year ?? 1970, (month ?? 1) - 1, date ?? 1));
  base.setUTCDate(base.getUTCDate() + Math.round(days));
  const y = base.getUTCFullYear();
  const m = `${base.getUTCMonth() + 1}`.padStart(2, "0");
  const d = `${base.getUTCDate()}`.padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function emptyProgress(today: string): LearnItemProgress {
  return { box: 0, nextDue: today, seen: false, correct: 0, wrong: 0 };
}

export function intervalForBox(box: number): number {
  return LEARN_INTERVALS[Math.min(LEARN_BOX_MAX, Math.max(1, Math.round(box)))] ?? 1;
}

/** The item after one answer. A wrong answer always comes back tomorrow. */
export function gradeItem(
  previous: LearnItemProgress | undefined,
  correct: boolean,
  today: string,
): LearnItemProgress {
  const base = previous ?? emptyProgress(today);
  const box = correct ? Math.min(LEARN_BOX_MAX, Math.max(1, base.box + 1)) : 1;
  return {
    box,
    nextDue: addDays(today, intervalForBox(box)),
    seen: true,
    correct: Math.max(0, Math.round(base.correct)) + (correct ? 1 : 0),
    wrong: Math.max(0, Math.round(base.wrong)) + (correct ? 0 : 1),
  };
}

/** Items whose next review is today or already late, oldest first. */
export function dueIds(
  items: { id: string }[],
  progress: Record<string, LearnItemProgress>,
  today: string,
): string[] {
  return items
    .filter((item) => {
      const saved = progress[item.id];
      return Boolean(saved && saved.box > 0 && saved.nextDue <= today);
    })
    .sort((a, b) => {
      const left = progress[a.id]?.nextDue ?? today;
      const right = progress[b.id]?.nextDue ?? today;
      return left === right ? a.id.localeCompare(b.id) : left.localeCompare(right);
    })
    .map((item) => item.id);
}

export function unseenIds(
  items: { id: string }[],
  progress: Record<string, LearnItemProgress>,
): string[] {
  return items.filter((item) => !progress[item.id]?.seen).map((item) => item.id);
}

export interface DayPlan {
  /** Due reviews, up to ten, oldest first. */
  reviews: string[];
  /** New items in course order. */
  fresh: string[];
  /**
   * Extra rounds of words the course already introduced. They only keep a
   * short day from ending too soon: a correct answer leaves the box alone, a
   * wrong one still sends the word back to tomorrow.
   */
  practice: string[];
  total: number;
}

/**
 * A day is due reviews plus a few new items, never more than 15 tasks, so it
 * stays around five minutes. Reviews come first: they are the ones that
 * would otherwise pile up.
 *
 * Reviews and new words alone leave a fresh day with five cards, which ends
 * before it starts. So practice rounds of already introduced words fill it up
 * to eight tasks — soonest review first, then the words of this very day —
 * without letting a single extra new word in.
 */
export function buildDayPlan(
  items: { id: string }[],
  progress: Record<string, LearnItemProgress>,
  today: string,
  newPerDay: number,
  options: { maxReviews?: number; maxTasks?: number } = {},
): DayPlan {
  const wantedNew = Math.min(LEARN_MAX_NEW, Math.max(LEARN_MIN_NEW, Math.round(newPerDay)));
  const maxReviews = Math.max(0, Math.round(options.maxReviews ?? LEARN_MAX_REVIEWS));
  const maxTasks = Math.max(1, Math.round(options.maxTasks ?? LEARN_MAX_TASKS));
  const reviews = dueIds(items, progress, today).slice(0, maxReviews);
  const fresh = unseenIds(items, progress).slice(0, wantedNew);
  const room = Math.max(0, maxTasks - reviews.length);
  const keptFresh = fresh.slice(0, room);
  const real = reviews.length + keptFresh.length;

  const practice: string[] = [];
  // Only top up a day that already has something to do; a finished course
  // stays quiet instead of inventing work.
  if (real > 0) {
    const target = Math.min(maxTasks, Math.max(real, LEARN_MIN_TASKS));
    const used = new Set([...reviews, ...keptFresh]);
    const practiced = new Set<string>();
    const soon = items
      .filter((item) => progress[item.id]?.seen && !used.has(item.id))
      .sort((a, b) => {
        const left = progress[a.id]?.nextDue ?? today;
        const right = progress[b.id]?.nextDue ?? today;
        return left === right ? a.id.localeCompare(b.id) : left.localeCompare(right);
      })
      .map((item) => item.id);
    for (const id of [...soon, ...keptFresh, ...reviews]) {
      if (real + practice.length >= target) break;
      if (practiced.has(id)) continue;
      practiced.add(id);
      practice.push(id);
    }
  }

  return {
    reviews,
    fresh: keptFresh,
    practice,
    total: reviews.length + keptFresh.length + practice.length,
  };
}

/** Consecutive days with a finished day plan. Today not done yet keeps yesterday's series. */
export function learnStreak(days: Record<string, LearnDay>, today: string): number {
  const done = (day: string): boolean => Boolean(days[day]?.done);
  let cursor = done(today) ? today : addDays(today, -1);
  let count = 0;
  while (done(cursor) && count < 3650) {
    count += 1;
    cursor = addDays(cursor, -1);
  }
  return count;
}

export function learnStreakLabel(count: number): string {
  if (count <= 0) return "Noch keine Lern-Serie";
  if (count === 1) return "1 Tag am Stück";
  return `${count} Tage am Stück`;
}

/** The three Vietnamese items for the lock-screen vocabulary alternative. */
export function dueVocabIds<T extends { id: string }>(
  items: T[],
  progress: Record<string, LearnItemProgress>,
  today: string,
  count = LEARN_VOCAB_ITEMS,
): string[] {
  const size = Math.max(1, Math.round(count));
  const due = dueIds(items, progress, today);
  const fresh = unseenIds(items, progress);
  const seen = new Set<string>();
  const result: string[] = [];
  for (const id of [...due, ...fresh]) {
    if (seen.has(id)) continue;
    seen.add(id);
    result.push(id);
    if (result.length >= size) break;
  }
  return result;
}

/**
 * What the lock screen's vocabulary card needs: three due items to ask and a
 * pool of German meanings for the fourth, wrong choices. The pool never
 * repeats a meaning the person has to pick.
 */
export interface VocabAlternative {
  due: { id: string; vi: string; deutsch: string }[];
  /** German meanings for the wrong answers, never one of the correct ones. */
  options: string[];
}

export function vocabAlternative(
  items: (QuizItem & { id: string })[],
  progress: Record<string, LearnItemProgress>,
  today: string,
  count = LEARN_VOCAB_ITEMS,
  poolSize = 10,
): VocabAlternative {
  const dueIdsChosen = dueVocabIds(items, progress, today, count);
  const due = dueIdsChosen.flatMap((id) => {
    const item = items.find((entry) => entry.id === id);
    return item ? [{ id: item.id, vi: item.vi, deutsch: item.deutsch }] : [];
  });
  const taken = new Set(due.map((item) => item.deutsch));
  const chosen = new Set(due.map((item) => item.id));
  const options: string[] = [];
  // First the words that are already in the course but not due today, so the
  // wrong choices stay on the same level as the question.
  const ordered = [...items].sort((a, b) => {
    const left = progress[a.id]?.seen ? 0 : 1;
    const right = progress[b.id]?.seen ? 0 : 1;
    return left === right ? a.id.localeCompare(b.id) : left - right;
  });
  for (const item of ordered) {
    if (chosen.has(item.id)) continue;
    if (taken.has(item.deutsch)) continue;
    taken.add(item.deutsch);
    options.push(item.deutsch);
    if (options.length >= Math.max(0, Math.round(poolSize))) break;
  }
  return { due, options };
}

/* ------------------------------------------------------------------ quiz */

export type QuizKind = "vi-de" | "de-vi" | "listen" | "gap" | "speak";

export interface QuizItem {
  id: string;
  vi: string;
  deutsch: string;
  category: string;
  example?: { vi: string; deutsch: string };
}

export interface QuizQuestion {
  kind: QuizKind;
  itemId: string;
  title: string;
  /** What the card shows above the answers. */
  prompt: string;
  /** A short line under the prompt (say it, listen, fill the gap). */
  hint: string;
  options: string[];
  answer: string;
  /** Text the text-to-speech reads for the question. */
  audio: string;
}

const ROTATION: QuizKind[] = ["vi-de", "de-vi", "listen", "gap"];

/** A calm mix: every fifth task speaks, the rest rotate through four kinds. */
export function quizKindFor(index: number, speechReady: boolean): QuizKind {
  const spot = Math.max(0, Math.floor(index));
  if (speechReady && spot % 5 === 4) return "speak";
  return ROTATION[spot % ROTATION.length];
}

export type Random = () => number;

export function shuffle<T>(list: T[], rng: Random = Math.random): T[] {
  const copy = [...list];
  for (let index = copy.length - 1; index > 0; index -= 1) {
    const pick = Math.min(index, Math.max(0, Math.floor(rng() * (index + 1))));
    const value = copy[index];
    copy[index] = copy[pick];
    copy[pick] = value;
  }
  return copy;
}

function optionsFor(correct: string, candidates: string[], rng: Random): string[] {
  const used = new Set([correct]);
  const picks: string[] = [];
  for (const value of shuffle(candidates, rng)) {
    if (picks.length >= 3) break;
    const text = value.trim();
    if (!text || used.has(text)) continue;
    used.add(text);
    picks.push(text);
  }
  return shuffle([correct, ...picks], rng);
}

function otherItems(item: QuizItem, pool: QuizItem[], rng: Random): QuizItem[] {
  const others = pool.filter((entry) => entry.id !== item.id);
  const sameCategory = others.filter((entry) => entry.category === item.category);
  return [...shuffle(sameCategory, rng), ...shuffle(others, rng)];
}

function gapQuestion(item: QuizItem): { prompt: string; hint: string } | null {
  const example = item.example;
  if (!example) return null;
  const needle = item.vi.toLowerCase();
  const haystack = example.vi.toLowerCase();
  const at = haystack.indexOf(needle);
  if (at < 0) return null;
  const prompt = `${example.vi.slice(0, at)}___${example.vi.slice(at + needle.length)}`;
  return { prompt, hint: "Welches Wort fehlt?" };
}

/**
 * One question with exactly one correct answer and no repeated options.
 * A missing example quietly falls back to German → Vietnamese.
 */
export function makeQuiz(
  item: QuizItem,
  pool: QuizItem[],
  kind: QuizKind,
  rng: Random = Math.random,
): QuizQuestion {
  const others = otherItems(item, pool, rng);

  if (kind === "speak") {
    return {
      kind,
      itemId: item.id,
      title: "Sprich nach",
      prompt: item.deutsch,
      hint: "Die Erkennung ist nur ein Anhaltspunkt.",
      options: [],
      answer: item.vi,
      audio: item.vi,
    };
  }

  if (kind === "gap") {
    const gap = gapQuestion(item);
    if (gap) {
      return {
        kind,
        itemId: item.id,
        title: "Lückensatz",
        prompt: gap.prompt,
        hint: gap.hint,
        options: optionsFor(item.vi, others.map((other) => other.vi), rng),
        answer: item.vi,
        audio: item.example?.vi ?? item.vi,
      };
    }
    kind = "de-vi";
  }

  if (kind === "de-vi") {
    return {
      kind,
      itemId: item.id,
      title: "Wie sagt man?",
      prompt: item.deutsch,
      hint: "Wähle das vietnamesische Wort.",
      options: optionsFor(item.vi, others.map((other) => other.vi), rng),
      answer: item.vi,
      audio: item.vi,
    };
  }

  if (kind === "listen") {
    return {
      kind,
      itemId: item.id,
      title: "Hörverstehen",
      prompt: "Hör zu und wähle die Bedeutung.",
      hint: "Tippe auf das Lautsprecher-Symbol.",
      options: optionsFor(item.deutsch, others.map((other) => other.deutsch), rng),
      answer: item.deutsch,
      audio: item.vi,
    };
  }

  return {
    kind: "vi-de",
    itemId: item.id,
    title: "Was heißt das?",
    prompt: item.vi,
    hint: "Wähle die deutsche Bedeutung.",
    options: optionsFor(item.deutsch, others.map((other) => other.deutsch), rng),
    answer: item.deutsch,
    audio: item.vi,
  };
}

/* ------------------------------------------------------- pronunciation */

/**
 * Tone marks are the hardest part of Vietnamese for a beginner's ear, and
 * speech recognition handles them badly. Comparing without them is the fair
 * choice — but it means two words that differ only by tone look the same.
 */
export function normalizeVi(text: string): string {
  return text
    .toLowerCase()
    .normalize("NFD")
    .replace(/[\u0300-\u036f]/g, "")
    .replace(/đ/g, "d")
    .replace(/[^a-z0-9\s]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

export function levenshtein(left: string, right: string): number {
  const a = [...left];
  const b = [...right];
  if (a.length === 0) return b.length;
  if (b.length === 0) return a.length;
  let previous = Array.from({ length: b.length + 1 }, (_, index) => index);
  for (let i = 1; i <= a.length; i += 1) {
    const row = [i];
    for (let j = 1; j <= b.length; j += 1) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      row[j] = Math.min(previous[j] + 1, row[j - 1] + 1, previous[j - 1] + cost);
    }
    previous = row;
  }
  return previous[b.length];
}

/** 0…1, ignoring case, tone marks and punctuation. */
export function similarity(expected: string, heard: string): number {
  const left = normalizeVi(expected);
  const right = normalizeVi(heard);
  if (!left && !right) return 1;
  if (!left || !right) return 0;
  const longest = Math.max(left.length, right.length);
  return Math.max(0, 1 - levenshtein(left, right) / longest);
}

export const SPOKEN_MATCH = 0.8;

export function isSpokenCorrect(expected: string, heard: string): boolean {
  return similarity(expected, heard) >= SPOKEN_MATCH;
}
