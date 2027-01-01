import { Capacitor, registerPlugin } from "@capacitor/core";
import { KNOWN_APPS, type GuardApp } from "./apps";
import type { MailFilter, Settings } from "./types";
import { notionToken } from "./notionHttp";
import { planTasksForGuard, readPlanCache } from "./dailyPlan";

export interface GuardStatus {
  native: boolean;
  usageAccess: boolean;
  overlay: boolean;
  running: boolean;
  /** Battery optimisation is off for this app. */
  batteryExempt: boolean;
  /** Notifications are allowed for this app. */
  notifications: boolean;
}

export interface GuardGroupInfo {
  id: string;
  name: string;
  minutes: number;
  used: number;
  allowed: number;
  left: number;
}

/** What the guard saw on its last 2-second tick. */
export interface GuardDebug {
  running: boolean;
  foreground: string;
  foregroundLabel: string;
  groupId: string;
  groupName: string;
  used: number;
  allowed: number;
  bonus: number;
  breakEvery: number;
  overlay: string;
  updatedAt: number;
  groups: GuardGroupInfo[];
  lastBlockedPkg: string;
  lastBlockedLabel: string;
  /** The one account, as the guard computed it on its last tick. */
  limit: number;
  carry: number;
  borrowed: number;
  /** Debt from yesterday, before today's training. */
  debtStart: number;
  /** Debt still owed after today's earned minutes. */
  debtLeft: number;
  /** Minutes of yesterday's debt already paid today. */
  debtPaid: number;
  debt: number;
  totalAllowed: number;
  totalLeft: number;
  opens: number;
  pause: string;
  /** Minutes left of a running party, 0 when none is running. */
  partyMinutes: number;
  /** Consecutive days under the limit, as the guard counted them. */
  streak: number;
  streakBest: number;
  goalMet: boolean;
  /** The shared pause stage the next pause uses. */
  breathStage: number;
  /** Timestamp of the last use of a watched app. */
  breathLastEnd: number;
  /** How long the next breathing pause holds, in seconds. */
  breathNextSeconds: number;
  /** Open night or school window right now. */
  window: string;
  /** Answers from the lock-screen vocabulary that wait for the app. */
  learnQueued: number;
  /** The current step of the one gate flow. */
  gateStep: string;
  /** "Ablauf: Tor → Atmen → Warum → App · jetzt: …" */
  flow: string;
  /** True when the last text field in an overlay really took the keyboard. */
  imeAttached: boolean;
  /** Minutes in one visit before the gate comes again. */
  sessionMinutes: number;
  /** Is the why question asked after a finished way? */
  whyEnabled: boolean;
  /** Is Google connected, so the mail way may appear? */
  gmailConnected: boolean;
  /** Last German speech recognition error code or message, for the debug card. */
  voiceError: string;
  /** Is a Google client ID part of this build? */
  gmailConfigured: boolean;
  /** The connected address, empty when none. */
  gmailEmail: string;
  /** Mails one way asks for. */
  mailCount: number;
  /** Which mails the card offers. */
  mailFilter: MailFilter;
  /** How many open Daily Plan tasks the guard holds for "Zeit zurückholen". */
  planTasks: number;
  /** Is a Notion token stored in the guard. */
  planHasToken: boolean;
}

/** One app on one day, straight from the guard's statistics. */
export interface GuardAppStat {
  pkg: string;
  label: string;
  opens: number;
  resisted: number;
  used: number;
}

/** One stored reason from the question "Warum öffnest du …?". */
export interface GuardReason {
  at: number;
  group: string;
  chip: string;
  text: string;
}

export interface GuardDayStat {
  day: string;
  /** False for an empty row of the 14-day window: the day has no data. */
  recorded: boolean;
  /** Minutes earned by training. */
  earned: number;
  /** Minutes earned by learning, maths or mail. */
  earnedAlt: number;
  used: number;
  apps: GuardAppStat[];
  allowed: number;
  /** Sum of the group limits that day. */
  limit: number;
  /** Minutes carried over from yesterday. */
  carry: number;
  /** Minutes borrowed that day. */
  borrowed: number;
  /** Minutes a finished party was credited back that day. */
  partyCredit: number;
  /** Debt from yesterday that came off that day. */
  debt: number;
  /** Latest clock time a watched app was in front. */
  late: string;
  /** 1 when a watched app was used between midnight and five. */
  night: number;
  /** Minutes of party time. */
  party: number;
}

interface GmailReply {
  configured?: boolean;
  connected?: boolean;
  email?: string;
}

interface GuardApi {
  status(): Promise<GuardStatus>;
  gmailStatus(): Promise<GmailReply>;
  gmailSignIn(options: { clientId: string }): Promise<GmailReply>;
  gmailSignOut(): Promise<GmailReply>;
  gmailDiagnose(): Promise<{ ok?: boolean; steps?: GmailDiagStep[] }>;
  openUsageSettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  openBatterySettings(): Promise<void>;
  openNotificationSettings(): Promise<void>;
  openAppSettings(): Promise<void>;
  listenAvailable(): Promise<{ available?: boolean; google?: boolean; lastError?: string; lastResult?: string }>;
  listenStart(options: { language: string; maxSeconds: number; prefer: string }): Promise<{ ok?: boolean; error?: string }>;
  listenStop(): Promise<void>;
  listenPermission(): Promise<{ granted?: boolean; asked?: boolean; canAskAgain?: boolean }>;
  requestListenPermission(): Promise<{ granted?: boolean; asked?: boolean; canAskAgain?: boolean }>;
  configure(options: {
    groups: string;
    bonus: number;
    breakEvery: number;
    maxDebt: number;
    pushupRate: number;
    openPause: string;
    pauseOpenSeconds: number;
    pauseBaseSeconds: number;
    pauseStepSeconds: number;
    pauseMaxSeconds: number;
    pauseResetMinutes: number;
    pauseSkipMinutes: number;
    quietEnabled: boolean;
    quietStart: number;
    quietStartMinute: number;
    quietEnd: number;
    quietEndMinute: number;
    schoolEnabled: boolean;
    schoolStart: number;
    schoolStartMinute: number;
    schoolEnd: number;
    schoolEndMinute: number;
    intentLimit: boolean;
    reason: string;
    vocab: string;
    altBonus: number;
    learnVocab: string;
    learnOptions: string;
    learnTtsRate: number;
    learnVocabAlt: boolean;
    mathKinds: string;
    mathDifficulty: string;
    mathSeconds: number;
    mathPerCorrect: number;
    mathMaxMinutes: number;
    borrowWaitSeconds: number;
    afterBreath: string;
    sessionMinutes: number;
    whyEnabled: boolean;
    mathRepeatWrong: boolean;
    gmailClientId: string;
    mailCount: number;
    mailFilter: string;
    wayBreath: boolean;
    wayMath: boolean;
    wayVocab: boolean;
    wayMail: boolean;
    jokerEnabled: boolean;
  }): Promise<void>;
  planConfig(options: {
    token: string;
    tasks: string;
    bonus: number;
    maxMinutes: number;
    way: boolean;
  }): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  takeBorrowed(): Promise<{ minutes: number; entries?: { day: string; minutes: number }[] }>;
  takeLearnAnswers(): Promise<{ answers?: { id: string; correct: boolean }[] }>;
  borrow(options: { minutes: number }): Promise<{ ok: boolean }>;
  apps(): Promise<{ apps: { package: string; label: string }[] }>;
  debug(): Promise<GuardDebug>;
  takeOpenTab(): Promise<{ tab: string }>;
  takeSharedMedia(): Promise<SharedMedia>;
  downloadTikTokSound(options: { text: string }): Promise<SharedMedia>;
  saveSound(options: { name: string; type: string; data: string }): Promise<SavedSound>;
  soundPlay(options: {
    tracks: string;
    index: number;
    loop: boolean;
    label: string;
    repeat?: string;
  }): Promise<{ ok?: boolean }>;
  soundPause(): Promise<void>;
  soundResume(): Promise<void>;
  soundStop(): Promise<void>;
  soundNext(): Promise<void>;
  soundPrevious(): Promise<void>;
  soundSeek(options: { positionMs: number }): Promise<void>;
  soundSetRepeat(options: { repeat: string }): Promise<void>;
  soundStatus(): Promise<NativeSoundStatus>;
  soundNotificationPermission(): Promise<{ granted?: boolean }>;
  requestSoundNotificationPermission(): Promise<{ granted?: boolean }>;
  shareSound(options: { name: string; type: string; data: string }): Promise<{ ok?: boolean; path?: string; uri?: string; message?: string }>;
  planCreditState(): Promise<{ day?: string; paid?: number; cap?: number; ids?: string[] }>;
  creditPlanTask(options: { id: string; bonus: number }): Promise<{
    ok?: boolean;
    minutes?: number;
    debtMinutes?: number;
    accountMinutes?: number;
    paidToday?: number;
    cap?: number;
  }>;
  openLastBlocked(): Promise<void>;
  refresh(): Promise<void>;
  resetAccount(): Promise<void>;
  stats(): Promise<{ days: GuardDayStat[] }>;
  reasons(): Promise<{ entries: GuardReason[] }>;
  lockImage(): Promise<{ custom: boolean }>;
  pickLockImage(): Promise<{ custom: boolean }>;
  clearLockImage(): Promise<void>;
  startParty(options: { hours: number }): Promise<{ ok: boolean }>;
  stopParty(): Promise<void>;
  reasonImage(): Promise<{ custom: boolean }>;
  pickReasonImage(): Promise<{ custom: boolean }>;
  clearReasonImage(): Promise<void>;
}

/** A file or link that another app shared into the app (e.g. a TikTok video). */
export interface SharedMedia {
  /** "file" for a copied file, "link" for text only, "error" when reading failed, "none" when nothing waits. */
  kind?: string;
  /** Where the copy sits on the phone, as a normal file path. */
  path?: string;
  /** The name the sharing app gave the file. */
  name?: string;
  /** Caption or link text that came with the share, empty when none. */
  text?: string;
  message?: string;
}

const Guard = registerPlugin<GuardApi>("Guard");

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

/* ------------------------------------------------------------- gmail */

export interface GmailStatus {
  /** A client ID is part of this build. */
  configured: boolean;
  /** A Google account is connected on this phone. */
  connected: boolean;
  /** The connected address; empty when none. */
  email: string;
}

/**
 * The OAuth "Web application" client ID from the build. It is the server
 * client ID for Google's account picker; the Android client is matched by
 * Google itself through package name and SHA-1. Empty means the mail way is off.
 * The old variable name `VITE_GMAIL_CLIENT_ID` is still read as a fallback.
 */
export function gmailWebClientId(env: Record<string, string | undefined> = (import.meta.env ?? {}) as Record<string, string | undefined>): string {
  const next = env.VITE_GMAIL_WEB_CLIENT_ID;
  const old = env.VITE_GMAIL_CLIENT_ID;
  const value = typeof next === "string" && next.trim() ? next : old;
  return typeof value === "string" ? value.trim() : "";
}

/** Kept under the old name so existing callers do not change. */
export function gmailClientId(): string {
  return gmailWebClientId();
}

/**
 * True in the Android app (Google recognises it by package name and SHA-1)
 * or when the build carries a Google web client ID.
 */
export function gmailConfigured(): boolean {
  return isNativeApp() || gmailWebClientId().length > 0;
}

/** The mail way appears only with a client ID in the build and a linked account. */
export function gmailWayVisible(status: Pick<GmailStatus, "configured" | "connected">): boolean {
  return status.configured === true && status.connected === true;
}

export interface GmailDiagStep {
  key: string;
  label: string;
  ok: boolean;
  detail: string;
}

export interface GmailDiagnosis {
  ok: boolean;
  steps: GmailDiagStep[];
}

/** Step-by-step check of the Google connection; never includes a token. */
export async function gmailDiagnose(): Promise<GmailDiagnosis> {
  if (!isNativeApp()) return { ok: false, steps: [] };
  try {
    const raw = await Guard.gmailDiagnose();
    const steps = Array.isArray(raw?.steps)
      ? raw.steps.map((step) => ({
          key: `${step?.key ?? ""}`,
          label: `${step?.label ?? ""}`,
          ok: step?.ok === true,
          detail: `${step?.detail ?? ""}`,
        }))
      : [];
    return { ok: raw?.ok === true && steps.length > 0, steps };
  } catch {
    return { ok: false, steps: [] };
  }
}

const emptyGmail = (): GmailStatus => ({ configured: gmailConfigured(), connected: false, email: "" });

const readGmail = (reply: GmailReply | null | undefined): GmailStatus => ({
  configured: reply?.configured === true,
  connected: reply?.connected === true,
  email: `${reply?.email ?? ""}`.trim(),
});

export async function gmailStatus(): Promise<GmailStatus> {
  if (!isNativeApp()) return emptyGmail();
  try {
    return readGmail(await Guard.gmailStatus());
  } catch {
    return emptyGmail();
  }
}

/**
 * Google's own account picker and consent screen for the Gmail scope. Null
 * when the app runs in a browser.
 */
export async function gmailSignIn(): Promise<GmailStatus | null> {
  if (!isNativeApp()) return null;
  try {
    return readGmail(await Guard.gmailSignIn({ clientId: gmailClientId() }));
  } catch (error) {
    throw error instanceof Error ? error : new Error("Google-Anmeldung abgebrochen.");
  }
}

/** Drops the token from this phone and tells Google. */
export async function gmailSignOut(): Promise<GmailStatus> {
  if (!isNativeApp()) return emptyGmail();
  try {
    return readGmail(await Guard.gmailSignOut());
  } catch {
    return emptyGmail();
  }
}

/** A short, calm line for the settings card. */
export function gmailError(error: unknown): string {
  const text = error instanceof Error ? error.message : `${error ?? ""}`;
  if (/abgebrochen|cancel/i.test(text))
    return "Die Anmeldung wurde abgebrochen. Wenn du nicht selbst abgebrochen hast: Paketname und SHA-1 im Android-Client und deine Adresse bei den Testnutzern prüfen.";
  if (/10:|developer error/i.test(text)) return "10: Developer error – SHA-1 oder Paketname passt nicht zum Android-Client.";
  if (/12500/.test(text)) return "12500: Google-Anmeldung nicht möglich. Konto und Play-Dienste prüfen.";
  if (/403|access not configured/i.test(text)) return "403 access not configured – Gmail API aktivieren und Testnutzer prüfen.";
  if (/zustimmung|consent/i.test(text)) return "Der Gmail-Zugriff wurde nicht erlaubt.";
  return "Die Google-Anmeldung hat nicht geklappt. Versuche es noch einmal.";
}

const unavailable = (): GuardStatus => ({
  native: false,
  usageAccess: false,
  overlay: false,
  running: false,
  batteryExempt: false,
  notifications: false,
});

export async function guardStatus(): Promise<GuardStatus> {
  if (!isNativeApp()) return unavailable();
  try {
    const raw = (await Guard.status()) as Partial<GuardStatus> | null;
    return {
      native: raw?.native !== false,
      usageAccess: raw?.usageAccess === true,
      overlay: raw?.overlay === true,
      running: raw?.running === true,
      batteryExempt: raw?.batteryExempt === true,
      // Older builds do not know the two fields: do not nag about them.
      notifications: raw?.notifications !== false,
    };
  } catch {
    return unavailable();
  }
}

export async function openUsageSettings(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.openUsageSettings().catch(() => undefined);
}

export async function openOverlaySettings(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.openOverlaySettings().catch(() => undefined);
}

export async function openBatterySettings(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.openBatterySettings().catch(() => undefined);
}

export async function openNotificationSettings(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.openNotificationSettings().catch(() => undefined);
}

/** Opens this app's own Android settings page. */
export async function openAppSettings(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.openAppSettings().catch(() => undefined);
}

/* ------------------------------------------------------------- voice */

export interface MicPermissionState {
  granted: boolean;
  /** The system dialog was shown at least once. */
  asked: boolean;
  /** False after a permanent denial: only the app settings can help now. */
  canAskAgain: boolean;
}

const readMic = (raw: { granted?: boolean; asked?: boolean; canAskAgain?: boolean } | null | undefined): MicPermissionState => ({
  granted: raw?.granted === true,
  asked: raw?.asked === true,
  canAskAgain: raw?.granted === true || raw?.canAskAgain !== false,
});

export async function micPermission(): Promise<MicPermissionState> {
  if (!isNativeApp()) return { granted: false, asked: false, canAskAgain: false };
  try {
    return readMic(await Guard.listenPermission());
  } catch {
    return { granted: false, asked: false, canAskAgain: true };
  }
}

export async function requestMicPermission(): Promise<MicPermissionState> {
  if (!isNativeApp()) return { granted: false, asked: false, canAskAgain: false };
  try {
    return readMic(await Guard.requestListenPermission());
  } catch {
    return { granted: false, asked: true, canAskAgain: true };
  }
}

export async function voiceAvailable(): Promise<{ available: boolean; google: boolean; lastError: string }> {
  if (!isNativeApp()) return { available: false, google: false, lastError: "" };
  try {
    const raw = await Guard.listenAvailable();
    return {
      available: raw?.available === true,
      google: raw?.google === true,
      lastError: `${raw?.lastError ?? ""}`,
    };
  } catch {
    return { available: false, google: false, lastError: "" };
  }
}

export async function listenStartNative(options: {
  language: string;
  maxSeconds: number;
  prefer: string;
}): Promise<{ ok: boolean; error: string }> {
  if (!isNativeApp()) return { ok: false, error: "Spracherkennung gibt es nur in der App." };
  try {
    const raw = await Guard.listenStart(options);
    return { ok: raw?.ok !== false, error: `${raw?.error ?? ""}` };
  } catch {
    return { ok: false, error: "Spracherkennung hat nicht geklappt" };
  }
}

export async function listenStopNative(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.listenStop().catch(() => undefined);
}

/** Listens to a native event from the guard plugin. */
export async function addGuardListener(
  event: string,
  handler: (data: Record<string, unknown>) => void,
): Promise<{ remove: () => void }> {
  const api = Guard as unknown as {
    addListener?: (name: string, fn: (data: Record<string, unknown>) => void) => Promise<{ remove: () => Promise<void> | void }>;
  };
  if (!isNativeApp() || typeof api.addListener !== "function") return { remove: () => undefined };
  try {
    const handle = await api.addListener(event, handler);
    return {
      remove: () => {
        try {
          void handle?.remove?.();
        } catch {
          // already removed
        }
      },
    };
  } catch {
    return { remove: () => undefined };
  }
}

/** The apps that can actually be launched on this phone, or a known list in a browser. */
export async function listGuardApps(): Promise<GuardApp[]> {
  if (!isNativeApp()) return KNOWN_APPS;
  try {
    const result = await Guard.apps();
    const apps = (result.apps ?? [])
      .filter((app) => app?.package && app.package !== "app.socialmediakiller")
      .map((app) => ({ pkg: app.package, label: app.label || app.package }));
    if (apps.length === 0) return KNOWN_APPS;
    const known = new Map(KNOWN_APPS.map((app) => [app.pkg, app.label]));
    return apps
      .map((app) => ({ pkg: app.pkg, label: known.get(app.pkg) ?? app.label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  } catch {
    return KNOWN_APPS;
  }
}

/**
 * Hands the guard the groups it should watch, today's earned minutes and the
 * ledger's carry (negative = debt from yesterday). The guard measures real
 * foreground time itself and only covers apps that belong to a group.
 */
/**
 * Hands the guard the groups, today's earned minutes and all pause settings.
 * The account itself lives in the guard now: it adds the group limits, the
 * earned minutes, yesterday's carry and today's borrows, subtracts debt and
 * used time, and the web UI only displays what it reports.
 */
export async function configureGuard(
  settings: Settings,
  bonusMinutes: number,
  learn: { due: { id: string; vi: string; deutsch: string }[]; options: string[] } = { due: [], options: [] },
): Promise<void> {
  if (!isNativeApp()) return;
  const payload = settings.groups.map((group) => ({
    id: group.id,
    name: group.name,
    minutes: Math.max(0, Math.round(group.minutes)),
    packages: group.packages,
  }));
  await Guard.configure({
    groups: JSON.stringify(payload),
    bonus: Math.max(0, Math.round(bonusMinutes)),
    breakEvery: Math.max(0, Math.round(settings.breakEvery)),
    maxDebt: Math.max(0, Math.round(settings.maxDebt)),
    pushupRate: Math.max(1, Math.round(settings.perRep.pushup)),
    openPause: settings.openPause,
    pauseOpenSeconds: Math.min(15, Math.max(3, Math.round(settings.pauseOpenSeconds))),
    pauseBaseSeconds: Math.min(60, Math.max(5, Math.round(settings.pauseBaseSeconds))),
    pauseStepSeconds: Math.min(15, Math.max(0, Math.round(settings.pauseStepSeconds))),
    pauseMaxSeconds: Math.min(90, Math.max(15, Math.round(settings.pauseMaxSeconds))),
    pauseResetMinutes: Math.min(240, Math.max(15, Math.round(settings.pauseResetMinutes))),
    pauseSkipMinutes: Math.max(0, Math.round(settings.pauseSkipMinutes)),
    quietEnabled: settings.quietEnabled,
    quietStart: Math.round(settings.quietStart),
    quietStartMinute: Math.round(settings.quietStartMinute),
    quietEnd: Math.round(settings.quietEnd),
    quietEndMinute: Math.round(settings.quietEndMinute),
    schoolEnabled: settings.schoolEnabled,
    schoolStart: Math.round(settings.schoolStart),
    schoolStartMinute: Math.round(settings.schoolStartMinute),
    schoolEnd: Math.round(settings.schoolEnd),
    schoolEndMinute: Math.round(settings.schoolEndMinute),
    intentLimit: settings.intentLimit,
    reason: settings.reason.slice(0, 120),
    vocab: JSON.stringify(settings.vocab.slice(0, 5)),
    altBonus: Math.max(0, Math.round(settings.altBonus)),
    // The gate way asks three due words whenever the course is on; the lock
    // screen still checks `learnVocabAlt` itself before using them.
    learnVocab: JSON.stringify(learn.due.slice(0, 3)),
    learnOptions: JSON.stringify(learn.options.slice(0, 12)),
    learnTtsRate: settings.learnTtsRate,
    learnVocabAlt: settings.learnVocabAlt,
    mathKinds: JSON.stringify(settings.mathKinds),
    mathDifficulty: settings.mathDifficulty,
    mathSeconds: settings.mathSeconds,
    mathPerCorrect: settings.mathPerCorrect,
    mathMaxMinutes: settings.mathMaxMinutes,
    borrowWaitSeconds: settings.borrowWaitSeconds,
    afterBreath: settings.afterBreath,
    sessionMinutes: Math.max(1, Math.min(120, Math.round(settings.sessionMinutes))),
    whyEnabled: settings.whyEnabled,
    mathRepeatWrong: settings.mathRepeatWrong,
    gmailClientId: gmailClientId(),
    mailCount: Math.max(3, Math.min(10, Math.round(settings.mailCount))),
    mailFilter: settings.mailFilter,
    wayBreath: settings.gateWays.breath,
    wayMath: settings.gateWays.math,
    wayVocab: settings.gateWays.vocab,
    wayMail: settings.gateWays.mail,
    jokerEnabled: settings.jokerEnabled,
  }).catch(() => undefined);
}

/**
 * Hands the guard the cached Daily Plan: open tasks, the Notion token (stored
 * on the device only, never logged) and the credit settings. The guard shows
 * "Aufgabe aus Notion erledigen" under "Zeit zurückholen" and pays only
 * after Notion confirmed the tick.
 */
export async function syncPlanToGuard(
  settings: Pick<Settings, "planBonus" | "planMaxMinutes" | "planWay" | "planTaskMinutes">,
): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.planConfig({
    token: notionToken(),
    tasks: JSON.stringify(planTasksForGuard(readPlanCache(), settings.planTaskMinutes)),
    bonus: Math.max(0, Math.min(15, Math.round(settings.planBonus))),
    maxMinutes: Math.max(0, Math.min(60, Math.round(settings.planMaxMinutes))),
    way: settings.planWay !== false,
  }).catch(() => undefined);
}

/** Make the guard re-evaluate right away instead of waiting for its tick. */
export async function refreshGuard(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.refresh().catch(() => undefined);
}

/** Drop the old test debt and every borrow counter (the one-time reset). */
export async function resetGuardAccount(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.resetAccount().catch(() => undefined);
  await refreshGuard();
}

/** Openings, resisted opens and used minutes per app for the last days. */
export async function guardStats(): Promise<GuardDayStat[]> {
  if (!isNativeApp()) return [];
  try {
    const raw = (await Guard.stats()) as { days?: GuardDayStat[] } | null;
    const days = Array.isArray(raw?.days) ? raw.days : [];
    return days.map((day) => ({
      day: `${day?.day ?? ""}`,
      recorded: day?.recorded !== false,
      earned: num(day?.earned),
      earnedAlt: num(day?.earnedAlt),
      used: num(day?.used),
      apps: Array.isArray(day?.apps)
        ? day.apps.map((app) => ({
            pkg: `${app?.pkg ?? ""}`,
            label: `${app?.label ?? ""}`,
            opens: num(app?.opens),
            resisted: num(app?.resisted),
            used: num(app?.used),
          }))
        : [],
      allowed: num(day?.allowed),
      limit: num(day?.limit),
      carry: num(day?.carry),
      borrowed: num(day?.borrowed),
      partyCredit: num(day?.partyCredit),
      debt: num(day?.debt),
      late: `${day?.late ?? ""}`,
      night: num(day?.night),
      party: num(day?.party),
    }));
  } catch {
    return [];
  }
}

/**
 * The stored reasons, oldest first. The guard keeps at most 200 entries and
 * cuts each text to 140 characters; the app only reads them.
 */
export async function guardReasons(): Promise<GuardReason[]> {
  if (!isNativeApp()) return [];
  try {
    const raw = (await Guard.reasons()) as { entries?: GuardReason[] } | null;
    const rows = Array.isArray(raw?.entries) ? raw.entries : [];
    return rows
      .map((entry) => ({
        at: num(entry?.at),
        group: `${entry?.group ?? ""}`,
        chip: `${entry?.chip ?? ""}`,
        text: `${entry?.text ?? ""}`,
      }))
      .filter((entry) => entry.at > 0 && (entry.chip || entry.text));
  } catch {
    return [];
  }
}

export async function startGuard(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.start().catch(() => undefined);
}

export async function stopGuard(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.stop().catch(() => undefined);
}

/**
 * Minutes borrowed on the lock screen, with the day they were borrowed, so
 * the ledger can book them where they belong.
 */
export async function takeBorrowedMinutes(): Promise<{ day: string; minutes: number }[]> {
  if (!isNativeApp()) return [];
  try {
    const result = await Guard.takeBorrowed();
    const entries = Array.isArray(result?.entries) ? result.entries : [];
    const rows = entries
      .map((entry) => ({
        day: `${entry?.day ?? ""}`,
        minutes: Math.max(0, Math.round(Number(entry?.minutes ?? 0))),
      }))
      .filter((entry) => entry.minutes > 0);
    if (rows.length > 0) return rows;
    const legacy = Math.max(0, Math.round(result?.minutes ?? 0));
    return legacy > 0 ? [{ day: "", minutes: legacy }] : [];
  } catch {
    return [];
  }
}

/**
 * Answers given on the lock-screen vocabulary card. The guard only queues
 * them; the Leitner boxes are graded in one place, by the app.
 */
export async function takeLearnAnswers(): Promise<{ id: string; correct: boolean }[]> {
  if (!isNativeApp()) return [];
  try {
    const result = await Guard.takeLearnAnswers();
    const rows = Array.isArray(result?.answers) ? result.answers : [];
    return rows
      .map((row) => ({ id: `${row?.id ?? ""}`.trim(), correct: row?.correct === true }))
      .filter((row) => row.id.length > 0);
  } catch {
    return [];
  }
}

/** Borrow 15 minutes straight from the home screen of the Android app. */export async function borrowMinutes(minutes = 15): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const result = await Guard.borrow({ minutes });
    return Boolean(result?.ok);
  } catch {
    return false;
  }
}

const num = (value: unknown): number =>
  typeof value === "number" && Number.isFinite(value) ? Math.round(value) : 0;

/** The guard's last view of the phone: foreground app, counted minutes, overlay. */
export async function guardDebug(): Promise<GuardDebug | null> {
  if (!isNativeApp()) return null;
  try {
    const raw = (await Guard.debug()) as Partial<GuardDebug> | null;
    if (!raw) return null;
    const groups = Array.isArray(raw.groups)
      ? raw.groups.map((group) => ({
          id: `${group?.id ?? ""}`,
          name: `${group?.name ?? "Apps"}`,
          minutes: num(group?.minutes),
          used: num(group?.used),
          allowed: num(group?.allowed),
          left: num(group?.left),
        }))
      : [];
    return {
      running: Boolean(raw.running),
      foreground: `${raw.foreground ?? ""}`,
      foregroundLabel: `${raw.foregroundLabel ?? ""}`,
      groupId: `${raw.groupId ?? ""}`,
      groupName: `${raw.groupName ?? ""}`,
      used: num(raw.used),
      allowed: num(raw.allowed),
      bonus: num(raw.bonus),
      breakEvery: num(raw.breakEvery),
      overlay: `${raw.overlay ?? ""}`,
      updatedAt: num(raw.updatedAt),
      groups,
      lastBlockedPkg: `${raw.lastBlockedPkg ?? ""}`,
      lastBlockedLabel: `${raw.lastBlockedLabel ?? ""}`,
      limit: num(raw.limit),
      carry: num(raw.carry),
      borrowed: num(raw.borrowed),
      debtStart: num(raw.debtStart ?? raw.debt),
      debtLeft: num(raw.debtLeft ?? raw.debt),
      debtPaid: num(raw.debtPaid ?? 0),
      debt: num(raw.debt),
      totalAllowed: num(raw.totalAllowed),
      totalLeft: num(raw.totalLeft),
      opens: num(raw.opens),
      pause: `${raw.pause ?? ""}`,
      partyMinutes: num(raw.partyMinutes),
      streak: num(raw.streak),
      streakBest: num(raw.streakBest),
      goalMet: Boolean(raw.goalMet),
      breathStage: num(raw.breathStage),
      breathLastEnd: num(raw.breathLastEnd),
      breathNextSeconds: num(raw.breathNextSeconds),
      window: `${raw.window ?? ""}`,
      learnQueued: num(raw.learnQueued),
      gateStep: `${raw.gateStep ?? ""}`,
      flow: `${raw.flow ?? ""}`,
      imeAttached: raw.imeAttached === true,
      sessionMinutes: num(raw.sessionMinutes ?? 10),
      whyEnabled: raw.whyEnabled !== false,
      gmailConnected: Boolean(raw.gmailConnected),
      gmailConfigured: Boolean(raw.gmailConfigured),
      gmailEmail: `${raw.gmailEmail ?? ""}`,
      mailCount: num(raw.mailCount ?? 5),
      mailFilter:
        raw.mailFilter === "promotions" || raw.mailFilter === "old30" ? raw.mailFilter : "inbox",
      planTasks: num(raw.planTasks),
      planHasToken: raw.planHasToken === true,
      voiceError: `${raw.voiceError ?? ""}`,
    };
  } catch {
    return null;
  }
}

/** "Train now" on the lock screen asked for the training tab. */
export async function takeOpenTab(): Promise<string> {
  if (!isNativeApp()) return "";
  try {
    const result = await Guard.takeOpenTab();
    return `${result?.tab ?? ""}`;
  } catch {
    return "";
  }
}

/** The share waiting for the app; waits a moment while the phone copies the file. */
export async function takeSharedMedia(): Promise<SharedMedia> {
  if (!isNativeApp()) return { kind: "none" };
  try {
    const result = await Guard.takeSharedMedia();
    return result && typeof result === "object" ? result : { kind: "none" };
  } catch {
    return { kind: "none" };
  }
}

/** Downloads the sound of a shared TikTok link onto the phone. */
export async function downloadTikTokSound(text: string): Promise<SharedMedia> {
  if (!isNativeApp()) return { kind: "error", message: "Das geht nur in der Android-App." };
  try {
    const result = await Guard.downloadTikTokSound({ text });
    return result && typeof result === "object" ? result : { kind: "error" };
  } catch {
    return { kind: "error", message: "Der TikTok-Sound ließ sich nicht laden." };
  }
}

/** Where a sound landed after it was saved as a file. */
export interface SavedSound {
  ok?: boolean;
  /** The place on the phone, e.g. "Download/Social Media Killer/Regen.mp3". */
  path?: string;
  message?: string;
}

/** One sound as the native background player needs it. */
export interface NativeSoundTrack {
  id: string;
  name: string;
  /** MIME type, e.g. audio/mpeg. */
  type: string;
  /** The whole file as base64. */
  data: string;
  startMs: number;
  endMs: number;
}

/** What the native background player reports right now. */
export interface NativeSoundStatus {
  active: boolean;
  paused: boolean;
  /** Position of the running track in the queue it was given. */
  index: number;
  positionMs: number;
  title: string;
  label: string;
  loop: boolean;
}

/** Plays one sound or a collection in the phone's background player. */
export async function nativeSoundPlay(
  tracks: NativeSoundTrack[],
  index: number,
  loop: boolean,
  label: string,
  repeat: "off" | "one" | "all" = "off",
): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const result = await Guard.soundPlay({ tracks: JSON.stringify(tracks), index, loop, label, repeat });
    return result?.ok !== false;
  } catch {
    return false;
  }
}

export async function nativeSoundPause(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.soundPause().catch(() => undefined);
}

export async function nativeSoundResume(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.soundResume().catch(() => undefined);
}

export async function nativeSoundStop(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.soundStop().catch(() => undefined);
}

export async function nativeSoundNext(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.soundNext().catch(() => undefined);
}

export async function nativeSoundPrevious(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.soundPrevious().catch(() => undefined);
}

export async function nativeSoundSeek(positionMs: number): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.soundSeek({ positionMs: Math.max(0, Math.round(positionMs)) }).catch(() => undefined);
}

export async function nativeSoundSetRepeat(repeat: string): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.soundSetRepeat({ repeat }).catch(() => undefined);
}

export async function nativeSoundNotificationPermission(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    return (await Guard.soundNotificationPermission())?.granted === true;
  } catch {
    return true;
  }
}

export async function requestNativeSoundNotificationPermission(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    return (await Guard.requestSoundNotificationPermission())?.granted === true;
  } catch {
    return false;
  }
}

/** Opens Android's share sheet with a FileProvider URI for this sound. */
export async function shareSoundToPhone(
  name: string,
  type: string,
  blob: Blob,
): Promise<{ ok: boolean; message?: string }> {
  if (!isNativeApp()) return { ok: false, message: "Das geht nur in der Android-App." };
  try {
    const data = await blobToBase64(blob);
    const result = await Guard.shareSound({ name, type, data });
    return result?.ok === true
      ? { ok: true }
      : { ok: false, message: result?.message || "Teilen hat nicht geklappt." };
  } catch {
    return { ok: false, message: "Teilen hat nicht geklappt." };
  }
}

export async function nativeSoundStatus(): Promise<NativeSoundStatus | null> {
  if (!isNativeApp()) return null;
  try {
    const raw = (await Guard.soundStatus()) as Partial<NativeSoundStatus> | null;
    if (!raw || typeof raw !== "object") return null;
    return {
      active: raw.active === true,
      paused: raw.paused === true,
      index: typeof raw.index === "number" ? Math.round(raw.index) : 0,
      positionMs: typeof raw.positionMs === "number" ? Math.max(0, Math.round(raw.positionMs)) : 0,
      title: `${raw.title ?? ""}`,
      label: `${raw.label ?? ""}`,
      loop: raw.loop === true,
    };
  } catch {
    return null;
  }
}

export function blobToBase64(blob: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => {
      const text = typeof reader.result === "string" ? reader.result : "";
      const comma = text.indexOf(",");
      if (comma < 0) reject(new Error("read"));
      else resolve(text.slice(comma + 1));
    };
    reader.onerror = () => reject(new Error("read"));
    reader.readAsDataURL(blob);
  });
}

/** Answer of one task credit: minutes, and how they split between debt and free time. */
export interface PlanCreditResult {
  ok: boolean;
  minutes: number;
  debtMinutes: number;
  accountMinutes: number;
  paidToday: number;
  cap: number;
}

const creditNumber = (value: unknown): number => {
  const number = Number(value ?? 0);
  return Number.isFinite(number) ? Math.max(0, Math.round(number)) : 0;
};

/**
 * Credits a Daily Plan task in the guard after Notion confirmed the tick in
 * the app. Reports the minutes and where they went. On failure ok is false,
 * so the app can retry only the credit (idempotent per task id).
 */
export async function creditPlanTaskInGuardResult(id: string, bonus: number): Promise<PlanCreditResult> {
  const failed: PlanCreditResult = {
    ok: false,
    minutes: 0,
    debtMinutes: 0,
    accountMinutes: 0,
    paidToday: 0,
    cap: 0,
  };
  if (!isNativeApp()) return failed;
  try {
    const result = await Guard.creditPlanTask({
      id,
      bonus: Math.max(0, Math.min(30, Math.round(bonus))),
    });
    if (!result || result.ok === false) return failed;
    const minutes = creditNumber(result.minutes);
    const debtMinutes = Math.min(minutes, creditNumber(result.debtMinutes));
    const accountMinutes =
      typeof result.accountMinutes === "number" && Number.isFinite(result.accountMinutes)
        ? Math.max(0, Math.round(result.accountMinutes))
        : Math.max(0, minutes - debtMinutes);
    return {
      ok: true,
      minutes,
      debtMinutes,
      accountMinutes,
      paidToday: creditNumber(result.paidToday),
      cap: creditNumber(result.cap),
    };
  } catch {
    return failed;
  }
}

export async function creditPlanTaskInGuard(id: string, bonus: number): Promise<number> {
  const result = await creditPlanTaskInGuardResult(id, bonus);
  return result.ok ? result.minutes : 0;
}

/** Today's plan credit state from the guard, or null in a browser or on error. */
export async function planCreditStateInGuard(): Promise<{
  day: string;
  paid: number;
  cap: number;
  ids: string[];
} | null> {
  if (!isNativeApp()) return null;
  try {
    const raw = await Guard.planCreditState();
    if (!raw || typeof raw !== "object") return null;
    return {
      day: `${raw.day ?? ""}`,
      paid: creditNumber(raw.paid),
      cap: creditNumber(raw.cap),
      ids: Array.isArray(raw.ids) ? raw.ids.map((value) => `${value ?? ""}`).filter(Boolean) : [],
    };
  } catch {
    return null;
  }
}

/** Saves a sound as a file: in the phone's Download folder, or as a browser download. */
export async function saveSoundToPhone(name: string, type: string, blob: Blob): Promise<SavedSound> {
  if (!isNativeApp()) {
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = name;
    document.body.appendChild(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 10000);
    return { ok: true, path: name };
  }
  try {
    const data = await blobToBase64(blob);
    const result = await Guard.saveSound({ name, type, data });
    return result && typeof result === "object" ? result : { ok: false, message: "Speichern hat nicht geklappt." };
  } catch {
    return { ok: false, message: "Speichern hat nicht geklappt." };
  }
}

/** A link the web view may read a file on the phone from (Capacitor's file link). */
export function sharedFileUrl(path: string): string {
  return Capacitor.convertFileSrc(path);
}

/** Opens the app that was covered last, so training ends where the scroll stopped. */
export async function openLastBlockedApp(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.openLastBlocked().catch(() => undefined);
}

export async function hasCustomLockImage(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    return Boolean((await Guard.lockImage())?.custom);
  } catch {
    return false;
  }
}

/** Opens the gallery; the native side scales the picture down and stores it. */
export async function pickLockImage(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    return Boolean((await Guard.pickLockImage())?.custom);
  } catch {
    return false;
  }
}

export async function clearLockImage(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.clearLockImage().catch(() => undefined);
}

/** Start a party on the phone: no overlay, no lock, a neutral notification. */
export async function startPartyMode(hours: number): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    const result = await Guard.startParty({ hours: Math.max(1, Math.round(hours)) });
    return Boolean(result?.ok);
  } catch {
    return false;
  }
}

/** End a party early; the guard credits its minutes back. */
export async function stopPartyMode(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.stopParty().catch(() => undefined);
}

/** Is there a picture for the why sentence? */
export async function hasReasonImage(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    return Boolean((await Guard.reasonImage())?.custom);
  } catch {
    return false;
  }
}

export async function pickReasonImage(): Promise<boolean> {
  if (!isNativeApp()) return false;
  try {
    return Boolean((await Guard.pickReasonImage())?.custom);
  } catch {
    return false;
  }
}

export async function clearReasonImage(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.clearReasonImage().catch(() => undefined);
}
