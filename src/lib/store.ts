import { useSyncExternalStore } from "react";
import { canStartParty, dayKeyOf, partyEndsAt, partyOverlapMinutes } from "./party";
import { LEARN_BOX_MAX, gradeItem, learnStreak } from "./learn";
import { DEFAULT_HOME_TILES, sanitizeHomeHidden, sanitizeHomeOrder, sanitizeHomeTiles } from "./homeLayout";
import { ALL_WAYS_ON, anyWayOn, sanitizeGateWays } from "./gateWays";
import {
  DEFAULT_MANUAL_PRESETS,
  MANUAL_MAX_DEFAULT,
  addedMinutes,
  manualMinutes,
  sanitizeEntries,
  sanitizePresets,
} from "./manual";
import type { MathDifficulty, MathKind } from "./math";
import type {
  ActivityId,
  AfterBreath,
  AppGroup,
  AppState,
  DayRecord,
  LearnDay,
  LearnItemProgress,
  LearnState,
  GateWays,
  HomeCardId,
  HomeTileId,
  MailFilter,
  ManualEntry,
  ManualPreset,
  OpenPauseType,
  PartySession,
  PushupDepth,
  Settings,
  ThemePref,
} from "./types";

const STORAGE_KEY = "social-media-killer/v2";

export const DEFAULT_SETTINGS: Settings = {
  budget: 60,
  perRep: { pushup: 5, squat: 3, pullup: 5 },
  maxDebt: 90,
  breakEvery: 10,
  pushupDepth: "easy",
  openPause: "breath",
  pauseOpenSeconds: 5,
  pauseBaseSeconds: 10,
  pauseStepSeconds: 5,
  pauseMaxSeconds: 60,
  pauseResetMinutes: 30,
  pauseSkipMinutes: 5,
  intentLimit: true,
  quietEnabled: true,
  quietStart: 23,
  quietStartMinute: 0,
  quietEnd: 7,
  quietEndMinute: 0,
  schoolEnabled: false,
  schoolStart: 8,
  schoolStartMinute: 0,
  schoolEnd: 14,
  schoolEndMinute: 0,
  manualCount: false,
  pin: "",
  partyMaxPerWeek: 2,
  reason: "",
  vocab: ["danke", "bitte", "heute", "später", "ruhig"],
  altBonus: 2,
  baselineMinutes: 184,
  episodeMinutes: 45,
  goalEnabled: true,
  jokerEnabled: true,
  learnEnabled: true,
  learnNewPerDay: 5,
  learnReminderHour: 19,
  learnTtsRate: 0.8,
  learnVocabAlt: true,
  mathKinds: ["plus", "minus", "times", "divide"],
  mathDifficulty: "normal",
  mathSeconds: 120,
  mathPerCorrect: 8,
  mathMaxMinutes: 15,
  borrowWaitSeconds: 10,
  afterBreath: "auto",
  sessionMinutes: 10,
  whyEnabled: true,
  mathRepeatWrong: false,
  mailCount: 5,
  mailFilter: "inbox",
  gateWays: ALL_WAYS_ON,
  manualPresets: DEFAULT_MANUAL_PRESETS,
  manualMaxMinutes: MANUAL_MAX_DEFAULT,
  weeklySummary: true,
  weeklySummaryHour: 19,
  notionPlan: "",
  notionPlanDoneProp: "",
  notionPlanDateProp: "",
  planBonus: 3,
  planMaxMinutes: 15,
  planWay: true,
  planTaskMinutes: {},
  soundsBackground: true,
  theme: "dark",
  homeOrder: ["today", "streak", "tiles", "party"],
  homeHidden: [],
  homeTiles: DEFAULT_HOME_TILES,
  homeCalm: false,
  groups: [
    {
      id: "social",
      name: "Social",
      minutes: 25,
      packages: ["com.zhiliaoapp.musically", "com.ss.android.ugc.trill", "com.instagram.android"],
    },
    { id: "video", name: "Video", minutes: 30, packages: ["com.google.android.youtube"] },
  ],
};

const emptyReps = (): Record<ActivityId, number> => ({ pushup: 0, squat: 0, pullup: 0 });

export function emptyDay(date: string, budget: number): DayRecord {
  return {
    date,
    budget,
    earned: 0,
    used: 0,
    borrowed: 0,
    reps: emptyReps(),
    sessions: 0,
    party: 0,
  };
}

export function dayKey(d: Date = new Date()): string {
  const y = d.getFullYear();
  const m = `${d.getMonth() + 1}`.padStart(2, "0");
  const day = `${d.getDate()}`.padStart(2, "0");
  return `${y}-${m}-${day}`;
}

export function daysAgo(n: number): string {
  const d = new Date();
  d.setDate(d.getDate() - n);
  return dayKey(d);
}

function defaultState(): AppState {
  return {
    v: 2,
    settings: {
      ...DEFAULT_SETTINGS,
      perRep: { ...DEFAULT_SETTINGS.perRep },
      vocab: [...DEFAULT_SETTINGS.vocab],
      gateWays: { ...DEFAULT_SETTINGS.gateWays },
      planTaskMinutes: { ...DEFAULT_SETTINGS.planTaskMinutes },
      manualPresets: DEFAULT_SETTINGS.manualPresets.map((preset) => ({ ...preset })),
      groups: DEFAULT_SETTINGS.groups.map((group) => ({ ...group, packages: [...group.packages] })),
    },
    days: {},
    session: null,
    party: null,
    partyLog: [],
    opens: {},
    streak: { best: 0 },
    learn: { items: {}, days: {}, best: 0 },
  };
}

const clampNum = (value: unknown, fallback: number, min: number, max: number): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.min(max, Math.max(min, Math.round(value))) : fallback;

const PAUSE_TYPES: OpenPauseType[] = ["off", "breath", "mirror", "task"];

/** Own minutes per Notion task: ids stay, values are whole minutes 0–30. */
function loadTaskMinutes(raw: unknown): Record<string, number> {
  const out: Record<string, number> = {};
  if (!raw || typeof raw !== "object" || Array.isArray(raw)) return out;
  for (const [id, value] of Object.entries(raw as Record<string, unknown>)) {
    if (!id || typeof value !== "number" || !Number.isFinite(value)) continue;
    out[id] = Math.max(0, Math.min(30, Math.round(value)));
  }
  return out;
}

/** Saved groups are trusted only as far as they make sense. */
function loadGroups(raw: unknown, fallback: AppGroup[]): AppGroup[] {
  if (!Array.isArray(raw)) return fallback.map((group) => ({ ...group, packages: [...group.packages] }));
  const groups: AppGroup[] = [];
  for (const item of raw) {
    if (!item || typeof item !== "object") continue;
    const value = item as Partial<AppGroup>;
    const packages = Array.isArray(value.packages)
      ? [...new Set(value.packages.filter((pkg): pkg is string => typeof pkg === "string").map((pkg) => pkg.trim()))]
      : [];
    groups.push({
      id: typeof value.id === "string" && value.id ? value.id : `group-${groups.length}`,
      name: typeof value.name === "string" && value.name.trim() ? value.name.trim().slice(0, 24) : "Apps",
      minutes: clampNum(value.minutes, 15, 0, 600),
      packages: packages.filter(Boolean),
    });
  }
  return groups;
}

/** Old stores have no `learn` key at all; that simply starts at zero. */
function loadLearn(raw: unknown): LearnState {
  const learn: LearnState = { items: {}, days: {}, best: 0 };
  if (!raw || typeof raw !== "object") return learn;
  const value = raw as Partial<LearnState>;
  const isDay = (day: unknown): day is string => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day);
  for (const [id, row] of Object.entries(value.items ?? {})) {
    if (!id || !row || typeof row !== "object") continue;
    const entry = row as Partial<LearnItemProgress>;
    learn.items[id] = {
      box: clampNum(entry.box, 0, 0, LEARN_BOX_MAX),
      nextDue: isDay(entry.nextDue) ? entry.nextDue : dayKey(),
      seen: entry.seen === true,
      correct: clampNum(entry.correct, 0, 0, 100000),
      wrong: clampNum(entry.wrong, 0, 0, 100000),
    };
  }
  for (const [day, row] of Object.entries(value.days ?? {})) {
    if (!isDay(day) || !row || typeof row !== "object") continue;
    const entry = row as Partial<LearnDay>;
    learn.days[day] = {
      done: entry.done === true,
      correct: clampNum(entry.correct, 0, 0, 100000),
      wrong: clampNum(entry.wrong, 0, 0, 100000),
      fresh: clampNum(entry.fresh, 0, 0, 100),
      total: clampNum(entry.total, 0, 0, 100),
    };
  }
  learn.best = clampNum(value.best, 0, 0, 100000);
  return learn;
}

/** Reads saved state; separate from `load` so old stores can be tested in bun. */
export function parseState(raw: string | null): AppState {
  const base = defaultState();
  if (!raw) return base;
  try {
    const parsed = JSON.parse(raw) as Partial<AppState> | null;
    if (!parsed || typeof parsed !== "object") return base;
    const days: Record<string, DayRecord> = {};
    for (const [key, value] of Object.entries(parsed.days ?? {})) {
      if (!value || typeof value !== "object") continue;
      const reps = value.reps ?? emptyReps();
      days[key] = {
        date: key,
        budget: clampNum(value.budget, base.settings.budget, 0, 1440),
        earned: clampNum(value.earned, 0, 0, 100000),
        used: clampNum(value.used, 0, 0, 100000),
        borrowed: clampNum(value.borrowed, 0, 0, 100000),
        reps: {
          pushup: clampNum(reps.pushup, 0, 0, 100000),
          squat: clampNum(reps.squat, 0, 0, 100000),
          pullup: clampNum(reps.pullup, 0, 0, 100000),
        },
        sessions: clampNum(value.sessions, 0, 0, 100000),
        party: clampNum(value.party, 0, 0, 100000),
        manual: sanitizeEntries((value as { manual?: unknown }).manual),
      };
    }
    const partyLog = Array.isArray(parsed.partyLog)
      ? parsed.partyLog.filter((day): day is string => typeof day === "string" && /^\d{4}-\d{2}-\d{2}$/.test(day)).slice(-80)
      : [];
    const opens: Record<string, number> = {};
    for (const [key, value] of Object.entries(parsed.opens ?? {})) {
      if (!/^\d{4}-\d{2}-\d{2}$/.test(key)) continue;
      opens[key] = clampNum(value, 0, 0, 10000);
    }
    const partyRaw = parsed.party;
    const party: PartySession | null =
      partyRaw && typeof partyRaw.endsAt === "number" && Number.isFinite(partyRaw.endsAt) && partyRaw.endsAt > 0
        ? {
            startedAt: clampNum(partyRaw.startedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
            endsAt: clampNum(partyRaw.endsAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
            minutes: clampNum(partyRaw.minutes, 120, 60, 720),
          }
        : null;
    const settings = parsed.settings ?? base.settings;
    // Fields of older stores; they are folded into the new pause model below.
    const legacy = settings as Partial<Settings> & {
      pauseSeconds?: number;
      pauseGrow?: boolean;
      pauseGrowMax?: number;
    };
    return {
      v: 2,
      settings: {
        budget: clampNum(settings.budget, base.settings.budget, 5, 1440),
        maxDebt: clampNum(settings.maxDebt, base.settings.maxDebt, 0, 600),
        breakEvery: clampNum(settings.breakEvery, base.settings.breakEvery, 0, 60),
        pushupDepth:
          settings.pushupDepth === "normal" || settings.pushupDepth === "strict"
            ? settings.pushupDepth
            : base.settings.pushupDepth,
        // "Absicht" used to be a pause type; the question now comes at every
        // opening, so the old value means "no extra pause".
        openPause:
          settings.openPause === "intent"
            ? "off"
            : PAUSE_TYPES.includes(settings.openPause)
              ? settings.openPause
              : base.settings.openPause,
        // The old store grew the opening pause with every opening
        // (`pauseGrow`, `pauseGrowMax`) and had one fixed `pauseSeconds`.
        // The cap becomes the new cap, the fixed value the opening pause, and
        // "no growing" becomes a step of zero. Nothing is kept twice.
        pauseOpenSeconds: clampNum(
          legacy.pauseOpenSeconds,
          clampNum(legacy.pauseSeconds, base.settings.pauseOpenSeconds, 3, 15),
          3,
          15,
        ),
        pauseBaseSeconds: clampNum(legacy.pauseBaseSeconds, base.settings.pauseBaseSeconds, 5, 60),
        pauseStepSeconds: clampNum(
          legacy.pauseStepSeconds,
          legacy.pauseGrow === false ? 0 : base.settings.pauseStepSeconds,
          0,
          15,
        ),
        pauseMaxSeconds: clampNum(
          legacy.pauseMaxSeconds,
          clampNum(legacy.pauseGrowMax, base.settings.pauseMaxSeconds, 15, 90),
          15,
          90,
        ),
        pauseResetMinutes: clampNum(legacy.pauseResetMinutes, base.settings.pauseResetMinutes, 15, 240),
        pauseSkipMinutes: clampNum(settings.pauseSkipMinutes, base.settings.pauseSkipMinutes, 0, 60),
        intentLimit: settings.intentLimit !== false,
        // The night lock is on by default; only an explicit "off" keeps it off.
        quietEnabled: settings.quietEnabled !== false,
        quietStart: clampNum(settings.quietStart, base.settings.quietStart, 0, 23),
        quietStartMinute: clampNum(settings.quietStartMinute, base.settings.quietStartMinute, 0, 59),
        quietEnd: clampNum(settings.quietEnd, base.settings.quietEnd, 0, 23),
        quietEndMinute: clampNum(settings.quietEndMinute, base.settings.quietEndMinute, 0, 59),
        schoolEnabled: settings.schoolEnabled === true,
        schoolStart: clampNum(settings.schoolStart, base.settings.schoolStart, 0, 23),
        schoolStartMinute: clampNum(settings.schoolStartMinute, base.settings.schoolStartMinute, 0, 59),
        schoolEnd: clampNum(settings.schoolEnd, base.settings.schoolEnd, 0, 23),
        schoolEndMinute: clampNum(settings.schoolEndMinute, base.settings.schoolEndMinute, 0, 59),
        manualCount: settings.manualCount === true,
        pin:
          typeof settings.pin === "string" && /^[0-9a-z]{1,12}$/.test(settings.pin) ? settings.pin : "",
        partyMaxPerWeek: clampNum(settings.partyMaxPerWeek, base.settings.partyMaxPerWeek, 0, 7),
        reason: typeof settings.reason === "string" ? settings.reason.slice(0, 120) : "",
        vocab: Array.isArray(settings.vocab)
          ? settings.vocab
              .filter((word): word is string => typeof word === "string")
              .map((word) => word.trim())
              .filter(Boolean)
              .slice(0, 5)
          : [...base.settings.vocab],
        altBonus: clampNum(settings.altBonus, base.settings.altBonus, 0, 5),
        baselineMinutes: clampNum(settings.baselineMinutes, base.settings.baselineMinutes, 0, 720),
        episodeMinutes: clampNum(settings.episodeMinutes, base.settings.episodeMinutes, 0, 180),
        goalEnabled: settings.goalEnabled !== false,
        jokerEnabled: settings.jokerEnabled !== false,
        learnEnabled: settings.learnEnabled !== false,
        learnNewPerDay: clampNum(settings.learnNewPerDay, base.settings.learnNewPerDay, 3, 10),
        learnReminderHour: clampNum(settings.learnReminderHour, base.settings.learnReminderHour, 0, 23),
        learnTtsRate: (() => {
          const rate = typeof settings.learnTtsRate === "number" ? settings.learnTtsRate : base.settings.learnTtsRate;
          return Math.min(1, Math.max(0.6, Number.isFinite(rate) ? rate : base.settings.learnTtsRate));
        })(),
        learnVocabAlt: settings.learnVocabAlt !== false,
        mathKinds: Array.isArray(settings.mathKinds)
          ? [...new Set(settings.mathKinds.filter((kind): kind is MathKind =>
              kind === "plus" || kind === "minus" || kind === "times" || kind === "divide",
            ))]
          : [...base.settings.mathKinds],
        mathDifficulty:
          settings.mathDifficulty === "easy" || settings.mathDifficulty === "hard"
            ? settings.mathDifficulty
            : "normal",
        mathSeconds: Math.min(180, Math.max(60, clampNum(settings.mathSeconds, base.settings.mathSeconds, 60, 180))),
        mathPerCorrect: clampNum(settings.mathPerCorrect, base.settings.mathPerCorrect, 1, 20),
        mathMaxMinutes: clampNum(settings.mathMaxMinutes, base.settings.mathMaxMinutes, 0, 60),
        borrowWaitSeconds: clampNum(settings.borrowWaitSeconds, base.settings.borrowWaitSeconds, 0, 120),
        afterBreath:
          settings.afterBreath === "direct" || settings.afterBreath === "task"
            ? settings.afterBreath
            : "auto",
        sessionMinutes: clampNum(settings.sessionMinutes, base.settings.sessionMinutes, 1, 120),
        whyEnabled: settings.whyEnabled !== false,
        mathRepeatWrong: settings.mathRepeatWrong === true,
        mailCount: clampNum(settings.mailCount, base.settings.mailCount, 3, 10),
        mailFilter:
          settings.mailFilter === "promotions" || settings.mailFilter === "old30"
            ? settings.mailFilter
            : "inbox",
        // Old stores have no gateWays: all four ways start on.
        gateWays: sanitizeGateWays((settings as { gateWays?: unknown }).gateWays, ALL_WAYS_ON),
        // Old stores have no manual presets; the five defaults come in.
        manualPresets: sanitizePresets((settings as { manualPresets?: unknown }).manualPresets),
        manualMaxMinutes: clampNum(
          (settings as { manualMaxMinutes?: unknown }).manualMaxMinutes,
          MANUAL_MAX_DEFAULT,
          0,
          240,
        ),
        weeklySummary: settings.weeklySummary !== false,
        weeklySummaryHour: clampNum((settings as { weeklySummaryHour?: unknown }).weeklySummaryHour, 19, 0, 23),
        notionPlan:
          typeof (settings as { notionPlan?: unknown }).notionPlan === "string"
            ? (settings as { notionPlan: string }).notionPlan.slice(0, 500)
            : "",
        notionPlanDoneProp:
          typeof (settings as { notionPlanDoneProp?: unknown }).notionPlanDoneProp === "string"
            ? (settings as { notionPlanDoneProp: string }).notionPlanDoneProp.slice(0, 80)
            : "",
        notionPlanDateProp:
          typeof (settings as { notionPlanDateProp?: unknown }).notionPlanDateProp === "string"
            ? (settings as { notionPlanDateProp: string }).notionPlanDateProp.slice(0, 80)
            : "",
        planBonus: clampNum((settings as { planBonus?: unknown }).planBonus, 3, 0, 15),
        planMaxMinutes: clampNum((settings as { planMaxMinutes?: unknown }).planMaxMinutes, 15, 0, 60),
        planWay: (settings as { planWay?: unknown }).planWay !== false,
        planTaskMinutes: loadTaskMinutes((settings as { planTaskMinutes?: unknown }).planTaskMinutes),
        soundsBackground: (settings as { soundsBackground?: unknown }).soundsBackground !== false,
        theme:
          settings.theme === "light" || settings.theme === "system" ? settings.theme : "dark",
        homeOrder: sanitizeHomeOrder((settings as { homeOrder?: unknown }).homeOrder),
        homeHidden: sanitizeHomeHidden((settings as { homeHidden?: unknown }).homeHidden),
        homeTiles: sanitizeHomeTiles((settings as { homeTiles?: unknown }).homeTiles),
        homeCalm: (settings as { homeCalm?: unknown }).homeCalm === true,
        perRep: {
          pushup: clampNum(settings.perRep?.pushup, base.settings.perRep.pushup, 1, 30),
          squat: clampNum(settings.perRep?.squat, base.settings.perRep.squat, 1, 30),
          pullup: clampNum(settings.perRep?.pullup, base.settings.perRep.pullup, 1, 30),
        },
        groups: loadGroups((settings as { groups?: unknown }).groups, base.settings.groups),
      },
      days,
      session:
        parsed.session && typeof parsed.session.endsAt === "number" && parsed.session.endsAt > 0
          ? {
              startedAt: clampNum(parsed.session.startedAt, Date.now(), 0, Number.MAX_SAFE_INTEGER),
              endsAt: parsed.session.endsAt,
              minutes: clampNum(parsed.session.minutes, 1, 1, 1440),
            }
          : null,
      party,
      partyLog,
      opens,
      streak: { best: clampNum(parsed.streak?.best, 0, 0, 100000) },
      learn: loadLearn(parsed.learn),
    };
  } catch {
    return base;
  }
}

function load(): AppState {
  try {
    return parseState(localStorage.getItem(STORAGE_KEY));
  } catch {
    return defaultState();
  }
}

let state: AppState = load();
const listeners = new Set<() => void>();

function persist(): void {
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  } catch {
    /* private mode / quota: the app still works for this session */
  }
}

function commit(next: AppState): void {
  state = next;
  persist();
  listeners.forEach((l) => l());
}

export function subscribe(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

export function getState(): AppState {
  return state;
}

export function useApp(): AppState {
  return useSyncExternalStore(subscribe, getState, getState);
}

/** A writable copy of state, with today's record guaranteed to exist. */
function withToday(): AppState {
  const copy: AppState = structuredClone(state);
  const key = dayKey();
  if (!copy.days[key]) copy.days[key] = emptyDay(key, copy.settings.budget);
  return copy;
}

export function todayOf(s: AppState): DayRecord {
  const key = dayKey();
  return s.days[key] ?? emptyDay(key, s.settings.budget);
}

/**
 * Whatever is left of the last day you used the app. Positive = bonus minutes,
 * negative = debt that has to be worked off before you scroll again.
 */
export function carryOf(s: AppState): number {
  const today = dayKey();
  const previousKeys = Object.keys(s.days)
    .filter((key) => key < today)
    .sort();
  const previous = previousKeys[previousKeys.length - 1];
  if (!previous) return 0;
  const day = s.days[previous];
  const leftover = day.budget + day.earned - day.used;
  return Math.max(-s.settings.maxDebt, Math.min(s.settings.budget, leftover));
}

/** Minutes available right now. Negative means you owe minutes. */
export function balanceOf(s: AppState): number {
  const day = todayOf(s);
  return day.budget + day.earned - day.used + carryOf(s);
}

export function debtOf(s: AppState): number {
  return Math.max(0, -balanceOf(s));
}

/** Book reps and credit the minutes they are worth. Negative adds undo. */
export function addReps(activity: ActivityId, reps: number): void {
  const rate = state.settings.perRep[activity];
  const next = withToday();
  const day = next.days[dayKey()];
  if (reps > 0) {
    day.reps[activity] += reps;
    day.earned += reps * rate;
  } else if (reps < 0) {
    const undo = Math.min(day.reps[activity], -reps);
    if (undo <= 0) return;
    day.reps[activity] -= undo;
    day.earned = Math.max(0, day.earned - undo * rate);
  }
  commit(next);
}

let manualSeq = 0;

/**
 * Book one manually entered set. It goes through the same credit as the
 * camera (day.earned), so the guard's account is still the only one. The
 * returned minutes are what this entry really added after fractions and cap.
 */
export function addManualEntry(
  presetId: string,
  amount: number,
  now: number = Date.now(),
): { entry: ManualEntry; minutes: number } | null {
  const preset = state.settings.manualPresets.find((item) => item.id === presetId);
  if (!preset) return null;
  const units = Math.round(amount);
  if (!Number.isFinite(units) || units <= 0) return null;
  const next = withToday();
  const day = next.days[dayKey()];
  const entries = day.manual ?? [];
  const cap = next.settings.manualMaxMinutes;
  manualSeq += 1;
  const entry: ManualEntry = {
    id: `m${now}-${manualSeq}`,
    presetId: preset.id,
    name: preset.name,
    unit: preset.unit,
    amount: Math.min(10000, units),
    rate: preset.rate,
    minutes: 0,
    at: now,
  };
  const delta = addedMinutes(entries, [...entries, entry], cap);
  entry.minutes = delta;
  day.manual = [...entries, entry];
  day.earned += delta;
  commit(next);
  return { entry, minutes: delta };
}

/** Remove one manual entry and take its minutes back. Returns the minutes removed. */
export function removeManualEntry(id: string): number {
  const next = withToday();
  const day = next.days[dayKey()];
  const entries = day.manual ?? [];
  if (!entries.some((entry) => entry.id === id)) return 0;
  const cap = next.settings.manualMaxMinutes;
  const before = manualMinutes(entries, cap);
  const left = entries.filter((entry) => entry.id !== id);
  const after = manualMinutes(left, cap);
  const delta = Math.max(0, before - after);
  day.manual = left;
  day.earned = Math.max(0, day.earned - delta);
  commit(next);
  return delta;
}

export type StartResult = "ok" | "not-enough" | "debt-limit" | "invalid";

/**
 * Reserve minutes for a scrolling session. `borrow` lets the balance go
 * negative (up to the debt limit) and carries that debt into tomorrow.
 */
export function startSession(minutes: number, options: { borrow?: boolean } = {}): StartResult {
  const requested = Math.round(minutes);
  if (!Number.isFinite(requested) || requested <= 0) return "invalid";
  const balance = balanceOf(state);
  const next = withToday();
  const day = next.days[dayKey()];

  if (options.borrow) {
    if (balance - requested < -next.settings.maxDebt) return "debt-limit";
    day.borrowed += Math.max(0, Math.min(requested, requested - Math.max(0, balance)));
  } else if (requested > balance) {
    return "not-enough";
  }

  const now = Date.now();
  day.used += requested;
  day.sessions += 1;
  next.session = { startedAt: now, endsAt: now + requested * 60_000, minutes: requested };
  commit(next);
  return "ok";
}

/** End the session early and give back the whole minutes you did not use. */
export function stopSession(): void {
  if (!state.session) return;
  const next = withToday();
  const day = next.days[dayKey()];
  const left = Math.max(0, state.session.endsAt - Date.now());
  const refund = Math.round(left / 60_000);
  if (refund > 0) {
    day.used = Math.max(0, day.used - refund);
    day.borrowed = Math.max(0, day.borrowed - refund);
  }
  next.session = null;
  commit(next);
}

export function clearSession(): void {
  commit({ ...state, session: null });
}

export interface SettingsPatch {
  budget?: number;
  maxDebt?: number;
  breakEvery?: number;
  pushupDepth?: PushupDepth;
  openPause?: OpenPauseType;
  pauseOpenSeconds?: number;
  pauseBaseSeconds?: number;
  pauseStepSeconds?: number;
  pauseMaxSeconds?: number;
  pauseResetMinutes?: number;
  pauseSkipMinutes?: number;
  intentLimit?: boolean;
  quietEnabled?: boolean;
  quietStart?: number;
  quietStartMinute?: number;
  quietEnd?: number;
  quietEndMinute?: number;
  schoolEnabled?: boolean;
  schoolStart?: number;
  schoolStartMinute?: number;
  schoolEnd?: number;
  schoolEndMinute?: number;
  manualCount?: boolean;
  pin?: string;
  partyMaxPerWeek?: number;
  reason?: string;
  vocab?: string[];
  altBonus?: number;
  baselineMinutes?: number;
  episodeMinutes?: number;
  goalEnabled?: boolean;
  learnEnabled?: boolean;
  learnNewPerDay?: number;
  learnReminderHour?: number;
  learnTtsRate?: number;
  learnVocabAlt?: boolean;
  mathKinds?: MathKind[];
  mathDifficulty?: MathDifficulty;
  mathSeconds?: number;
  mathPerCorrect?: number;
  mathMaxMinutes?: number;
  borrowWaitSeconds?: number;
  afterBreath?: AfterBreath;
  sessionMinutes?: number;
  whyEnabled?: boolean;
  mathRepeatWrong?: boolean;
  mailCount?: number;
  mailFilter?: MailFilter;
  gateWays?: GateWays;
  manualPresets?: ManualPreset[];
  manualMaxMinutes?: number;
  weeklySummary?: boolean;
  weeklySummaryHour?: number;
  notionPlan?: string;
  notionPlanDoneProp?: string;
  notionPlanDateProp?: string;
  planBonus?: number;
  planMaxMinutes?: number;
  planWay?: boolean;
  planTaskMinutes?: Record<string, number>;
  soundsBackground?: boolean;
  theme?: ThemePref;
  homeOrder?: HomeCardId[];
  homeHidden?: HomeCardId[];
  homeTiles?: HomeTileId[];
  homeCalm?: boolean;
  jokerEnabled?: boolean;
  perRep?: Partial<Record<ActivityId, number>>;
  groups?: AppGroup[];
}

export function updateSettings(patch: SettingsPatch): void {
  const next = withToday();
  next.settings = {
    ...next.settings,
    ...patch,
    perRep: { ...next.settings.perRep, ...(patch.perRep ?? {}) },
  };
  // At least one way at the gate must stay on.
  if (!anyWayOn(next.settings.gateWays)) next.settings.gateWays = { ...state.settings.gateWays };
  // A budget change applies to the day in progress, not just tomorrow.
  if (typeof patch.budget === "number") next.days[dayKey()].budget = next.settings.budget;
  commit(next);
}

/**
 * Minutes from a confirmed Daily Plan task in the browser preview. On the
 * phone the guard credits them; the browser adds them to today's earned.
 */
export function creditEarned(minutes: number): void {
  const amount = Math.round(minutes);
  if (!Number.isFinite(amount) || amount <= 0) return;
  const next = withToday();
  next.days[dayKey()].earned += amount;
  commit(next);
}

/**
 * Debt taken on the Android lock screen ("Borrow 15 min"). The guard hands
 * over the day the borrow happened, so a borrow just before midnight is
 * booked on that day and really is missing the next morning.
 */
export function recordBorrowed(minutes: number, day: string = dayKey()): void {
  const amount = Math.round(minutes);
  if (!Number.isFinite(amount) || amount <= 0) return;
  const target = /^\d{4}-\d{2}-\d{2}$/.test(day) ? day : dayKey();
  const next: AppState = structuredClone(state);
  if (!next.days[target]) next.days[target] = emptyDay(target, next.settings.budget);
  const record = next.days[target];
  record.used += amount;
  record.borrowed += amount;
  commit(next);
}

/**
 * The one-time reset that ends the old double ledger: borrowed minutes and
 * the old test debt are dropped, training and statistics stay. The native
 * guard clears its own counters alongside this.
 */
export function resetAccount(): void {
  const next = withToday();
  next.days[dayKey()].borrowed = 0;
  next.session = null;
  commit(next);
}

const ACCOUNT_FLAG = "smk.account.v2";

/** True once, for existing installs that still carry old test debt. */
export function needsAccountReset(): boolean {
  try {
    return localStorage.getItem(ACCOUNT_FLAG) !== "done";
  } catch {
    return false;
  }
}

export function markAccountReset(): void {
  try {
    localStorage.setItem(ACCOUNT_FLAG, "done");
  } catch {
    // private mode: the reset simply runs again next start
  }
}

/* ---------------------------------------------------------------- party */

export type PartyStart = "ok" | "limit" | "invalid";

/** Reserve a party window. The guard gets it separately on the phone. */
export function startParty(minutes: number): PartyStart {
  const size = Math.round(minutes);
  if (size !== 2 && size !== 4 && size !== 6) return "invalid";
  const today = dayKey();
  if (!canStartParty(state.partyLog, today, state.settings.partyMaxPerWeek)) return "limit";
  const now = Date.now();
  const next = withToday();
  next.party = { startedAt: now, endsAt: partyEndsAt(now, size), minutes: size * 60 };
  next.partyLog = [...next.partyLog, today].slice(-80);
  commit(next);
  return "ok";
}

/** End a party early or when its time is over; its minutes stay in the stats. */
export function stopParty(now: number = Date.now()): void {
  const party = state.party;
  if (!party) return;
  const next = withToday();
  const midnight = new Date();
  midnight.setHours(0, 0, 0, 0);
  const midnightAt = midnight.getTime();
  const before = partyOverlapMinutes(party.startedAt, party.endsAt, party.startedAt, midnightAt);
  const after = partyOverlapMinutes(party.startedAt, party.endsAt, midnightAt, now);
  if (before > 0) {
    const previous = dayKeyOf(new Date(midnightAt - 1));
    if (!next.days[previous]) next.days[previous] = emptyDay(previous, next.settings.budget);
    next.days[previous].party += before;
  }
  next.days[dayKey()].party += after;
  next.party = null;
  commit(next);
}

/** One opening of a watched app, for the growing pause. */
export function recordOpen(day: string = dayKey()): void {
  const next = withToday();
  next.opens[day] = Math.max(0, Math.round(next.opens[day] ?? 0)) + 1;
  commit(next);
}

/** Remember the best series ever reached. */
export function noteStreak(best: number): void {
  const value = Math.max(0, Math.round(best));
  if (value <= state.streak.best) return;
  commit({ ...state, streak: { best: value } });
}

export function resetToday(): void {
  const next = withToday();
  const key = dayKey();
  next.days[key] = emptyDay(key, next.settings.budget);
  next.session = null;
  commit(next);
}

/* ---------------------------------------------------------------- learn */

/** One answer, booked immediately so nothing is lost when the app closes. */
export function learnAnswer(itemId: string, correct: boolean, today: string = dayKey()): LearnItemProgress {
  const day = /^\d{4}-\d{2}-\d{2}$/.test(today) ? today : dayKey();
  const next: AppState = structuredClone(state);
  const graded = gradeItem(next.learn.items[itemId], correct, day);
  next.learn.items[itemId] = graded;
  const record = next.learn.days[day] ?? { done: false, correct: 0, wrong: 0, fresh: 0, total: 0 };
  record.correct = Math.max(0, Math.round(record.correct)) + (correct ? 1 : 0);
  record.wrong = Math.max(0, Math.round(record.wrong)) + (correct ? 0 : 1);
  next.learn.days[day] = record;
  commit(next);
  return graded;
}

/** Close the day once its plan is worked through, and remember the series. */
export function noteLearnDay(day: string, summary: { fresh: number; total: number }): void {
  if (!/^\d{4}-\d{2}-\d{2}$/.test(day)) return;
  const next: AppState = structuredClone(state);
  const record = next.learn.days[day] ?? { done: false, correct: 0, wrong: 0, fresh: 0, total: 0 };
  record.done = true;
  record.fresh = Math.max(0, Math.round(summary.fresh));
  record.total = Math.max(0, Math.round(summary.total));
  next.learn.days[day] = record;
  next.learn.best = Math.max(next.learn.best, learnStreak(next.learn.days, day));
  commit(next);
}

export function resetLearnProgress(): void {
  commit({ ...state, learn: { items: {}, days: {}, best: 0 } });
}

export function eraseEverything(): void {
  commit({ ...defaultState(), settings: state.settings });
}

/** Replace the whole store with a state read from a backup file. */
export function replaceState(next: AppState): void {
  commit(next);
}
