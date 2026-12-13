import type { AppGroup, OpenPauseType, PushupDepth, Settings } from "./types";

/** The short line under each entry of the settings list. */
export const PAUSE_LABELS: Record<OpenPauseType, string> = {
  off: "Aus",
  breath: "Atmen",
  mirror: "Spiegel",
  intent: "Absicht",
  task: "Aufgabe",
};

export const DEPTH_LABELS: Record<PushupDepth, string> = {
  easy: "leicht",
  normal: "normal",
  strict: "streng",
};

const hour = (value: number): string => `${Math.round(value)}`.padStart(2, "0");

/** 23:00, 7:30 — the clock lines in the settings summaries. */
export function clock(value: number, minute = 0): string {
  const minutes = `${Math.max(0, Math.min(59, Math.round(minute)))}`.padStart(2, "0");
  return `${hour(value)}:${minutes}`;
}

export function groupsSummary(groups: AppGroup[]): string {
  const minutes = groups.reduce((sum, group) => sum + Math.max(0, Math.round(group.minutes)), 0);
  return `${groups.length} ${groups.length === 1 ? "Gruppe" : "Gruppen"} · ${minutes} Min`;
}

export function pauseSummary(settings: Settings): string {
  const gate = settings.openPause === "off" ? "Tor aus" : `Tor nach ${settings.sessionMinutes} Min`;
  const breath = settings.breakEvery === 0 ? "Atem aus" : `Atem alle ${settings.breakEvery} Min`;
  return `${gate} · ${settings.pauseBaseSeconds}–${settings.pauseMaxSeconds} Sek · ${breath}`;
}

export function trainingSummary(settings: Settings): string {
  return `${settings.perRep.pushup} Min pro Liegestütz · ${DEPTH_LABELS[settings.pushupDepth]}`;
}

export function limitsSummary(settings: Settings): string {
  const quiet = settings.quietEnabled
    ? `Nacht ${clock(settings.quietStart, settings.quietStartMinute)}–${clock(settings.quietEnd, settings.quietEndMinute)}`
    : "ohne Nachtsperre";
  return `bis ${settings.maxDebt} Min Schulden · ${quiet}`;
}

export function partySummary(settings: Settings): string {
  return settings.partyMaxPerWeek > 0 ? `${settings.partyMaxPerWeek}× pro Woche` : "aus";
}

export function goalsSummary(settings: Settings): string {
  const goal = settings.goalEnabled ? "Serie an" : "Serie aus";
  return `Schnitt ${settings.baselineMinutes} Min/Tag · ${goal}`;
}

export function gateSummary(settings: Settings): string {
  if (settings.openPause === "off") return "Tor aus · Warum aus";
  const why = settings.whyEnabled ? "Warum an" : "Warum aus";
  return `Tor nach ${settings.sessionMinutes} Min · ${why}`;
}

export function mathSummary(settings: Settings): string {
  const minutes = Math.max(1, Math.round(settings.mathSeconds / 60));
  return `${minutes} Min · ${settings.mathKinds.length} Arten · bis ${settings.mathMaxMinutes} Min/Tag`;
}

export function learnSummary(settings: Settings): string {
  if (!settings.learnEnabled) return "aus";
  return `${settings.learnNewPerDay} neue/Tag · ${hour(settings.learnReminderHour)}:00`;
}

export function accountSummary(
  settings: Settings,
  guard: { running: boolean } | null,
  native: boolean,
): string {
  const state = native ? (guard?.running ? "Wächter läuft" : "Wächter aus") : "nur Vorschau";
  return `${state} · ${settings.pin ? "PIN aktiv" : "ohne PIN"}`;
}
