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

export function groupsSummary(groups: AppGroup[]): string {
  const minutes = groups.reduce((sum, group) => sum + Math.max(0, Math.round(group.minutes)), 0);
  return `${groups.length} ${groups.length === 1 ? "Gruppe" : "Gruppen"} · ${minutes} Min`;
}

export function pauseSummary(settings: Settings): string {
  const breath = settings.breakEvery === 0 ? "Atem aus" : `Atem alle ${settings.breakEvery} Min`;
  const hold = settings.pauseGrow
    ? `wächst bis ${settings.pauseGrowMax} Sek`
    : `${settings.pauseSeconds} Sek`;
  return `${PAUSE_LABELS[settings.openPause]} · ${hold} · ${breath}`;
}

export function trainingSummary(settings: Settings): string {
  return `${settings.perRep.pushup} Min pro Liegestütz · ${DEPTH_LABELS[settings.pushupDepth]}`;
}

export function limitsSummary(settings: Settings): string {
  const quiet = settings.quietEnabled
    ? `Nacht ${hour(settings.quietStart)}–${hour(settings.quietEnd)}`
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
