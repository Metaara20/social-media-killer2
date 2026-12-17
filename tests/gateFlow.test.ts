import { describe, expect, test } from "bun:test";
import {
  flowLine,
  initialGate,
  isRunningStep,
  nextGate,
  stepLabel,
  type GateEvent,
  type GateOptions,
  type GateState,
} from "../src/lib/gateFlow";

const opts = (patch: Partial<GateOptions> = {}): Partial<GateOptions> => ({
  now: 1_000_000,
  lastExitAt: null,
  pauseSkipMinutes: 5,
  whyEnabled: true,
  vocabEnabled: false,
  mailEnabled: false,
  ...patch,
});

const run = (state: GateState, events: GateEvent[], patch: Partial<GateOptions> = {}): GateState =>
  events.reduce((current, event) => nextGate(current, event, opts(patch)), state);

describe("the gate flow", () => {
  test("Tor → Atmen → Warum → App", () => {
    let state = initialGate();
    expect(state.phase).toBe("idle");
    expect(stepLabel(state)).toBe("App");

    state = run(state, ["ENTER"]);
    expect(state.phase).toBe("gate");
    expect(stepLabel(state)).toBe("Tor");

    state = run(state, ["CHOOSE_BREATH"]);
    expect(state.phase).toBe("breathe");
    expect(stepLabel(state)).toBe("Atmen");
    expect(isRunningStep(state)).toBe(true);

    state = run(state, ["STEP_DONE"]);
    expect(state.phase).toBe("why");
    expect(stepLabel(state)).toBe("Warum");

    state = run(state, ["WHY_DONE"]);
    expect(state.phase).toBe("done");
    expect(stepLabel(state)).toBe("App");
  });

  test("a session after N minutes opens the same gate", () => {
    const state = run(initialGate(), ["SESSION"]);
    expect(state.phase).toBe("gate");
  });

  test("cancel goes back to the gate, for every way", () => {
    for (const way of ["CHOOSE_BREATH", "CHOOSE_MATH"] as GateEvent[]) {
      const state = run(initialGate(), ["ENTER", way, "STEP_CANCEL"]);
      expect(state.phase).toBe("gate");
    }
    expect(run(initialGate(), ["ENTER", "CHOOSE_BREATH", "STEP_CANCEL", "CHOOSE_MATH"]).phase).toBe("math");
  });

  test("screen off never drops a running step", () => {
    const running = run(initialGate(), ["ENTER", "CHOOSE_MATH"]);
    const dark = nextGate(running, "SCREEN_OFF", opts());
    expect(dark.phase).toBe("math");
    expect(dark.screenOff).toBe(true);
    const lit = nextGate(dark, "SCREEN_ON", opts());
    expect(lit.phase).toBe("math");
    expect(lit.screenOff).toBe(false);
    expect(nextGate(lit, "STEP_DONE", opts()).phase).toBe("why");
  });

  test("the skip window only counts a quick return", () => {
    const recent = run(initialGate(1_000_000 - 60_000), ["SKIP"]);
    expect(recent.phase).toBe("idle");
    expect(recent.skipped).toBe(true);

    const late = run(initialGate(1_000_000 - 6 * 60_000), ["SKIP"]);
    expect(late.phase).toBe("idle");
    expect(late.skipped).toBe(false);

    // On the gate it does the same, and a late return stays on the gate.
    expect(run(initialGate(1_000_000 - 60_000), ["ENTER", "SKIP"]).skipped).toBe(true);
    expect(run(initialGate(1_000_000 - 6 * 60_000), ["ENTER", "SKIP"]).phase).toBe("gate");

    // The skip window is a setting: zero minutes never skips.
    expect(run(initialGate(1_000_000 - 1000), ["SKIP"], { pauseSkipMinutes: 0 }).skipped).toBe(false);
  });

  test("a locked window or an empty account wins over a running step", () => {
    const running = run(initialGate(), ["ENTER", "CHOOSE_BREATH"]);
    const night = nextGate(running, "LOCKED", opts({ lockReason: "school" }));
    expect(night.phase).toBe("idle");
    expect(night.locked).toBe(true);
    expect(night.reason).toBe("school");
    expect(stepLabel(night)).toBe("Tor");

    const empty = nextGate(night, "EMPTY", opts());
    expect(empty.reason).toBe("empty");
    expect(empty.locked).toBe(true);

    // The lock cannot be chosen away.
    expect(nextGate(empty, "CHOOSE_BREATH", opts()).phase).toBe("idle");
  });

  test("without the why question the step goes straight to the app", () => {
    const state = run(initialGate(), ["ENTER", "CHOOSE_MATH", "STEP_DONE"], { whyEnabled: false });
    expect(state.phase).toBe("done");
    expect(stepLabel(state)).toBe("App");
  });

  test("the vocabulary way is a passage: gate → vocab → why", () => {
    // Without the course or due words the way is not reachable.
    expect(run(initialGate(), ["ENTER", "CHOOSE_VOCAB"]).phase).toBe("gate");
    const state = run(initialGate(), ["ENTER", "CHOOSE_VOCAB"], { vocabEnabled: true });
    expect(state.phase).toBe("vocab");
    expect(stepLabel(state)).toBe("Vokabeln");
    expect(isRunningStep(state)).toBe(true);
    expect(run(state, ["STEP_DONE"]).phase).toBe("why");
    expect(run(state, ["STEP_CANCEL"]).phase).toBe("gate");
    expect(run(state, ["STEP_CANCEL"], { vocabEnabled: true }).phase).toBe("gate");
    // Screen off keeps the vocabulary step alive as well.
    const dark = nextGate(state, "SCREEN_OFF", opts({ vocabEnabled: true }));
    expect(dark.phase).toBe("vocab");
    expect(nextGate(dark, "SCREEN_ON", opts({ vocabEnabled: true })).phase).toBe("vocab");
  });

  test("the mail way only exists when Gmail is connected", () => {
    expect(run(initialGate(), ["ENTER", "CHOOSE_MAIL"]).phase).toBe("gate");
    const linked = run(initialGate(), ["ENTER", "CHOOSE_MAIL"], { mailEnabled: true });
    expect(linked.phase).toBe("mail");
    expect(stepLabel(linked)).toBe("Mails");
    expect(run(linked, ["STEP_DONE"]).phase).toBe("why");
  });

  test("unknown and out-of-place events change nothing", () => {
    const gate = run(initialGate(), ["ENTER"]);
    expect(nextGate(gate, "STEP_DONE", opts())).toBe(gate);
    expect(nextGate(gate, "WHY_DONE", opts())).toBe(gate);
    expect(nextGate(gate, "WHY_SKIP", opts())).toBe(gate);
    expect(nextGate(gate, "LOCKED_DOES_NOT_EXIST" as GateEvent, opts())).toBe(gate);

    const why = run(gate, ["CHOOSE_BREATH", "STEP_DONE"]);
    expect(nextGate(why, "CHOOSE_MATH", opts())).toBe(why);
    expect(nextGate(why, "WHY_SKIP", opts()).phase).toBe("done");
  });

  test("reset remembers the exit time for the next skip", () => {
    const reset = nextGate(run(initialGate(), ["ENTER"]), "RESET", opts({ now: 2_000_000 }));
    expect(reset.phase).toBe("idle");
    expect(reset.lastExitAt).toBe(2_000_000);
    const back = nextGate(reset, "SKIP", opts({ now: 2_000_000 + 30_000 }));
    expect(back.skipped).toBe(true);
  });

  test("the debug line names the current step", () => {
    expect(flowLine(run(initialGate(), ["ENTER"]))).toBe("Ablauf: Tor → Atmen → Warum → App · jetzt: Tor");
    expect(flowLine(run(initialGate(), ["ENTER", "CHOOSE_MATH"]))).toContain("jetzt: Rechnen");
  });
});
