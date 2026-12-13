/**
 * Vietnamese speech output and the optional pronunciation check.
 *
 * Both are best-effort: a phone without a Vietnamese TTS voice still shows
 * the text, and a missing microphone permission simply skips the practice.
 * Nothing here ever blocks a lesson or shows a red error.
 */

import { Capacitor } from "@capacitor/core";
import { SPOKEN_MATCH, similarity } from "./learn";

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

/** Whether a pronunciation check could work at all on this device. */
export async function speechAvailable(): Promise<boolean> {
  if (isNativePlatform()) {
    try {
      const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
      const result = await SpeechRecognition.available();
      return Boolean(result?.available);
    } catch {
      return false;
    }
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

async function listenNative(target: string, seconds: number): Promise<HeardResult | null> {
  try {
    const { SpeechRecognition } = await import("@capacitor-community/speech-recognition");
    const permission = await SpeechRecognition.checkPermissions();
    let allowed = permission?.speechRecognition === "granted";
    if (!allowed) {
      const asked = await SpeechRecognition.requestPermissions();
      allowed = asked?.speechRecognition === "granted";
    }
    if (!allowed) return null;
    const started = await Promise.race([
      SpeechRecognition.start({
        language: VI,
        maxResults: 1,
        prompt: "",
        partialResults: false,
        popup: false,
      }),
      new Promise<null>((resolve) => setTimeout(() => resolve(null), seconds * 1000)),
    ]);
    const heard = `${(started as { matches?: string[] } | null)?.matches?.[0] ?? ""}`.trim();
    if (!heard) return null;
    await SpeechRecognition.stop().catch(() => undefined);
    const score = spokenSimilarity(target, heard);
    return { heard, score, close: spokenClose(target, heard) };
  } catch {
    return null;
  }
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
 * Listens once and compares with the target, tone marks ignored. Returns null
 * when the device has no recognition, no permission, or heard nothing — the
 * caller shows the fallback then, never a blocked card.
 */
export async function listenOnce(target: string, seconds = 7): Promise<HeardResult | null> {
  if (isNativePlatform()) return listenNative(target, seconds);
  return listenWeb(target, seconds);
}
