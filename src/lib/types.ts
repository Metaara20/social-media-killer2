export type ActivityId = "pushup" | "squat" | "pullup";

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
    label: "Push-ups",
    plural: "push-ups",
    emoji: "💪",
    frameHint: "Phone on the floor in front of you, propped up. Stay facing it — no lying sideways needed.",
  },
  {
    id: "squat",
    label: "Squats",
    plural: "squats",
    emoji: "🦵",
    frameHint: "Phone propped up in front of you, about 2 m away. Head to feet in the shot.",
  },
  {
    id: "pullup",
    label: "Pull-ups",
    plural: "pull-ups",
    emoji: "🏋️",
    frameHint: "Phone in front of the bar. Hands and shoulders in the shot.",
  },
];

export interface Settings {
  /** Minutes you get every day for free. */
  budget: number;
  /** Minutes earned per rep, per exercise. */
  perRep: Record<ActivityId, number>;
  /** How far into the negative (borrowed minutes) you may go. */
  maxDebt: number;
  /** Breathe-reminder interval in minutes during a session. 0 = off. */
  breakEvery: number;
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
