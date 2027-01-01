import { describe, expect, test } from "bun:test";
import {
  LISTEN_ERROR_REASONS,
  bestSpokenMatch,
  listenErrorKey,
  listenErrorReason,
  markDifferences,
  resolveSpeechAttempt,
  type HeardResult,
} from "../src/lib/learnVoice";

describe("speech recognition error mapping", () => {
  test("maps Android error codes to calm German reasons", () => {
    expect(listenErrorReason(1)).toBe("Kein Internet für die Spracherkennung"); // ERROR_NETWORK_TIMEOUT
    expect(listenErrorReason(2)).toBe("Kein Internet für die Spracherkennung"); // ERROR_NETWORK
    expect(listenErrorReason(3)).toBe("Mikrofon nicht verfügbar"); // ERROR_AUDIO
    expect(listenErrorReason(6)).toBe("Nichts gehört"); // ERROR_SPEECH_TIMEOUT
    expect(listenErrorReason(7)).toBe("Nichts verstanden"); // ERROR_NO_MATCH
    expect(listenErrorReason(8)).toBe("Erkennung ist noch beschäftigt"); // ERROR_RECOGNIZER_BUSY
    expect(listenErrorReason(9)).toBe("Mikrofon-Berechtigung fehlt"); // ERROR_INSUFFICIENT_PERMISSIONS
    expect(listenErrorReason(12)).toBe("Vietnamesisch fehlt bei der Spracherkennung"); // NOT_SUPPORTED
    expect(listenErrorReason(13)).toBe("Vietnamesisch fehlt bei der Spracherkennung"); // UNAVAILABLE
  });

  test("maps code names and unknown values", () => {
    expect(listenErrorKey("ERROR_NETWORK")).toBe("network");
    expect(listenErrorKey("ERROR_NO_MATCH")).toBe("no_match");
    expect(listenErrorKey("ERROR_SPEECH_TIMEOUT")).toBe("speech_timeout");
    expect(listenErrorKey("ERROR_LANGUAGE_UNAVAILABLE")).toBe("language");
    expect(listenErrorKey("ERROR_RECOGNIZER_BUSY")).toBe("busy");
    expect(listenErrorKey("something odd")).toBe("unknown");
    expect(listenErrorReason(undefined)).toBe(LISTEN_ERROR_REASONS.unknown);
  });

  test("every key has a German reason", () => {
    for (const value of Object.values(LISTEN_ERROR_REASONS)) {
      expect(value.length).toBeGreaterThan(3);
    }
  });
});

describe("best-of-alternatives scoring", () => {
  test("takes the best matching alternative", () => {
    const best = bestSpokenMatch("xin chào", ["xin chao ban", "tạm biệt", "xin chào"]);
    expect(best).not.toBeNull();
    expect(best?.heard).toBe("xin chào");
    expect(best?.score).toBe(1);
    expect(best?.close).toBe(true);
  });

  test("tone marks do not matter and a close alternative still passes", () => {
    const best = bestSpokenMatch("cảm ơn", ["cam on", "tam biet"]);
    expect(best?.heard).toBe("cam on");
    expect(best?.close).toBe(true);
    expect(best?.score).toBe(1);
  });

  test("ignores empty alternatives and reports null when nothing was said", () => {
    expect(bestSpokenMatch("xin chào", ["", "  "])).toBeNull();
    expect(bestSpokenMatch("xin chào", [])).toBeNull();
  });

  test("a wrong word is not close and scores lower", () => {
    const best = bestSpokenMatch("xin chào", ["tạm biệt"]);
    expect(best?.close).toBe(false);
    expect(best?.score ?? 1).toBeLessThan(0.8);
  });
});

describe("retry accounting", () => {
  const wrong: HeardResult = { heard: "tạm biệt", score: 0.2, close: false };
  const right: HeardResult = { heard: "xin chào", score: 1, close: true };
  const error: HeardResult = {
    heard: "",
    score: 0,
    close: false,
    code: "language",
    error: "Vietnamesisch fehlt bei der Spracherkennung",
  };

  test("recognised but wrong speech costs one try", () => {
    const first = resolveSpeechAttempt(0, wrong);
    expect(first.nextAttempts).toBe(1);
    expect(first.failed).toBe(false);
    expect(first.technical).toBe(false);
    const third = resolveSpeechAttempt(2, wrong);
    expect(third.nextAttempts).toBe(3);
    expect(third.failed).toBe(true);
  });

  test("a technical error costs no try and never fails the card", () => {
    const result = resolveSpeechAttempt(2, error);
    expect(result.nextAttempts).toBe(2);
    expect(result.failed).toBe(false);
    expect(result.technical).toBe(true);
  });

  test("a correct answer ends the card without a try", () => {
    const result = resolveSpeechAttempt(1, right);
    expect(result.nextAttempts).toBe(1);
    expect(result.close).toBe(true);
    expect(result.failed).toBe(false);
  });
});

describe("markDifferences", () => {
  test("marks target syllables that were not heard", () => {
    const parts = markDifferences("xin chào", "xin chao ban");
    expect(parts).toEqual([
      { text: "xin", diff: false },
      { text: "chào", diff: false },
    ]);
  });

  test("marks missing or wrong syllables", () => {
    const parts = markDifferences("cảm ơn", "cam");
    expect(parts[0]?.diff).toBe(false);
    expect(parts[1]?.diff).toBe(true);
  });
});
