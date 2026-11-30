import { describe, expect, test } from "bun:test";
import {
  RepEngine,
  RepSession,
  angleAt2D,
  type Landmark,
  type PushupDepth,
  type Signals,
} from "../src/lib/counting";

/**
 * Synthetic push-up frames. The arm is built from three points, so the elbow
 * really bends when the shoulders come down towards the planted hands:
 *   shoulder at (0, shoulderY), hands fixed on the floor at y = 0,
 *   elbow halfway down, pushed out sideways by `elbowOut`.
 * The nose rides with the shoulders, exactly like a real head does.
 * Legs are optional and deliberately meaningless: from the front the model
 * guesses them, so none of them may change the count.
 */

interface Pose {
  /** Height of the shoulders above the hands, in metres (negative = above). */
  shoulderY: number;
  /** How far the elbow bows out; bigger = more bent. */
  elbowOut: number;
  /** Nose below its normal place: the head moves, the arms stay. */
  noseDrop?: number;
  /** Hips, knees and ankles visible and all over the place. */
  legs?: boolean;
}

function blank(): Landmark[] {
  return Array.from({ length: 33 }, () => ({ x: 0, y: 0, z: 0, visibility: 0 }));
}

function makeFrame({ shoulderY, elbowOut, noseDrop = 0, legs = false }: Pose) {
  const image = blank();
  const world = blank();

  const set = (index: number, wx: number, wy: number, visibility = 0.95) => {
    world[index] = { x: wx, y: wy, z: 0, visibility };
    image[index] = { x: 0.5 + wx * 0.9, y: 0.55 + wy * 0.9, z: 0, visibility };
  };

  set(0, 0, shoulderY - 0.12 + noseDrop);

  const shoulderX = 0.21;
  set(11, -shoulderX, shoulderY);
  set(12, shoulderX, shoulderY);

  for (const sign of [-1, 1]) {
    const elbow = sign < 0 ? 13 : 14;
    const wrist = sign < 0 ? 15 : 16;
    set(elbow, sign * (shoulderX - 0.02 + elbowOut), shoulderY / 2);
    set(wrist, sign * (shoulderX - 0.03), 0);
  }

  if (legs) {
    // A body line that would have blocked the old plank check.
    set(23, -0.6, shoulderY + 1.4);
    set(24, 0.6, shoulderY + 1.4);
    set(25, -0.9, shoulderY + 0.3);
    set(26, 0.9, shoulderY + 0.3);
    set(27, -1.2, shoulderY + 1.9);
    set(28, 1.2, shoulderY + 1.9);
  }

  return { image, world };
}

function feed(depth: PushupDepth = "easy") {
  const session = new RepSession("pushup", depth);
  let now = 0;
  let last = session.update(undefined, undefined, 0);

  return {
    session,
    /** Show a pose for `frames` video frames (33 ms each). */
    hold(pose: Pose, frames = 10, step = 33) {
      for (let i = 0; i < frames; i += 1) {
        now += step;
        const { image, world } = makeFrame(pose);
        last = session.update(image, world, now);
      }
      return last;
    },
    /** Move smoothly from one pose to another, like a real repetition. */
    ramp(from: Pose, to: Pose, frames = 5, step = 33) {
      for (let i = 1; i <= frames; i += 1) {
        now += step;
        const t = i / frames;
        const pose: Pose = {
          shoulderY: from.shoulderY + (to.shoulderY - from.shoulderY) * t,
          elbowOut: from.elbowOut + (to.elbowOut - from.elbowOut) * t,
          noseDrop: to.noseDrop ?? from.noseDrop,
          legs: to.legs ?? from.legs,
        };
        const { image, world } = makeFrame(pose);
        last = session.update(image, world, now);
      }
      return last;
    },
    /** Drop tracking entirely for `frames` frames. */
    lose(frames = 5, step = 33) {
      for (let i = 0; i < frames; i += 1) {
        now += step;
        last = session.update(undefined, undefined, now);
      }
      return last;
    },
    get reps() {
      return session.reps;
    },
    get last() {
      return last;
    },
  };
}

type Run = ReturnType<typeof feed>;

const TOP: Pose = { shoulderY: -0.45, elbowOut: 0.02 };
const HALF: Pose = { shoulderY: -0.3, elbowOut: 0.1 };
const DEEP: Pose = { shoulderY: -0.22, elbowOut: 0.16 };
const BOTTOM: Pose = { shoulderY: -0.15, elbowOut: 0.22 };

function calibrate(run: Run) {
  run.hold(TOP, 40);
}

describe("push-up counting", () => {
  test("a full rep counts once", () => {
    const run = feed();
    calibrate(run);
    run.hold(BOTTOM, 12);
    run.hold(TOP, 12);
    expect(run.reps).toBe(1);
  });

  test("a half rep counts at the easy depth", () => {
    const run = feed("easy");
    calibrate(run);
    run.hold(HALF, 12);
    run.hold(TOP, 12);
    expect(run.reps).toBe(1);
  });

  test("a deep rep counts at the normal depth", () => {
    const run = feed("normal");
    calibrate(run);
    run.hold(DEEP, 12);
    run.hold(TOP, 12);
    expect(run.reps).toBe(1);
  });

  test("a half rep is too shallow at the strict depth", () => {
    const run = feed("strict");
    calibrate(run);
    const down = run.hold(HALF, 12);
    // It really is a real dip, just not a deep one.
    expect(down.progress ?? 0).toBeGreaterThan(0.4);
    const up = run.hold(TOP, 12);
    expect(run.reps).toBe(0);
    expect(up.notice).toContain("Zu flach");
  });

  test("bending the arms without lowering the head does not count", () => {
    const run = feed();
    calibrate(run);
    // Elbows bend hard, the head stays where it is: only one signal moved.
    run.hold({ shoulderY: -0.45, elbowOut: 0.22 }, 16);
    run.hold(TOP, 12);
    expect(run.reps).toBe(0);
  });

  test("nodding the head without bending the arms does not count", () => {
    const run = feed();
    calibrate(run);
    run.hold({ ...TOP, noseDrop: 0.5 }, 16);
    run.hold(TOP, 12);
    expect(run.reps).toBe(0);
  });

  test("legs out of frame or in strange places do not matter", () => {
    const run = feed();
    calibrate(run);
    run.hold({ ...BOTTOM, legs: true }, 12);
    run.hold({ ...TOP, legs: true }, 12);
    expect(run.reps).toBe(1);
  });

  test("calibration needs only a short moment at the top", () => {
    const run = feed();
    const first = run.hold(TOP, 5);
    expect(first.calibrating).toBe(true);
    run.hold(TOP, 40);
    const after = run.hold(TOP, 2);
    expect(after.calibrating).toBe(false);
    expect(after.calibration).not.toBeNull();
  });

  test("a little wobble at the top still calibrates", () => {
    const run = feed();
    for (let i = 0; i < 12; i += 1) {
      run.hold({ shoulderY: -0.45 - (i % 2) * 0.01, elbowOut: 0.02 + (i % 2) * 0.01 }, 3);
    }
    expect(run.last.calibrating).toBe(false);
  });

  test("three seconds of movement calibrates with ordinary values instead of hanging", () => {
    const run = feed();
    for (let i = 0; i < 16; i += 1) {
      run.hold(TOP, 8);
      run.hold(HALF, 8);
    }
    expect(run.last.calibrating).toBe(false);
    expect(run.last.calibration).not.toBeNull();
    const elbowTop = run.last.calibration?.elbowTop ?? 0;
    expect(elbowTop).toBeGreaterThan(140);
    expect(elbowTop).toBeLessThanOrEqual(180);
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
    run.hold(BOTTOM, 8);
    run.lose(8);
    run.hold(BOTTOM, 4);
    run.hold(TOP, 12);
    expect(run.reps).toBe(1);
  });

  test("a long tracking loss drops the half-finished rep", () => {
    const run = feed();
    calibrate(run);
    run.hold(BOTTOM, 8);
    run.lose(60);
    run.hold(BOTTOM, 8);
    run.hold(TOP, 12);
    expect(run.reps).toBe(0);
  });

  test("recalibrating mid-set requires holding the top again", () => {
    const run = feed();
    calibrate(run);
    run.session.resetCalibration();
    const during = run.hold(TOP, 5);
    expect(during.calibrating).toBe(true);
    run.hold(TOP, 40);
    run.hold(BOTTOM, 12);
    run.hold(TOP, 12);
    expect(run.reps).toBe(1);
  });

  test("the depth can change without restarting the camera", () => {
    const run = feed("strict");
    calibrate(run);
    run.hold(HALF, 12);
    run.hold(TOP, 12);
    expect(run.reps).toBe(0);
    run.session.setDepth("easy");
    run.hold(HALF, 12);
    run.hold(TOP, 12);
    expect(run.reps).toBe(1);
  });

  test("calibration learns the bottom from real reps", () => {
    const run = feed();
    calibrate(run);
    const before = run.last.calibration;
    expect(before).not.toBeNull();
    // The analyzer keeps editing the same object, so copy the numbers now.
    const elbowDownBefore = before!.elbowDown;
    const dropBottomBefore = before!.dropBottom;
    run.hold(BOTTOM, 12);
    run.hold(TOP, 12);
    const learned = run.last.calibration;
    expect(learned).not.toBeNull();
    // The first real bottom was much lower than the guessed one.
    expect(learned!.elbowDown).toBeLessThan(elbowDownBefore);
    // dropBottom moved towards the dip it actually saw (~0.64), either way.
    const realDip = 0.643;
    expect(Math.abs(learned!.dropBottom - realDip)).toBeLessThan(Math.abs(dropBottomBefore - realDip));
  });
});

function signal(progress: number | null, extra: Partial<Signals> = {}): Signals {
  return {
    ok: progress !== null,
    hint: progress === null ? "Ins Bild kommen" : "",
    progress,
    angle: null,
    drop: null,
    calibrating: false,
    trackingLoss: progress === null,
    ...extra,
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

  test("a rep only counts when both signals moved", () => {
    const engine = new RepEngine("pushup");
    engine.update(signal(0), 0);
    engine.update(signal(0.9, { gate: false, angle: 60 }), 100);
    engine.update(signal(0.9, { gate: false, angle: 60 }), 133);
    engine.update(signal(0), 166);
    expect(engine.reps).toBe(0);
  });

  test("a nodding head alone is no rep, however far it travels", () => {
    const engine = new RepEngine("pushup");
    engine.update(signal(0), 0);
    engine.update(signal(0.95, { angle: 170 }), 100);
    engine.update(signal(0.95, { angle: 170 }), 133);
    engine.update(signal(0), 166);
    expect(engine.reps).toBe(0);
  });

  test("a dip below a quarter does not warn", () => {
    const engine = new RepEngine("pushup");
    engine.update(signal(0), 0);
    engine.update(signal(0.2), 100);
    engine.update(signal(0.2), 133);
    const out = engine.update(signal(0), 166);
    expect(engine.reps).toBe(0);
    expect(out.notice).toBe("");
  });

  test("a dip between a quarter and the depth still warns", () => {
    const engine = new RepEngine("pushup");
    engine.update(signal(0), 0);
    engine.update(signal(0.35), 100);
    engine.update(signal(0.35), 133);
    const out = engine.update(signal(0), 166);
    expect(engine.reps).toBe(0);
    expect(out.notice).toContain("Zu flach");
  });

  test("calibration shows a hint and never counts", () => {
    const engine = new RepEngine("pushup");
    const calibrating: Signals = { ...signal(null), ok: true, calibrating: true, hint: "Oben ruhig halten" };
    const out = engine.update(calibrating, 100);
    expect(out.reps).toBe(0);
    expect(out.prompt).toBe("Oben ruhig halten");
    expect(out.calibrating).toBe(true);
  });
});

describe("geometry", () => {
  test("straight line is 180 degrees in the picture", () => {
    const a = { x: 0, y: 0, z: 0, visibility: 1 };
    const b = { x: 1, y: 0, z: 0, visibility: 1 };
    const c = { x: 2, y: 0, z: 0, visibility: 1 };
    expect(angleAt2D(a, b, c)).toBeCloseTo(180, 5);
  });

  test("right angle is 90 degrees in the picture", () => {
    const a = { x: 0, y: 1, z: 0, visibility: 1 };
    const b = { x: 0, y: 0, z: 0, visibility: 1 };
    const c = { x: 1, y: 0, z: 0, visibility: 1 };
    expect(angleAt2D(a, b, c)).toBeCloseTo(90, 5);
  });

  test("guessed depth does not bend the arm angle", () => {
    const a = { x: 0, y: 1, z: 0, visibility: 1 };
    const b = { x: 0, y: 0, z: 0.4, visibility: 1 };
    const c = { x: 1, y: 0, z: 0, visibility: 1 };
    expect(angleAt2D(a, b, c)).toBeCloseTo(90, 5);
  });
});
