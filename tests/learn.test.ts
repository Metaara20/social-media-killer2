import { describe, expect, test } from "bun:test";
import {
  addDays,
  buildDayPlan,
  dueVocabIds,
  gradeItem,
  intervalForBox,
  isSpokenCorrect,
  learnStreak,
  makeQuiz,
  normalizeVi,
  quizKindFor,
  similarity,
  vocabAlternative,
  LEARN_MAX_TASKS,
  LEARN_MAX_REVIEWS,
  LEARN_MIN_TASKS,
} from "../src/lib/learn";
import { VI_CATEGORY_LABELS, VI_ITEMS } from "../src/data/vi";
import { parseState } from "../src/lib/store";
import type { LearnItemProgress } from "../src/lib/types";

const today = "2026-12-08";

const progress = (patch: Partial<LearnItemProgress> = {}): LearnItemProgress => ({
  box: 1,
  nextDue: today,
  seen: true,
  correct: 1,
  wrong: 0,
  ...patch,
});

/** Deterministic stand-in for Math.random. */
function seeded(seed = 7): () => number {
  let value = seed;
  return () => {
    value = (value * 1103515245 + 12345) % 2147483648;
    return value / 2147483648;
  };
}

describe("Leitner boxes", () => {
  test("a new item answered right comes back tomorrow", () => {
    const next = gradeItem(undefined, true, today);
    expect(next.box).toBe(1);
    expect(next.nextDue).toBe("2026-12-09");
    expect(next.seen).toBe(true);
    expect(next.correct).toBe(1);
  });

  test("each box waits longer: 1, 2, 4, 8, 16 days", () => {
    expect([1, 2, 3, 4, 5].map(intervalForBox)).toEqual([1, 2, 4, 8, 16]);
    expect(addDays(today, 16)).toBe("2026-12-24");

    let item = gradeItem(undefined, true, today);
    expect(item.box).toBe(1);
    item = gradeItem(item, true, item.nextDue);
    expect(item.box).toBe(2);
    expect(item.nextDue).toBe("2026-12-11");
    item = gradeItem(item, true, item.nextDue);
    expect(item.box).toBe(3);
    expect(item.nextDue).toBe("2026-12-15");
  });

  test("a wrong answer always returns to box 1, tomorrow", () => {
    const wrong = gradeItem(progress({ box: 4, nextDue: "2027-01-01", correct: 5 }), false, today);
    expect(wrong.box).toBe(1);
    expect(wrong.nextDue).toBe("2026-12-09");
    expect(wrong.wrong).toBe(1);
    expect(wrong.correct).toBe(5);
  });

  test("box 5 does not grow further", () => {
    const top = gradeItem(progress({ box: 5 }), true, today);
    expect(top.box).toBe(5);
    expect(top.nextDue).toBe("2026-12-24");
  });

  test("day arithmetic crosses months and years", () => {
    expect(addDays("2026-12-31", 1)).toBe("2027-01-01");
    expect(addDays("2026-03-01", -1)).toBe("2026-02-28");
  });
});

describe("the day plan", () => {
  const items = Array.from({ length: 30 }, (_, index) => ({ id: `i${index}` }));

  function dueMap(count: number): Record<string, LearnItemProgress> {
    const map: Record<string, LearnItemProgress> = {};
    for (let index = 0; index < count; index += 1) {
      map[`i${index}`] = progress({ nextDue: addDays(today, -index) });
    }
    return map;
  }

  test("due reviews first, then new items, never more than 15 tasks", () => {
    const plan = buildDayPlan(items, dueMap(12), today, 5);
    expect(plan.reviews).toHaveLength(LEARN_MAX_REVIEWS);
    expect(plan.fresh).toHaveLength(5);
    expect(plan.total).toBe(LEARN_MAX_TASKS);
    // Reviews are no new items.
    expect(plan.reviews.some((id) => plan.fresh.includes(id))).toBe(false);
    // Oldest due date first.
    expect(plan.reviews[0]).toBe("i11");
  });

  test("a long review list leaves less room for new words", () => {
    const plan = buildDayPlan(items, dueMap(10), today, 10);
    expect(plan.reviews).toHaveLength(10);
    expect(plan.fresh).toHaveLength(5);
    expect(plan.total).toBe(15);
  });

  test("new items per day stay between 3 and 10", () => {
    expect(buildDayPlan(items, {}, today, 1).fresh).toHaveLength(3);
    expect(buildDayPlan(items, {}, today, 99).fresh).toHaveLength(10);
  });

  test("a fresh day still reaches eight tasks, and no new word more", () => {
    const plan = buildDayPlan(items, {}, today, 5);
    expect(plan.reviews).toHaveLength(0);
    expect(plan.fresh).toHaveLength(5);
    expect(plan.practice).toHaveLength(LEARN_MIN_TASKS - 5);
    expect(plan.total).toBe(LEARN_MIN_TASKS);
    // On the first day only the words of this plan exist to repeat.
    expect(plan.practice.every((id) => plan.fresh.includes(id))).toBe(true);
  });

  test("practice prefers words that are not due yet, then today's words", () => {
    const map: Record<string, LearnItemProgress> = {
      i0: progress({ nextDue: addDays(today, 2) }),
      i1: progress({ nextDue: addDays(today, 5) }),
    };
    const plan = buildDayPlan(items, map, today, 5);
    expect(plan.fresh).toEqual(["i2", "i3", "i4", "i5", "i6"]);
    expect(plan.practice).toEqual(["i0", "i1", "i2"]);
    expect(plan.total).toBe(LEARN_MIN_TASKS);
  });

  test("a full plan is not padded, and the cap of 15 holds", () => {
    const plan = buildDayPlan(items, dueMap(5), today, 5);
    expect(plan.practice).toHaveLength(0);
    expect(plan.total).toBe(10);
    expect(buildDayPlan(items, dueMap(12), today, 10).total).toBe(LEARN_MAX_TASKS);
    expect(buildDayPlan(items, {}, today, 10).practice).toHaveLength(0);
  });

  test("seen items are not new, and a future review is not due", () => {
    const map: Record<string, LearnItemProgress> = {
      i0: progress({ seen: true, nextDue: addDays(today, 3) }),
      i1: progress({ seen: true, nextDue: addDays(today, -1) }),
    };
    const plan = buildDayPlan(items.slice(0, 4), map, today, 3);
    expect(plan.reviews).toEqual(["i1"]);
    expect(plan.fresh).toEqual(["i2", "i3"]);
    // Four words exist here, so the day stops one short of eight.
    expect(plan.practice).toEqual(["i0", "i2", "i3", "i1"]);
    expect(plan.total).toBe(7);
  });

  test("a finished course plans nothing, not even practice", () => {
    const map: Record<string, LearnItemProgress> = {};
    for (const item of items) map[item.id] = progress({ nextDue: addDays(today, 2) });
    const plan = buildDayPlan(items, map, today, 5);
    expect(plan.total).toBe(0);
    expect(plan.practice).toHaveLength(0);
  });
});

describe("the learning series", () => {
  const done = (day: string) => ({ day, done: true, correct: 3, wrong: 0, fresh: 5, total: 8 });

  test("counts consecutive finished days, including today", () => {
    const days = {
      "2026-12-06": done("2026-12-06"),
      "2026-12-07": done("2026-12-07"),
      "2026-12-08": done("2026-12-08"),
    };
    expect(learnStreak(days, today)).toBe(3);
  });

  test("before today is done, yesterday's series still counts", () => {
    const days = {
      "2026-12-06": done("2026-12-06"),
      "2026-12-07": done("2026-12-07"),
    };
    expect(learnStreak(days, today)).toBe(2);
  });

  test("a missed day ends the series", () => {
    const days = {
      "2026-12-05": done("2026-12-05"),
      "2026-12-06": done("2026-12-06"),
    };
    expect(learnStreak(days, today)).toBe(0);
  });
});

describe("pronunciation comparison", () => {
  test("tone marks and punctuation do not count", () => {
    expect(normalizeVi("Xin chào!")).toBe("xin chao");
    expect(normalizeVi("Đức")).toBe("duc");
    expect(similarity("tôi không hiểu", "toi khong hieu")).toBe(1);
    expect(isSpokenCorrect("xin chào", "xin chao")).toBe(true);
  });

  test("close speech passes, a different word does not", () => {
    expect(similarity("cảm ơn", "cam on")).toBe(1);
    expect(similarity("cảm ơn", "cam onn")).toBeGreaterThanOrEqual(0.8);
    expect(similarity("cảm ơn", "cam on ban")).toBeLessThan(0.8);
    expect(isSpokenCorrect("xin chào", "tạm biệt")).toBe(false);
    expect(similarity("", "abc")).toBe(0);
    expect(similarity("", "")).toBe(1);
  });
});

describe("the quiz generator", () => {
  test("every question has exactly one correct answer and no duplicates", () => {
    const rng = seeded(11);
    for (const item of VI_ITEMS.slice(0, 120)) {
      for (const kind of ["vi-de", "de-vi", "listen", "gap"] as const) {
        const quiz = makeQuiz(item, VI_ITEMS, kind, rng);
        expect(quiz.options.filter((option) => option === quiz.answer)).toHaveLength(1);
        expect(new Set(quiz.options).size).toBe(quiz.options.length);
        expect(quiz.options).toContain(quiz.answer);
        if (quiz.options.length > 1) expect(quiz.options.length).toBeLessThanOrEqual(4);
        if (quiz.kind === "gap") expect(quiz.prompt).toContain("___");
        expect(quiz.audio.length).toBeGreaterThan(0);
      }
    }
  });

  test("a missing example falls back to German → Vietnamese", () => {
    const bare = { id: "x1", vi: "một", deutsch: "eins", category: "zahlen" };
    const quiz = makeQuiz(bare, [...VI_ITEMS, bare], "gap", seeded(3));
    expect(quiz.kind).toBe("de-vi");
    expect(quiz.answer).toBe("một");
    expect(quiz.options).toContain("một");
  });

  test("speaking has no options and asks for the Vietnamese sentence", () => {
    const item = VI_ITEMS[0];
    const quiz = makeQuiz(item, VI_ITEMS, "speak", seeded(2));
    expect(quiz.options).toEqual([]);
    expect(quiz.answer).toBe(item.vi);
    expect(quiz.prompt).toBe(item.deutsch);
  });

  test("the kinds rotate and every fifth task may speak", () => {
    expect([0, 1, 2, 3].map((index) => quizKindFor(index, false))).toEqual([
      "vi-de",
      "de-vi",
      "listen",
      "gap",
    ]);
    expect(quizKindFor(4, false)).toBe("vi-de");
    expect(quizKindFor(4, true)).toBe("speak");
  });
});

describe("the three lock-screen words", () => {
  test("due items come first, then new ones, never twice", () => {
    const map: Record<string, LearnItemProgress> = {
      [VI_ITEMS[2].id]: progress({ nextDue: addDays(today, -2) }),
      [VI_ITEMS[0].id]: progress({ nextDue: today }),
    };
    const ids = dueVocabIds(VI_ITEMS, map, today);
    expect(ids).toHaveLength(3);
    expect(new Set(ids).size).toBe(3);
    expect(ids.slice(0, 2)).toEqual([VI_ITEMS[2].id, VI_ITEMS[0].id]);
    expect(ids[2]).toBe(VI_ITEMS[1].id);
  });
});

describe("the course data", () => {
  test("about 250 unique items, each with Vietnamese, German and a tone hint", () => {
    expect(VI_ITEMS.length).toBeGreaterThanOrEqual(240);
    expect(VI_ITEMS.length).toBeLessThanOrEqual(260);
    expect(new Set(VI_ITEMS.map((item) => item.id)).size).toBe(VI_ITEMS.length);
    for (const item of VI_ITEMS) {
      expect(item.id.length).toBeGreaterThan(0);
      expect(item.vi.trim().length).toBeGreaterThan(0);
      expect(item.deutsch.trim().length).toBeGreaterThan(0);
      expect(item.tone.trim().length).toBeGreaterThan(0);
      expect(VI_CATEGORY_LABELS[item.category]).toBeTruthy();
      expect([undefined, "north", "south"]).toContain(item.region);
    }
  });

  test("items with an example really contain their Vietnamese word", () => {
    for (const item of VI_ITEMS) {
      if (!item.example) continue;
      expect(item.example.vi.toLowerCase()).toContain(item.vi.toLowerCase());
      expect(item.example.deutsch.trim().length).toBeGreaterThan(0);
    }
  });
});

describe("old stores", () => {
  test("a store without a learn section starts at zero with the new defaults", () => {
    const raw = JSON.stringify({
      v: 2,
      settings: { budget: 45, learnEnabled: false },
      days: {},
      partyLog: [],
      opens: {},
      streak: { best: 2 },
    });
    const state = parseState(raw);
    expect(state.settings.budget).toBe(45);
    expect(state.settings.learnEnabled).toBe(false);
    expect(state.settings.learnNewPerDay).toBe(5);
    expect(state.settings.learnReminderHour).toBe(19);
    expect(state.settings.learnTtsRate).toBe(0.8);
    expect(state.settings.learnVocabAlt).toBe(true);
    expect(state.learn).toEqual({ items: {}, days: {}, best: 0 });
    expect(state.streak.best).toBe(2);
  });

  test("an empty or broken store is the default one", () => {
    expect(parseState(null).learn).toEqual({ items: {}, days: {}, best: 0 });
    expect(parseState("{nope").learn.items).toEqual({});
    expect(parseState("null").learn.days).toEqual({});
  });

  test("saved learning progress is cleaned, not trusted", () => {
    const raw = JSON.stringify({
      learn: {
        items: {
          good: { box: 3, nextDue: "2026-12-09", seen: true, correct: 4, wrong: 1 },
          wild: { box: 99, nextDue: "gestern", seen: "ja", correct: -5 },
        },
        days: {
          "2026-12-08": { done: true, correct: 3, wrong: 2, fresh: 5, total: 9 },
          kaputt: { done: true },
        },
        best: -2,
      },
    });
    const state = parseState(raw);
    expect(state.learn.items.good).toEqual({ box: 3, nextDue: "2026-12-09", seen: true, correct: 4, wrong: 1 });
    expect(state.learn.items.wild.box).toBe(5);
    expect(state.learn.items.wild.seen).toBe(false);
    expect(state.learn.items.wild.correct).toBe(0);
    expect(state.learn.days["2026-12-08"].total).toBe(9);
    expect(state.learn.days.kaputt).toBeUndefined();
    expect(state.learn.best).toBe(0);
  });
});

describe("the lock-screen vocabulary card", () => {
  const items = VI_ITEMS.slice(0, 20);

  test("it asks three due words and offers wrong meanings that are not correct", () => {
    const saved: Record<string, LearnItemProgress> = {};
    for (const item of items.slice(0, 3)) {
      saved[item.id] = { box: 1, nextDue: today, seen: true, correct: 1, wrong: 0 };
    }
    const alt = vocabAlternative(items, saved, today);
    expect(alt.due).toHaveLength(3);
    expect(alt.due[0].vi.length).toBeGreaterThan(0);
    expect(alt.options.length).toBeGreaterThanOrEqual(3);
    expect(new Set(alt.options).size).toBe(alt.options.length);
    for (const item of alt.due) expect(alt.options).not.toContain(item.deutsch);
  });

  test("a fresh course still offers three words", () => {
    const alt = vocabAlternative(items, {}, today);
    expect(alt.due).toHaveLength(3);
    for (const item of alt.due) expect(alt.options).not.toContain(item.deutsch);
  });
});
