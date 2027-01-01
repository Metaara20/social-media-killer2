/**
 * Vietnamese speech output and the optional pronunciation check.
 *
 * Both are best-effort: a phone without a Vietnamese TTS voice still shows
 * the text, and a missing microphone permission simply skips the practice.
 * Nothing here ever blocks a lesson or shows a red error.
 */

import { Capacitor } from "@capacitor/core";
import { SPOKEN_MATCH, normalizeVi, similarity } from "./learn";
import {
  addGuardListener,
  listenStartNative,
  listenStopNative,
  micPermission,
  voiceAvailable,
} from "./guard";

const VI = "vi-VN";

/**
 * How close a spoken word has to be: four of five letters, tone marks aside.
 * The number lives in learn.ts next to the comparison itself, so the quiz and
 * the microphone can never disagree.
 */
export const SPOKEN_THRESHOLD = SPOKEN_MATCH;

/**
 * 0…1, tone marks, case, đ and punctuation ignored. Delegates to the one
 * implementation in learn.ts: a second copy would drift from the quiz.
 */
export function spokenSimilarity(expected: string, heard: string): number {
  return similarity(expected, heard);
}

/** True when a recording counts as the word. */
export function spokenClose(expected: string, heard: string): boolean {
  return spokenSimilarity(expected, heard) >= SPOKEN_THRESHOLD;
}

export function isNativePlatform(): boolean {
  return Capacitor.isNativePlatform();
}

function webVoices(): SpeechSynthesisVoice[] {
  if (typeof window === "undefined" || !window.speechSynthesis) return [];
  try {
    return window.speechSynthesis.getVoices();
  } catch {
    return [];
  }
}

export function hasWebVietnameseVoice(): boolean {
  return webVoices().some((voice) => voice.lang?.toLowerCase().startsWith("vi"));
}

/**
 * True when a Vietnamese voice is very likely there. On a native build the
 * check asks the TTS engine; if it cannot answer we assume yes and let
 * `speak` fail quietly instead of warning about something we do not know.
 */
export async function hasVietnameseVoice(): Promise<boolean> {
  if (!isNativePlatform()) return hasWebVietnameseVoice();
  try {
    const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
    const result = await TextToSpeech.getSupportedLanguages();
    const languages = Array.isArray(result?.languages) ? result.languages : [];
    return languages.some((lang) => `${lang}`.toLowerCase().startsWith("vi"));
  } catch {
    return true;
  }
}

/** Reads Vietnamese aloud. Returns false when no engine could do it. */
export async function speak(text: string, rate = 0.8): Promise<boolean> {
  const clean = text.trim();
  if (!clean) return false;
  const speed = Math.min(1.2, Math.max(0.4, Number.isFinite(rate) ? rate : 0.8));

  if (isNativePlatform()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      await TextToSpeech.stop();
      await TextToSpeech.speak({
        text: clean,
        lang: VI,
        rate: speed,
        pitch: 1,
        volume: 1,
        category: "ambient",
      });
      return true;
    } catch {
      return false;
    }
  }

  try {
    const synth = window.speechSynthesis;
    if (!synth || typeof SpeechSynthesisUtterance === "undefined") return false;
    synth.cancel();
    const utterance = new SpeechSynthesisUtterance(clean);
    utterance.lang = VI;
    utterance.rate = speed;
    const voice = webVoices().find((entry) => entry.lang?.toLowerCase().startsWith("vi"));
    if (voice) utterance.voice = voice;
    synth.speak(utterance);
    return true;
  } catch {
    return false;
  }
}

export async function stopSpeaking(): Promise<void> {
  if (isNativePlatform()) {
    try {
      const { TextToSpeech } = await import("@capacitor-community/text-to-speech");
      await TextToSpeech.stop();
    } catch {
      // nothing to stop
    }
    return;
  }
  try {
    window.speechSynthesis?.cancel();
  } catch {
    // nothing to stop
  }
}

/* ------------------------------------------------------------- listen */

/** German reasons for the recognizer errors, keyed by plain names. */
export const LISTEN_ERROR_REASONS: Record<string, string> = {
  network: "Kein Internet für die Spracherkennung",
  no_match: "Nichts verstanden",
  speech_timeout: "Nichts gehört",
  audio: "Mikrofon nicht verfügbar",
  permissions: "Mikrofon-Berechtigung fehlt",
  busy: "Erkennung ist noch beschäftigt",
  language: "Vietnamesisch fehlt bei der Spracherkennung",
  unavailable: "Spracherkennung ist auf diesem Gerät nicht verfügbar",
  unknown: "Spracherkennung hat nicht geklappt",
};

/** Android SpeechRecognizer error codes, as strings the app can show. */
const ERROR_CODE_NAMES: Record<number, string> = {
  1: "network", // ERROR_NETWORK_TIMEOUT
  2: "network", // ERROR_NETWORK
  3: "audio", // ERROR_AUDIO
  4: "unknown", // ERROR_SERVER
  5: "unknown", // ERROR_CLIENT
  6: "speech_timeout", // ERROR_SPEECH_TIMEOUT
  7: "no_match", // ERROR_NO_MATCH
  8: "busy", // ERROR_RECOGNIZER_BUSY
  9: "permissions", // ERROR_INSUFFICIENT_PERMISSIONS
  10: "unknown", // ERROR_TOO_MANY_REQUESTS
  11: "network", // ERROR_SERVER_DISCONNECTED
  12: "language", // ERROR_LANGUAGE_NOT_SUPPORTED
  13: "language", // ERROR_LANGUAGE_UNAVAILABLE
  14: "language", // ERROR_CANNOT_CHECK_SUPPORT
  15: "unknown", // ERROR_CANNOT_LISTEN_TO_DOWNLOAD_EVENTS
};

/** Turns a numeric code or a code name into one stable error key. */
export function listenErrorKey(code: number | string | null | undefined): string {
  const text = `${code ?? ""}`.trim().toLowerCase();
  if (!text) return "unknown";
  if (/^\d+$/.test(text)) return ERROR_CODE_NAMES[Number(text)] ?? "unknown";
  if (text.includes("network") || text === "internet") return "network";
  if (text.includes("no_match") || text === "nomatch") return "no_match";
  if (text.includes("speech_timeout")) return "speech_timeout";
  if (text === "timeout") return "speech_timeout";
  if (text.includes("language") || text.includes("not_supported") || text.includes("notsupported")) {
    return "language";
  }
  if (text.includes("permission")) return "permissions";
  if (text.includes("busy")) return "busy";
  if (text.includes("audio") || text.includes("microphone")) return "audio";
  if (text.includes("unavailable") || text.includes("not_available") || text.includes("notavailable")) {
    return "unavailable";
  }
  return "unknown";
}

/** Short German reason for an error code or name. */
export function listenErrorReason(code: number | string | null | undefined): string {
  return LISTEN_ERROR_REASONS[listenErrorKey(code)] ?? LISTEN_ERROR_REASONS.unknown;
}

/** Whether a pronunciation check could work at all on this device. */
export async function speechAvailable(): Promise<boolean> {
  if (isNativePlatform()) {
    const info = await voiceAvailable();
    return info.available;
  }
  if (typeof window === "undefined") return false;
  const scope = window as unknown as Record<string, unknown>;
  return Boolean(scope.SpeechRecognition || scope.webkitSpeechRecognition);
}

export interface HeardResult {
  /** What the recognizer thinks was said. */
  heard: string;
  /** Normalized similarity to the target, 0…1. */
  score: number;
  /** score >= 0.8, the course's bar for "close enough". */
  close: boolean;
  /** German reason when no speech could be checked. */
  error?: string;
  /** Error key such as "permissions" or "language"; empty on a result. */
  code?: string;
}

/** Live values while the microphone listens. */
export interface ListenEvents {
  onReady?: () => void;
  /** Microphone level, 0…1, already smoothed. */
  onLevel?: (rms: number) => void;
  /** Words heard so far. */
  onPartial?: (text: string) => void;
}

/**
 * Compares every alternative with the target and takes the best one,
 * tone-insensitive. Returns null when no alternative has text.
 */
export function bestSpokenMatch(target: string, matches: string[]): HeardResult | null {
  let best: HeardResult | null = null;
  for (const raw of matches ?? []) {
    const heard = `${raw ?? ""}`.trim();
    if (!heard) continue;
    const score = spokenSimilarity(target, heard);
    if (!best || score > best.score) {
      best = { heard, score, close: spokenClose(target, heard) };
    }
  }
  return best;
}

export interface SpeechAttemptOutcome {
  nextAttempts: number;
  failed: boolean;
  close: boolean;
  /** True when no try is used: no speech could be checked. */
  technical: boolean;
}

/**
 * One attempt after listening. Only recognised but wrong speech costs a try;
 * a technical error keeps the count and never fails the card.
 */
export function resolveSpeechAttempt(attempts: number, result: HeardResult, maxTries = 3): SpeechAttemptOutcome {
  const before = Math.max(0, Math.round(attempts));
  const limit = Math.max(1, Math.round(maxTries));
  if (result.error) return { nextAttempts: before, failed: false, close: false, technical: true };
  if (result.close) return { nextAttempts: before, failed: false, close: true, technical: false };
  const next = before + 1;
  return { nextAttempts: next, failed: next >= limit, close: false, technical: false };
}

interface SpeechRecognitionLike {
  lang: string;
  interimResults: boolean;
  maxAlternatives: number;
  continuous: boolean;
  start: () => void;
  stop: () => void;
  abort: () => void;
  onresult: ((event: { results?: ArrayLike<ArrayLike<{ transcript?: string }>> }) => void) | null;
  onerror: (() => void) | null;
  onend: (() => void) | null;
}

function webRecognition(): SpeechRecognitionLike | null {
  if (typeof window === "undefined") return null;
  const scope = window as unknown as Record<string, unknown>;
  const Ctor = (scope.SpeechRecognition ?? scope.webkitSpeechRecognition) as
    | (new () => SpeechRecognitionLike)
    | undefined;
  if (!Ctor) return null;
  try {
    const instance = new Ctor();
    instance.lang = VI;
    instance.interimResults = false;
    instance.maxAlternatives = 1;
    instance.continuous = false;
    return instance;
  } catch {
    return null;
  }
}

async function listenNative(target: string, seconds: number, events?: ListenEvents): Promise<HeardResult> {
  const fail = (code: string, reason?: string): HeardResult => ({
    heard: "",
    score: 0,
    close: false,
    code,
    error: reason || listenErrorReason(code),
  });

  const info = await voiceAvailable();
  if (!info.available) return fail("unavailable");
  const permission = await micPermission();
  if (!permission.granted) return fail("permissions");

  const handles: { remove: () => void }[] = [];
  return new Promise<HeardResult>((resolve) => {
    let settled = false;
    let resultTimer = 0;
    const finish = (value: HeardResult) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(resultTimer);
      for (const handle of handles) {
        try {
          handle.remove();
        } catch {
          // already gone
        }
      }
      void listenStopNative();
      resolve(value);
    };

    void (async () => {
      handles.push(
        await addGuardListener("listenReady", () => {
          events?.onReady?.();
        }),
      );
      handles.push(
        await addGuardListener("listenLevel", (data) => {
          const rms = Number(data?.rms ?? 0);
          if (Number.isFinite(rms)) events?.onLevel?.(Math.min(1, Math.max(0, rms)));
        }),
      );
      handles.push(
        await addGuardListener("listenPartial", (data) => {
          const text = `${data?.text ?? ""}`.trim();
          if (text) events?.onPartial?.(text);
        }),
      );
      handles.push(
        await addGuardListener("listenResult", (data) => {
          const raw = Array.isArray(data?.matches) ? (data.matches as unknown[]) : [];
          const best = bestSpokenMatch(target, raw.map((item) => `${item ?? ""}`));
          if (best) finish(best);
          else finish(fail("no_match"));
        }),
      );
      handles.push(
        await addGuardListener("listenError", (data) => {
          const code = data?.code as number | string | undefined;
          const reason = `${data?.reason ?? ""}`.trim();
          const key = listenErrorKey(code);
          finish({
            heard: "",
            score: 0,
            close: false,
            code: key,
            error: reason || listenErrorReason(key),
          });
        }),
      );
      if (settled) return;
      const started = await listenStartNative({ language: VI, maxSeconds: seconds, prefer: "online" });
      if (!started.ok) {
        finish(fail("permissions", started.error || undefined));
        return;
      }
      // The native side ends after `seconds`; this guard only catches a lost event.
      resultTimer = window.setTimeout(() => finish(fail("speech_timeout")), (seconds + 3) * 1000);
    })();
  });
}

async function listenWeb(target: string, seconds: number): Promise<HeardResult | null> {
  const recognition = webRecognition();
  if (!recognition) return null;

  return new Promise<HeardResult | null>((resolve) => {
    let settled = false;
    const finish = (value: HeardResult | null) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      try {
        recognition.stop();
      } catch {
        // already stopped
      }
      resolve(value);
    };
    const timer = window.setTimeout(() => finish(null), seconds * 1000);

    recognition.onresult = (event) => {
      const words = `${event.results?.[0]?.[0]?.transcript ?? ""}`.trim();
      if (!words) {
        finish(null);
        return;
      }
      const score = spokenSimilarity(target, words);
      finish({ heard: words, score, close: spokenClose(target, words) });
    };
    recognition.onerror = () => finish(null);
    recognition.onend = () => finish(null);
    try {
      recognition.start();
    } catch {
      finish(null);
    }
  });
}

/**
 * Listens once and compares with the target, tone marks ignored. Returns the
 * best heard alternative or a technical error with a calm German reason.
 */
export async function listenOnce(target: string, seconds = 8, events?: ListenEvents): Promise<HeardResult> {
  if (isNativePlatform()) return listenNative(target, seconds, events);
  const web = await listenWeb(target, seconds);
  if (web) return web;
  const supported =
    typeof window !== "undefined" &&
    Boolean(
      (window as unknown as Record<string, unknown>).SpeechRecognition ||
        (window as unknown as Record<string, unknown>).webkitSpeechRecognition,
    );
  return supported
    ? { heard: "", score: 0, close: false, code: "speech_timeout", error: listenErrorReason("speech_timeout") }
    : {
        heard: "",
        score: 0,
        close: false,
        code: "unavailable",
        error: "Spracherkennung ist in diesem Browser nicht verfügbar",
      };
}

/** Parts of the target for the "Fast" view: marks the syllables that differ. */
export interface TargetPart {
  text: string;
  diff: boolean;
}

export function markDifferences(target: string, heard: string): TargetPart[] {
  const targetWords = `${target ?? ""}`.trim().split(/\s+/).filter(Boolean);
  const heardNorm = ` ${normalizeVi(heard)} `;
  return targetWords.map((word) => {
    const norm = normalizeVi(word);
    const same = norm.length > 0 && heardNorm.includes(` ${norm} `);
    return { text: word, diff: !same };
  });
}
