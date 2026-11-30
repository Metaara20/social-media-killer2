import { describe, expect, test } from "bun:test";
import { RepEngine, RepSession, angleAt3D, type Landmark, type Signals } from "../src/lib/counting";

/**
 * Synthetic push-up frames. The arm is built from three points so that the
 * elbow really bends when the shoulders come down towards the hands:
 *   shoulder at (0, shoulderY), hands on the floor at y = 0,
 *   elbow halfway down, pushed out sideways by `elbowOut`.
 * World landmarks are metres, exactly like MediaPipe's.
 */

interface PoseOptions {
  /** Height of the shoulders above the (fixed) hands, in metres. Negative = above. */
  shoulderY: number;
  /** How far the elbow bows out; bigger = more bent. */
  elbowOut: number;
  plank?: "hidden" | "straight" | "sag";
}

function blank(): Landmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
}

function makeFrame({ shoulderY, elbowOut, plank = "hidden" }: PoseOptions) {
  const image = blank();
  const world = blank();

  const set = (index: number, wx: number, wy: number, visibility = 0.95) => {
    world[index] = { x: wx, y: wy, z: 0, visibility };
    image[index] = { x: 0.5 + wx * 0.9, y: 0.55 + wy * 0.9, z: 0, visibility };
  };

  const shoulderX = 0.21;
  set(11, -shoulderX, shoulderY);
  set(12, shoulderX, shoulderY);

  for (const sign of [-1, 1]) {
    const shoulder = sign < 0 ? 11 : 12;
    const elbow = sign < 0 ? 13 : 14;
    const wrist = sign < 0 ? 15 : 16;
    set(elbow, sign * (shoulderX - 0.02 + elbowOut), shoulderY / 2);
    set(wrist, sign * (shoulderX - 0.03), 0);
    image[shoulder].visibility = 0.95;
  }

  if (plank === "straight") {
    // Hips and ankles continue the shoulder line, so the body is straight.
    set(23, -0.15, shoulderY + 0.35);
    set(24, 0.15, shoulderY + 0.35);
    set(25, -0.15, shoulderY + 0.52);
    set(26, 0.15, shoulderY + 0.52);
    set(27, -0.15, shoulderY + 0.7);
    set(28, 0.15, shoulderY + 0.7);
  } else if (plank === "sag") {
    set(23, -0.15, shoulderY + 0.3);
    set(24, 0.15, shoulderY + 0.3);
    set(25, -0.15, shoulderY + 0.5);
    set(26, 0.15, shoulderY + 0.5);
    // Ankles piked up: shoulder-hip-ankle is far from a straight line.
    set(27, -0.6, shoulderY + 0.35);
    set(28, 0.6, shoulderY + 0.35);
  }

  return { image, world };
}

function feed(activity: "pushup" = "pushup") {
  const session = new RepSession(activity);
  let now = 0;
  return {
    session,
    /** Show a pose for `frames` video frames (33 ms each). */
    hold(pose: PoseOptions, frames = 10, step = 33) {
      let last;
      for (let i = 0; i < frames; i += 1) {
        now += step;
        const { image, world } = makeFrame(pose);
        last = session.update(image, world, now);
      }
      return last!;
    },
    /** Move smoothly from one pose to another, like a real repetition. */
    ramp(from: PoseOptions, to: PoseOptions, frames = 5, step = 33) {
      let last;
      for (let i = 1; i <= frames; i += 1) {
        now += step;
        const t = i / frames;
        const pose: PoseOptions = {
          shoulderY: from.shoulderY + (to.shoulderY - from.shoulderY) * t,
          elbowOut: from.elbowOut + (to.elbowOut - from.elbowOut) * t,
          plank: to.plank ?? from.plank,
        };
        const { image, world } = makeFrame(pose);
        last = session.update(image, world, now);
      }
      return last!;
    },
    /** Drop tracking entirely for `frames` frames. */
    lose(frames = 5, step = 33) {
      let last;
      for (let i = 0; i < frames; i += 1) {
        now += step;
        last = session.update(undefined, undefined, now);
      }
      return last!;
    },
    get reps() {
      return session.reps;
    },
  };
}

const TOP: PoseOptions = { shoulderY: -0.45, elbowOut: 0.02 };
const HALF: PoseOptions = { shoulderY: -0.3, elbowOut: 0.1 };
const BOTTOM: PoseOptions = { shoulderY: -0.15, elbowOut: 0.22 };

function calibrate(run: ReturnType<typeof feed>) {
  run.hold(TOP, 40);
}

describe("push-up counting", () => {
  test("a full rep counts once", () => {
    const run = feed();
    calibrate(run);
    run.hold(BOTTOM, 10);
    run.hold(TOP, 10);
    expect(run.reps).toBe(1);
  });

  test("calibration needs a still second at the top", () => {
    const run = feed();
    const first = run.hold(TOP, 5);
    expect(first.calibrating).toBe(true);
    run.hold(TOP, 40);
    const after = run.hold(TOP, 2);
    expect(after.calibrating).toBe(false);
  });

  test("a half rep does not count and warns", () => {
    const run = feed();
    calibrate(run);
    run.hold(HALF, 10);
    const out = run.hold(TOP, 10);
    expect(run.reps).toBe(0);
    expect(out.notice).toContain("Zu flach");
  });

  test("bending the arms without lowering the body does not count", () => {
    const run = feed();
    calibrate(run);
    // Elbows bend hard, shoulders stay at the top: no drop signal at all.
    run.hold({ shoulderY: -0.45, elbowOut: 0.22 }, 20);
    run.hold(TOP, 10);
    expect(run.reps).toBe(0);
  });

  test("fast reps count when the bottom is held only two frames", () => {
    const run = feed();
    calibrate(run);
    for (let rep = 0; rep < 2; rep += 1) {
      run.ramp(TOP, BOTTOM, 5);
      run.hold(BOTTOM, 2);
      run.ramp(BOTTOM, TOP, 5);
      run.hold(TOP, 4);
    }
    expect(run.reps).toBe(2);
  });

  test("a short tracking loss keeps the half-finished rep", () => {
    const run = feed();
    calibrate(run);
    run.hold(BOTTOM, 6);
    run.lose(8);
    run.hold(BOTTOM, 3);
    run.hold(TOP, 10);
    expect(run.reps).toBe(1);
  });

  test("a long tracking loss drops the half-finished rep", () => {
    const run = feed();
    calibrate(run);
    run.hold(BOTTOM, 6);
    run.lose(60);
    run.hold(BOTTOM, 6);
    run.hold(TOP, 10);
    expect(run.reps).toBe(0);
  });

  test("sagging hips block the rep when the body line is visible", () => {
    const run = feed();
    calibrate(run);
    const bottom = run.hold({ ...BOTTOM, plank: "sag" }, 12);
    expect(bottom.ok).toBe(false);
    expect(bottom.hint).toContain("Hüfte");
    run.hold({ ...TOP, plank: "sag" }, 10);
    expect(run.reps).toBe(0);
  });

  test("a straight body line still counts", () => {
    const run = feed();
    calibrate(run);
    run.hold({ ...BOTTOM, plank: "straight" }, 10);
    run.hold({ ...TOP, plank: "straight" }, 10);
    expect(run.reps).toBe(1);
  });

  test("recalibrating mid-set requires holding the top again", () => {
    const run = feed();
    calibrate(run);
    run.session.resetCalibration();
    const during = run.hold(TOP, 5);
    expect(during.calibrating).toBe(true);
    run.hold(TOP, 40);
    run.hold(BOTTOM, 10);
    run.hold(TOP, 10);
    expect(run.reps).toBe(1);
  });
});

function signal(progress: number | null): Signals {
  return {
    ok: progress !== null,
    hint: progress === null ? "Step into the frame" : "",
    progress,
    angle: null,
    drop: null,
    plank: null,
    calibrating: false,
    trackingLoss: progress === null,
  };
}

describe("rep timing (engine only)", () => {
  test("one bottom frame is not a rep", () => {
    const engine = new RepEngine("pushup");
    engine.update(signal(0), 0);
    engine.update(signal(1), 100);
    engine.update(signal(0), 133);
    expect(engine.reps).toBe(0);
  });

  test("two bottom frames are a rep", () => {
    const engine = new RepEngine("pushup");
    engine.update(signal(0), 0);
    engine.update(signal(1), 100);
    engine.update(signal(1), 133);
    engine.update(signal(0), 166);
    expect(engine.reps).toBe(1);
  });

  test("reps closer than 400 ms collapse into one", () => {
    const engine = new RepEngine("pushup");
    engine.update(signal(0), 0);
    engine.update(signal(1), 50);
    engine.update(signal(1), 70);
    engine.update(signal(0), 90);
    engine.update(signal(1), 200);
    engine.update(signal(1), 220);
    engine.update(signal(0), 240);
    expect(engine.reps).toBe(1);
  });

  test("shallow dip reports a notice instead of a rep", () => {
    const engine = new RepEngine("pushup");
    engine.update(signal(0), 0);
    engine.update(signal(0.6), 100);
    engine.update(signal(0.6), 133);
    const out = engine.update(signal(0), 166);
    expect(engine.reps).toBe(0);
    expect(out.notice).toContain("Zu flach");
  });

  test("calibration shows a hint and never counts", () => {
    const engine = new RepEngine("pushup");
    const calibrating: Signals = { ...signal(null), ok: true, calibrating: true, hint: "Hold still" };
    const out = engine.update(calibrating, 100);
    expect(out.reps).toBe(0);
    expect(out.prompt).toBe("Hold still");
  });
});

describe("geometry", () => {
  test("straight line is 180 degrees", () => {
    const a = { x: 0, y: 0, z: 0, visibility: 1 };
    const b = { x: 1, y: 0, z: 0, visibility: 1 };
    const c = { x: 2, y: 0, z: 0, visibility: 1 };
    expect(angleAt3D(a, b, c)).toBeCloseTo(180, 5);
  });

  test("right angle is 90 degrees", () => {
    const a = { x: 0, y: 1, z: 0, visibility: 1 };
    const b = { x: 0, y: 0, z: 0, visibility: 1 };
    const c = { x: 1, y: 0, z: 0, visibility: 1 };
    expect(angleAt3D(a, b, c)).toBeCloseTo(90, 5);
  });
});
