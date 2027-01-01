import type { MathDifficulty, MathKind } from "./math";

export type ActivityId = "pushup" | "squat" | "pullup";

/** What follows a finished breathing pause. "auto" decides from the minutes left. */
export type AfterBreath = "auto" | "direct" | "task";

/** How far a push-up has to go before it counts. */
export type PushupDepth = "easy" | "normal" | "strict";

/** Which mails the "aufräumen" card offers. */
export type MailFilter = "inbox" | "promotions" | "old30";

/** How a manual training preset is counted: repetitions or training minutes. */
export type ManualUnit = "reps" | "minutes";

/** An own exercise for the manual training counter. */
export interface ManualPreset {
  id: string;
  name: string;
  unit: ManualUnit;
  /** Units (reps or training minutes) that pay one screen minute. */
  rate: number;
}

/** One entered set. Name and rate are kept, so later preset edits never rewrite history. */
export interface ManualEntry {
  id: string;
  presetId: string;
  name: string;
  unit: ManualUnit;
  amount: number;
  rate: number;
  /** Screen minutes this entry added when it was booked. */
  minutes: number;
  at: number;
}

/** What covers the screen for a moment when a watched app opens. */
export type OpenPauseType = "off" | "breath" | "mirror" | "intent" | "task";

/** The four ways at the gate; at least one stays on. */
export interface GateWays {
  breath: boolean;
  math: boolean;
  vocab: boolean;
  mail: boolean;
}

export interface ActivityDef {
  id: ActivityId;
  label: string;
  plural: string;
  emoji: string;
  frameHint: string;
}

export const ACTIVITIES: ActivityDef[] = [
  {
    id: "pushup",
    label: "Liegestütze",
    plural: "Liegestütze",
    emoji: "💪",
    frameHint: "Handy auf den Boden, anlehnen, eine Armlänge entfernt. Blick zur Kamera.",
  },
  {
    id: "squat",
    label: "Kniebeugen",
    plural: "Kniebeugen",
    emoji: "🦵",
    frameHint: "Handy etwa 2 m entfernt aufstellen. Kopf bis Füße im Bild.",
  },
  {
    id: "pullup",
    label: "Klimmzüge",
    plural: "Klimmzüge",
    emoji: "🏋️",
    frameHint: "Handy vor der Stange. Hände und Schultern im Bild.",
  },
];

/**
 * A set of apps that share one daily limit. The Android guard only covers
 * apps that live in one of these groups.
 */
export interface AppGroup {
  id: string;
  name: string;
  /** Minutes you get per day for the apps in this group. */
  minutes: number;
  /** Android package names, e.g. com.zhiliaoapp.musically. */
  packages: string[];
}

export interface Settings {
  /** Minutes you get every day for free. */
  budget: number;
  /** Minutes earned per rep, per exercise. */
  perRep: Record<ActivityId, number>;
  /** How far into the negative (borrowed minutes) you may go. */
  maxDebt: number;
  /** Breathe-reminder interval in minutes during a session. 0 = off. */
  breakEvery: number;
  /** Push-up depth that counts as a repetition. */
  pushupDepth: PushupDepth;
  /** Watched apps, grouped, each group with its own daily limit. */
  groups: AppGroup[];
  /** Pause before scrolling starts when a watched app opens. */
  openPause: OpenPauseType;
  /** Seconds the opening pause holds at stage 0. */
  pauseOpenSeconds: number;
  /** Seconds the breathing pause holds at stage 0. */
  pauseBaseSeconds: number;
  /** Seconds each "Weiterschauen" adds to the next pause. */
  pauseStepSeconds: number;
  /** Longest pause of the day, in seconds. */
  pauseMaxSeconds: number;
  /** Minutes without a watched app that reset the pause stage. */
  pauseResetMinutes: number;
  /** Coming back inside this many minutes skips the opening pause. */
  pauseSkipMinutes: number;
  /** The intent question also sets a mini limit for this visit. */
  intentLimit: boolean;
  /** Quiet hours: watched apps are locked for the whole window. */
  quietEnabled: boolean;
  quietStart: number;
  quietStartMinute: number;
  quietEnd: number;
  quietEndMinute: number;
  /** School window, locked as well (e.g. 8-14). */
  schoolEnabled: boolean;
  schoolStart: number;
  schoolStartMinute: number;
  schoolEnd: number;
  schoolEndMinute: number;
  /** Native only: allow the hidden "+1" counter. Off by default. */
  manualCount: boolean;
  /** Hash of the optional PIN that guards limits, apps and the lock. */
  pin: string;
  /** Party sessions allowed per week. 0 = no party. */
  partyMaxPerWeek: number;
  /** Your own sentence, shown on the lock screen and in the pause. */
  reason: string;
  /** Five words for the vocabulary alternative. */
  vocab: string[];
  /** Minutes credited for a finished alternative. Breathing stays at 0. */
  altBonus: number;
  /** Screen time per day before the app, for the weekly review. */
  baselineMinutes: number;
  /** Length of one episode of your series, for the comparison. */
  episodeMinutes: number;
  /** Show the streak / goal on the home screen. */
  goalEnabled: boolean;
  /** One joker day per week keeps the series after a missed day. */
  jokerEnabled: boolean;
  /** Vietnamese course: on by default. */
  learnEnabled: boolean;
  /** New items per day, 3–10. */
  learnNewPerDay: number;
  /** Hour of the daily reminder (0–23), default 19:00. */
  learnReminderHour: number;
  /** Speech speed for the Vietnamese voice, 0.6–1.0. */
  learnTtsRate: number;
  /** The lock-screen vocabulary alternative uses three due items. */
  learnVocabAlt: boolean;
  /** Mental arithmetic: the kinds that may appear. */
  mathKinds: MathKind[];
  mathDifficulty: MathDifficulty;
  /** Length of one round in seconds: 60, 120 or 180. */
  mathSeconds: number;
  /** Correct answers that pay one minute. */
  mathPerCorrect: number;
  /** Minutes a day the maths game may credit. */
  mathMaxMinutes: number;
  /** Seconds to wait before a borrow from the third one of the day on. */
  borrowWaitSeconds: number;
  /** After the breathing pause: decide at once, or do a task first. */
  afterBreath: AfterBreath;
  /** Minutes in one visit before the gate comes again. */
  sessionMinutes: number;
  /** Ask "Warum öffnest du …?" after a finished way. */
  whyEnabled: boolean;
  /** A wrong maths answer repeats the same task instead of the next one. */
  mathRepeatWrong: boolean;
  /** How many mails one way asks for, 3 to 10. */
  mailCount: number;
  /** Which mails the card offers. */
  mailFilter: MailFilter;
  /** Which ways the gate offers; at least one stays on. */
  gateWays: GateWays;
  /** Own exercises for the manual training counter. */
  manualPresets: ManualPreset[];
  /** Daily cap for manual training minutes. */
  manualMaxMinutes: number;
  /** Sunday evening summary notification. */
  weeklySummary: boolean;
  /** Hour of the Sunday summary (0–23), default 19:00. */
  weeklySummaryHour: number;
  /** Notion Daily Plan: page URL, database URL or id. Empty = off. Never the token. */
  notionPlan: string;
  /** Database mode: the checkbox or status property that means done. */
  notionPlanDoneProp: string;
  /** Database mode: the date property; empty = look it up in the schema. */
  notionPlanDateProp: string;
  /** Minutes credited for one confirmed Notion task at the lock screen. */
  planBonus: number;
  /** Daily cap for Notion task minutes. */
  planMaxMinutes: number;
  /** Offer "Aufgabe aus Notion erledigen" under "Zeit zurückholen". */
  planWay: boolean;
  /** Own minutes per Notion task id; a missing id uses planBonus. */
  planTaskMinutes: Record<string, number>;
  /** Sounds keep playing in the background (foreground service). Default on. */
  soundsBackground: boolean;
  /** Dark (default), light, or follow the phone. */
  theme: ThemePref;
  /** Home cards in their saved order (Heute, Serie, Kacheln, Party). */
  homeOrder: HomeCardId[];
  /** Home cards the person switched off. */
  homeHidden: HomeCardId[];
  /** The small tiles on Home, at most four. */
  homeTiles: HomeTileId[];
  /** Calm mode: ring, Heute and the two big buttons only. */
  homeCalm: boolean;
}

export type ThemePref = "dark" | "light" | "system";

/** The cards on Home that can be switched off and reordered. */
export type HomeCardId = "today" | "streak" | "tiles" | "party";

/** The small tiles on Home the person can choose from. */
export type HomeTileId = "learn" | "tasks" | "sounds" | "borrow" | "stats" | "party";

/** One Vietnamese item in the Leitner system. */
export interface LearnItemProgress {
  /** 0 = never seen, 1–5 = boxes. */
  box: number;
  /** Day the next review is due, YYYY-MM-DD. */
  nextDue: string;
  seen: boolean;
  correct: number;
  wrong: number;
}

/** What happened on one learning day. */
export interface LearnDay {
  /** The day's plan was worked through. */
  done: boolean;
  correct: number;
  wrong: number;
  /** New items that were part of the plan. */
  fresh: number;
  total: number;
}

export interface LearnState {
  items: Record<string, LearnItemProgress>;
  days: Record<string, LearnDay>;
  /** Longest learning series ever reached. */
  best: number;
}

export interface DayRecord {
  date: string;
  /** Budget snapshot for that day. */
  budget: number;
  earned: number;
  used: number;
  /** Part of `used` that was borrowed (not earned). Display only. */
  borrowed: number;
  reps: Record<ActivityId, number>;
  sessions: number;
  /** Minutes spent in the party mode (display only, never debt). */
  party: number;
  /** Manual training sets of the day; their minutes are part of `earned`. */
  manual?: ManualEntry[];
}

export interface Session {
  startedAt: number;
  endsAt: number;
  minutes: number;
}

/** A deliberate window without overlays, limits or the night lock. */
export interface PartySession {
  startedAt: number;
  endsAt: number;
  /** Length of the party in minutes (120, 240 or 360). */
  minutes: number;
}

export interface AppState {
  v: 2;
  settings: Settings;
  days: Record<string, DayRecord>;
  session: Session | null;
  /** The running party, if there is one. */
  party: PartySession | null;
  /** Days on which a party was started, for the weekly limit. */
  partyLog: string[];
  /** Openings of watched apps per day, for the growing pause. */
  opens: Record<string, number>;
  /** Remembered best streak. */
  streak: { best: number };
  /** Vietnamese course progress; independent of the screen-time account. */
  learn: LearnState;
}
