import { describe, expect, test } from "bun:test";
import { ALL_WAYS_ON, anyWayOn, sanitizeGateWays, suggestedWay, toggleWay } from "../src/lib/gateWays";
import { parseState } from "../src/lib/store";

describe("the ways at the gate", () => {
  test("all four start on", () => {
    expect(anyWayOn(ALL_WAYS_ON)).toBe(true);
    expect(ALL_WAYS_ON).toEqual({ breath: true, math: true, vocab: true, mail: true });
  });

  test("turning one way off keeps the other three", () => {
    const next = toggleWay(ALL_WAYS_ON, "mail", false);
    expect(next).toEqual({ breath: true, math: true, vocab: true, mail: false });
    expect(toggleWay(next, "math", false)).toEqual({ breath: true, math: false, vocab: true, mail: false });
  });

  test("the last remaining way cannot be turned off", () => {
    const onlyBreath = { breath: true, math: false, vocab: false, mail: false };
    expect(toggleWay(onlyBreath, "breath", false)).toEqual(onlyBreath);
    const onlyMath = { breath: false, math: true, vocab: false, mail: false };
    expect(toggleWay(onlyMath, "math", false)).toEqual(onlyMath);
  });

  test("old or broken stores fall back to all ways on", () => {
    expect(sanitizeGateWays(undefined)).toEqual(ALL_WAYS_ON);
    expect(sanitizeGateWays("kaputt")).toEqual(ALL_WAYS_ON);
    expect(sanitizeGateWays({ breath: false, math: false, vocab: false, mail: false })).toEqual(ALL_WAYS_ON);
    expect(sanitizeGateWays({ breath: false })).toEqual({ breath: false, math: true, vocab: true, mail: true });
  });

  test("the suggested way is the one chosen least recently", () => {
    // Never chosen: the first way in the fixed order wins.
    expect(suggestedWay(ALL_WAYS_ON, {})).toBe("breath");
    // Breath 100, math 50, vocab 20, mail 80 -> vocab was chosen longest ago.
    expect(suggestedWay(ALL_WAYS_ON, { breath: 100, math: 50, vocab: 20, mail: 80 })).toBe("vocab");
    // After choosing vocab too, math is the oldest.
    expect(suggestedWay(ALL_WAYS_ON, { breath: 100, math: 50, vocab: 120, mail: 80 })).toBe("math");
  });

  test("ties follow the fixed order and unusable ways are skipped", () => {
    expect(suggestedWay(ALL_WAYS_ON, { breath: 40, math: 40, vocab: 40, mail: 40 })).toBe("breath");
    expect(suggestedWay(ALL_WAYS_ON, { breath: 40, math: 40, vocab: 40, mail: 40 }, { breath: false })).toBe("math");
    expect(
      suggestedWay(ALL_WAYS_ON, { breath: 10, math: 20, vocab: 30, mail: 40 }, { breath: false, math: false, vocab: false }),
    ).toBe("mail");
    // Switched-off ways never get the tag.
    expect(suggestedWay(toggleWay(ALL_WAYS_ON, "vocab", false), { breath: 10, math: 20, mail: 30 })).toBe("breath");
    expect(suggestedWay({ breath: false, math: false, vocab: false, mail: false }, {})).toBeNull();
  });

  test("a store without gateWays migrates to all ways on", () => {
    const state = parseState(JSON.stringify({ v: 2, settings: { budget: 60 } }));
    expect(state.settings.gateWays).toEqual(ALL_WAYS_ON);
  });

  test("a stored all-off value is repaired on load", () => {
    const state = parseState(
      JSON.stringify({
        v: 2,
        settings: { gateWays: { breath: false, math: false, vocab: false, mail: false } },
      }),
    );
    expect(anyWayOn(state.settings.gateWays)).toBe(true);
  });
});
