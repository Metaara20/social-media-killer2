export type ActivityId = "pushup" | "squat" | "pullup";

/** How far a push-up has to go before it counts. */
export type PushupDepth = "easy" | "normal" | "strict";

/** What covers the screen for a moment when a watched app opens. */
export type OpenPauseType = "off" | "breath" | "mirror" | "intent" | "task";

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
  /** Seconds the opening breath (and the mirror) stays on screen. */
  pauseSeconds: number;
  /** Coming back inside this many minutes skips the opening pause. */
  pauseSkipMinutes: number;
  /** Quiet hours: watched apps are locked for the whole window. */
  quietEnabled: boolean;
  quietStart: number;
  quietEnd: number;
  /** School window, locked as well (e.g. 8-14). */
  schoolEnabled: boolean;
  schoolStart: number;
  schoolEnd: number;
  /** Native only: allow the hidden "+1" counter. Off by default. */
  manualCount: boolean;
  /** Hash of the optional PIN that guards limits, apps and the lock. */
  pin: string;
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
}

export interface Session {
  startedAt: number;
  endsAt: number;
  minutes: number;
}

export interface AppState {
  v: 2;
  settings: Settings;
  days: Record<string, DayRecord>;
  session: Session | null;
}
