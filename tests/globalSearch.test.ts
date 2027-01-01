import { describe, expect, test } from "bun:test";
import { searchAll, type SearchSources } from "../src/lib/globalSearch";

const sources: SearchSources = {
  words: [{ id: "w1", vi: "danke", deutsch: "danke sagen" }],
  exercises: [
    { id: "pushup", label: "Liegestütze" },
    { id: "squat", label: "Kniebeugen" },
  ],
  tasks: [{ id: "t1", text: "Mathe-Aufgaben machen" }],
  sounds: [{ id: "s1", name: "Regen im Garten" }],
};

describe("global search", () => {
  test("an empty query finds nothing", () => {
    expect(searchAll("", sources)).toEqual([]);
    expect(searchAll("   ", sources)).toEqual([]);
  });

  test("a German setting word finds the setting, an English keyword too", () => {
    const german = searchAll("Nachtsperre", sources);
    expect(german[0]?.id).toBe("settings");
    expect(german[0]?.items.length).toBeGreaterThan(0);
    const english = searchAll("party", sources);
    expect(english.some((group) => group.id === "settings")).toBe(true);
  });

  test("words, exercises, tasks and sounds are grouped", () => {
    const word = searchAll("danke", sources);
    expect(word.find((group) => group.id === "words")?.items[0]?.title).toBe("danke");
    const exercise = searchAll("knie", sources);
    expect(exercise.find((group) => group.id === "exercises")?.items[0]?.title).toBe("Kniebeugen");
    const task = searchAll("mathe", sources);
    expect(task.find((group) => group.id === "tasks")?.items.length).toBeGreaterThan(0);
    const sound = searchAll("regen", sources);
    expect(sound.find((group) => group.id === "sounds")?.items[0]?.title).toBe("Regen im Garten");
  });

  test("groups without a hit are left out", () => {
    const groups = searchAll("regen", sources);
    expect(groups.map((group) => group.id)).toEqual(["sounds"]);
  });
});
