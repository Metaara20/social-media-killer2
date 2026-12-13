import { describe, expect, test } from "bun:test";
import {
  SPOKEN_THRESHOLD,
  spokenClose,
  spokenSimilarity,
} from "../src/lib/learnVoice";
import { similarity } from "../src/lib/learn";

describe("spoken comparison", () => {
  test("the same word scores 1", () => {
    expect(spokenSimilarity("xin chào", "xin chào")).toBe(1);
    expect(spokenClose("xin chào", "xin chào")).toBe(true);
  });

  test("tone marks, case and đ do not count", () => {
    expect(spokenSimilarity("Cảm ơn", "cam on")).toBe(1);
    expect(spokenSimilarity("Đường", "duong")).toBe(1);
    expect(spokenClose("tôi không hiểu", "toi khong hieu")).toBe(true);
  });

  test("exactly 0.8 still counts as correct", () => {
    // Five letters, one wrong: 1 - 1/5 = 0.8.
    expect(spokenSimilarity("đường", "duon")).toBeCloseTo(0.8, 5);
    expect(SPOKEN_THRESHOLD).toBe(0.8);
    expect(spokenClose("đường", "duon")).toBe(true);
    expect(spokenClose("đường", "duo")).toBe(false);
  });

  test("a clearly different word does not count", () => {
    expect(spokenSimilarity("xin chào", "tạm biệt")).toBeLessThan(0.8);
    expect(spokenClose("xin chào", "tạm biệt")).toBe(false);
    expect(spokenSimilarity("", "abc")).toBe(0);
  });

  test("the microphone and the quiz use the same number", () => {
    for (const [expected, heard] of [
      ["cảm ơn", "cam onn"],
      ["đường", "duon"],
      ["xin chào", "xin chao ban"],
    ] as const) {
      expect(spokenSimilarity(expected, heard)).toBe(similarity(expected, heard));
    }
  });
});
