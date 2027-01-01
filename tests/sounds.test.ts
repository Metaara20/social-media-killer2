import { describe, expect, test } from "bun:test";
import {
  MIN_CLIP_SECONDS,
  SILENCE_TAIL_SECONDS,
  audibleEnd,
  autoEnd,
  clampTrim,
  cleanIds,
  collectionLabel,
  collectionName,
  formatClock,
  moveItem,
  round10,
  sharedName,
  soundFileName,
  soundName,
  soundType,
  tiktokLink,
} from "../src/lib/sounds";

/** A one-channel signal of `seconds` at 1000 samples per second. */
function tone(seconds: number, audibleUntil: number, level = 0.5, sampleRate = 1000): Float32Array {
  const data = new Float32Array(Math.round(seconds * sampleRate));
  for (let index = 0; index < data.length; index++) {
    if (index / sampleRate < audibleUntil) data[index] = level;
  }
  return data;
}

describe("audibleEnd", () => {
  test("finds the last loud sample and ignores silence at the tail", () => {
    // 2 seconds of sound, then 1.5 seconds of silence.
    const end = audibleEnd([tone(3.5, 2)], 1000);
    expect(end).toBeCloseTo(2, 2);
  });

  test("checks every channel and takes the loudest", () => {
    const left = tone(2, 0.5);
    const right = tone(2, 1.4);
    expect(audibleEnd([left, right], 1000)).toBeCloseTo(1.4, 2);
  });

  test("a fully quiet clip has no audible end", () => {
    expect(audibleEnd([tone(2, 0)], 1000)).toBe(0);
    expect(audibleEnd([], 1000)).toBe(0);
  });
});

describe("autoEnd", () => {
  test("leaves a small tail after the last sound", () => {
    // Audible samples end just before 2.0 s; the small tail rounds to 2.0 s.
    expect(autoEnd(3.5, [tone(3.5, 2)], 1000)).toBe(2);
    // A short clip with a very silent tail keeps what the tail allows.
    expect(autoEnd(2.5, [tone(2.5, 0.25)], 1000)).toBe(round10(0.249 + SILENCE_TAIL_SECONDS));
  });

  test("keeps the full length when the clip is quiet to the end", () => {
    expect(autoEnd(3.5, [tone(3.5, 3.5)], 1000)).toBe(3.5);
    expect(autoEnd(2, [tone(2, 0)], 1000)).toBe(2);
  });
});

describe("clampTrim", () => {
  test("keeps a valid trim as it is", () => {
    expect(clampTrim(1.2, 4.8, 6)).toEqual({ start: 1.2, end: 4.8 });
  });

  test("start never passes the end and the other way round", () => {
    const pushed = clampTrim(5, 2, 6);
    expect(pushed.end - pushed.start).toBeCloseTo(MIN_CLIP_SECONDS, 1);
    const short = clampTrim(1, 1.05, 6);
    expect(short.end - short.start).toBeCloseTo(MIN_CLIP_SECONDS, 1);
  });

  test("stays inside the clip", () => {
    expect(clampTrim(-2, 99, 6)).toEqual({ start: 0, end: 6 });
  });
});

describe("formatClock", () => {
  test("shows minutes, seconds and one decimal", () => {
    expect(formatClock(0)).toBe("0:00,0");
    expect(formatClock(3.4)).toBe("0:03,4");
    expect(formatClock(65)).toBe("1:05,0");
    expect(formatClock(59.96)).toBe("1:00,0");
    expect(formatClock(-1)).toBe("0:00,0");
  });
});

describe("soundName", () => {
  test("drops the extension and shortens very long names", () => {
    expect(soundName("Regen.mp3")).toBe("Regen");
    expect(soundName("mein lied.final.wav")).toBe("mein lied.final");
    expect(soundName(".mp3")).toBe("Sound");
    expect(soundName("x".repeat(80)).length).toBe(48);
  });
});

describe("cleanIds", () => {
  test("keeps the order and drops sounds that are gone", () => {
    expect(cleanIds(["b", "x", "a"], new Set(["a", "b"]))).toEqual(["b", "a"]);
  });
});

describe("moveItem", () => {
  test("moves an item up and down", () => {
    expect(moveItem(["a", "b", "c"], 1, -1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 0, 1)).toEqual(["b", "a", "c"]);
    expect(moveItem(["a", "b", "c"], 2, -1)).toEqual(["a", "c", "b"]);
  });

  test("keeps the list at the ends and leaves the old list alone", () => {
    const list = ["a", "b"];
    expect(moveItem(list, 0, -1)).toEqual(["a", "b"]);
    expect(moveItem(list, 1, 1)).toEqual(["a", "b"]);
    expect(moveItem(list, 5, 1)).toEqual(["a", "b"]);
    expect(list).toEqual(["a", "b"]);
  });
});

describe("collectionName", () => {
  test("trims, folds spaces and shortens long names", () => {
    expect(collectionName("  Mein   Mix  ")).toBe("Mein Mix");
    expect(collectionName("   ")).toBe("");
    expect(collectionName("x".repeat(60)).length).toBe(40);
  });
});

describe("collectionLabel", () => {
  test("marks the lock screen line as a collection", () => {
    expect(collectionLabel("Regen")).toBe("Sammlung: Regen");
  });
});

describe("sharedName", () => {
  test("takes the caption as the name and the file name as fallback", () => {
    expect(sharedName("Mein Clip #fyp", "video.mp4")).toBe("Mein Clip #fyp");
    expect(sharedName("", "video.mp4")).toBe("video");
    expect(sharedName("   \n", "video.mp4")).toBe("video");
  });

  test("does not use a bare link as the name", () => {
    expect(sharedName("https://www.tiktok.com/@x/video/1", "video.mp4")).toBe("video");
    expect(sharedName("", "")).toBe("Geteilt");
  });

  test("cuts the link out of the caption", () => {
    expect(sharedName("Schau mal https://vm.tiktok.com/ZM123/ #fyp", "original sound")).toBe("Schau mal #fyp");
  });
});

describe("soundFileName", () => {
  test("adds the extension that fits the type", () => {
    expect(soundFileName("Regen", "audio/mpeg")).toBe("Regen.mp3");
    expect(soundFileName("Clip", "video/mp4")).toBe("Clip.mp4");
    expect(soundFileName("Ton", "audio/mp4")).toBe("Ton.m4a");
  });

  test("keeps a safe name and never leaves out the extension", () => {
    expect(soundFileName("Mein:Lied?", "audio/wav")).toBe("Mein Lied.wav");
    expect(soundFileName("   ", "audio/ogg")).toBe("Sound.ogg");
    expect(soundFileName("Regen.mp3", "audio/mpeg")).toBe("Regen.mp3");
    expect(soundFileName("x".repeat(80), "audio/mpeg").length).toBeLessThanOrEqual(64);
    expect(soundFileName("Test", "")).toBe("Test.mp3");
  });
});

describe("soundType", () => {
  test("uses the file type and falls back to the file name", () => {
    expect(soundType("audio/mpeg", "ton")).toBe("audio/mpeg");
    expect(soundType("", "video.mp4")).toBe("video/mp4");
    expect(soundType("application/octet-stream", "lied.m4a")).toBe("audio/mp4");
    expect(soundType("application/octet-stream", "geteilt")).toBe("application/octet-stream");
  });
});

describe("tiktokLink", () => {
  test("finds a TikTok link in shared text", () => {
    expect(tiktokLink("Schau mal: https://vm.tiktok.com/ZM123/!")).toBe("https://vm.tiktok.com/ZM123/");
    expect(tiktokLink("https://www.tiktok.com/@x/video/1")).toBe("https://www.tiktok.com/@x/video/1");
  });

  test("ignores other links and plain text", () => {
    expect(tiktokLink("https://example.com/tiktok.com")).toBe("");
    expect(tiktokLink("kein Link")).toBe("");
  });
});
