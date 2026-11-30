import type { ActivityId } from "./types";

/**
 * Counting lives in this file and imports nothing from MediaPipe, so the whole
 * state machine can be unit-tested with synthetic landmark frames.
 * `pose.ts` only loads the model; the camera component feeds frames in here.
 */

export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

/* ------------------------------------------------------------------ maths */

export function isVisible(point: Landmark | undefined, min = 0.5): point is Landmark {
  return !!point && (point.visibility ?? 1) > min;
}

export function midPoint(a: Landmark | undefined, b: Landmark | undefined): Landmark | null {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, visibility: 1 };
}

export function distance3(a: Landmark, b: Landmark): number {
  return Math.hypot(a.x - b.x, a.y - b.y, a.z - b.z);
}

/** Angle in degrees at `b` between `a` and `c`. Straight = 180. */
export function angleAt3D(a: Landmark, b: Landmark, c: Landmark): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v1z = a.z - b.z;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const v2z = c.z - b.z;
  const m1 = Math.hypot(v1x, v1y, v1z);
  const m2 = Math.hypot(v2x, v2y, v2z);
  if (m1 < 1e-6 || m2 < 1e-6) return 180;
  const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y + v1z * v2z) / (m1 * m2)));
  return (Math.acos(cos) * 180) / Math.PI;
}

function mean(values: number[]): number | null {
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

function median(values: number[]): number {
  const sorted = [...values].sort((a, b) => a - b);
  const middle = Math.floor(sorted.length / 2);
  return sorted.length % 2 === 0 ? (sorted[middle - 1] + sorted[middle]) / 2 : sorted[middle];
}

export const clamp01 = (value: number): number => Math.max(0, Math.min(1, value));

/** Smoothing constant for an exponential filter at `cutoff` Hz. */
function alphaFor(cutoff: number, dt: number): number {
  const tau = 1 / (2 * Math.PI * cutoff);
  return 1 / (1 + tau / dt);
}

/**
 * One-Euro filter: heavy smoothing while the value is still, almost none
 * while it moves. Raw pose values flicker by several degrees per frame, which
 * is exactly what made the old thresholds fire randomly.
 */
export class OneEuroFilter {
  private value: number | null = null;
  private derivative = 0;
  private lastTime = Number.NEGATIVE_INFINITY;

  constructor(
    private readonly minCutoff = 2.5,
    private readonly beta = 0.08,
    private readonly dCutoff = 1,
  ) {}

  reset(): void {
    this.value = null;
    this.derivative = 0;
    this.lastTime = Number.NEGATIVE_INFINITY;
  }

  filter(value: number, nowMs: number): number {
    const time = nowMs / 1000;
    if (this.value === null || !Number.isFinite(this.lastTime)) {
      this.value = value;
      this.derivative = 0;
      this.lastTime = time;
      return value;
    }
    const dt = Math.max(0.001, time - this.lastTime);
    const rawDerivative = (value - this.value) / dt;
    this.derivative += alphaFor(this.dCutoff, dt) * (rawDerivative - this.derivative);
    const cutoff = this.minCutoff + this.beta * Math.abs(this.derivative);
    this.value += alphaFor(cutoff, dt) * (value - this.value);
    this.lastTime = time;
    return this.value;
  }
}

/* ------------------------------------------------------------- exercises */

/** Angle at the middle landmark of the first fully tracked triple. */
function jointAngle(
  image: Landmark[] | undefined,
  world: Landmark[] | undefined,
  [a, b, c]: [number, number, number],
): number | null {
  if (!image || !isVisible(image[a]) || !isVisible(image[b]) || !isVisible(image[c])) return null;
  const source = world && world[a] && world[b] && world[c] ? world : image;
  return angleAt3D(source[a], source[b], source[c]);
}

function averageJointAngle(
  image: Landmark[] | undefined,
  world: Landmark[] | undefined,
  sides: [number, number, number][],
): number | null {
  const values: number[] = [];
  for (const side of sides) {
    const value = jointAngle(image, world, side);
    if (value !== null) values.push(value);
  }
  return mean(values);
}

const ELBOWS: [number, number, number][] = [
  [11, 13, 15],
  [12, 14, 16],
];

const KNEES: [number, number, number][] = [
  [23, 25, 27],
  [24, 26, 28],
];

const PLANK_LINES: [number, number, number][] = [
  [11, 23, 27],
  [12, 24, 28],
];

/** Shoulder-to-hip distance in the picture: how much of the frame you fill. */
function bodySize(image: Landmark[]): number {
  const shoulders = midPoint(image[11], image[12]);
  const hips = midPoint(image[23], image[24]);
  if (!shoulders || !hips) return 0;
  return Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
}

/**
 * Plank check: straight line shoulder-hip-ankle. Only meaningful when the
 * torso is actually side-on in the picture — from the front the hips are
 * hidden behind the body, the model guesses them, and the angle is noise.
 * Front views are checked through the hands instead.
 */
function plankAngle(image: Landmark[] | undefined, world: Landmark[] | undefined): number | null {
  if (!image) return null;
  const shoulders = midPoint(image[11], image[12]);
  const hips = midPoint(image[23], image[24]);
  if (!shoulders || !hips) return null;
  const shoulderWidth = Math.hypot(image[11].x - image[12].x, image[11].y - image[12].y);
  const torso = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
  if (shoulderWidth < 0.02 || torso < shoulderWidth * 0.6) return null;

  const values: number[] = [];
  for (const [shoulder, hip, ankle] of PLANK_LINES) {
    if (!isVisible(image[shoulder], 0.65) || !isVisible(image[hip], 0.65) || !isVisible(image[ankle], 0.65)) continue;
    const source = world && world[shoulder] && world[hip] && world[ankle] ? world : image;
    values.push(angleAt3D(source[shoulder], source[hip], source[ankle]));
  }
  return mean(values);
}

/* ---------------------------------------------------------------- signals */

export interface Signals {
  ok: boolean;
  hint: string;
  /** 0 = fully extended/top, 1 = bottom. Values may overshoot; the meter clamps. */
  progress: number | null;
  angle: number | null;
  /** How far shoulders are above the hands, as a fraction of shoulder width. */
  drop: number | null;
  plank: number | null;
  calibrating: boolean;
  /** True when the pose is missing, so the last state may be held briefly. */
  trackingLoss: boolean;
}

export interface PushupCalibration {
  elbowTop: number;
  elbowDown: number;
  dropTop: number;
  dropBottom: number;
}

const CALIBRATION_MS = 1000;
const CALIBRATION_SPREAD = 14;

/**
 * Push-ups are counted from two independent signals, and both have to agree:
 * the elbow has to bend AND the shoulders have to actually travel down towards
 * the hands. Bending your arms in the air, kneeling, or sagging your hips
 * cannot satisfy both.
 */
export class PushupAnalyzer {
  private elbowFilter = new OneEuroFilter(3.5, 0.12);
  private dropFilter = new OneEuroFilter(2.5, 0.15);
  private calStartedAt: number | null = null;
  private calElbow: number[] = [];
  private calDrop: number[] = [];
  private wristHistory: { time: number; y: number }[] = [];
  private shoulderHistory: { time: number; y: number }[] = [];
  calibration: PushupCalibration | null = null;

  resetCalibration(): void {
    this.calibration = null;
    this.calStartedAt = null;
    this.calElbow = [];
    this.calDrop = [];
    this.elbowFilter.reset();
    this.dropFilter.reset();
  }

  update(image: Landmark[] | undefined, world: Landmark[] | undefined, nowMs: number): Signals {
    const empty: Signals = {
      ok: false,
      hint: "Ins Bild kommen",
      progress: null,
      angle: null,
      drop: null,
      plank: null,
      calibrating: this.calibration === null,
      trackingLoss: true,
    };
    if (!image || image.length < 33 || !world || world.length < 33) return empty;

    if (!isVisible(image[11]) || !isVisible(image[12])) {
      return { ...empty, hint: "Schultern ins Bild" };
    }
    const handsVisible = isVisible(image[15]) || isVisible(image[16]);
    if (!handsVisible) {
      return { ...empty, hint: "Hände ins Bild" };
    }
    if (bodySize(image) < 0.04) {
      return { ...empty, hint: "Komm näher an die Kamera" };
    }

    const rawElbow = averageJointAngle(image, world, ELBOWS);
    if (rawElbow === null) {
      return { ...empty, hint: "Arme und Hände ins Bild" };
    }
    const rawDrop = shoulderDrop(image, world);
    if (rawDrop === null) {
      return { ...empty, hint: "Hände auf den Boden" };
    }

    const elbow = this.elbowFilter.filter(rawElbow, nowMs);
    const drop = this.dropFilter.filter(rawDrop, nowMs);

    const plank = plankAngle(image, world);
    const handsMoving = this.handsMoveWithBody(image, nowMs);

    if (plank !== null && plank < 150) {
      return {
        ok: false,
        hint: "Hüfte in Linie – Po nicht hängen lassen",
        progress: null,
        angle: Math.round(elbow),
        drop,
        plank,
        calibrating: this.calibration === null,
        trackingLoss: false,
      };
    }
    if (plank === null && handsMoving) {
      return {
        ok: false,
        hint: "Hände bleiben am Boden",
        progress: null,
        angle: Math.round(elbow),
        drop,
        plank,
        calibrating: this.calibration === null,
        trackingLoss: false,
      };
    }

    if (!this.calibration) {
      const done = this.collectCalibration(elbow, drop, nowMs);
      if (done) return this.measure(elbow, drop, plank);
      return {
        ok: true,
        hint: "Oben ruhig halten – kalibriert",
        progress: null,
        angle: Math.round(elbow),
        drop,
        plank,
        calibrating: true,
        trackingLoss: false,
      };
    }

    return this.measure(elbow, drop, plank);
  }

  private collectCalibration(elbow: number, drop: number, nowMs: number): boolean {
    if (this.calStartedAt === null) {
      this.calStartedAt = nowMs;
      this.calElbow = [];
      this.calDrop = [];
    }
    this.calElbow.push(elbow);
    this.calDrop.push(drop);

    if (nowMs - this.calStartedAt < CALIBRATION_MS) return false;

    const spread = Math.max(...this.calElbow) - Math.min(...this.calElbow);
    const dropTop = median(this.calDrop);
    if (spread > CALIBRATION_SPREAD || dropTop < 0.2) {
      // Still moving, or hands not clearly below the shoulders: start over.
      this.calStartedAt = null;
      return false;
    }

    const elbowTop = median(this.calElbow);
    this.calibration = {
      elbowTop,
      elbowDown: Math.min(120, Math.max(55, elbowTop - 55)),
      dropTop,
      dropBottom: Math.max(0.05, dropTop * 0.35),
    };
    return true;
  }

  private measure(elbow: number, drop: number, plank: number | null): Signals {
    const calibration = this.calibration;
    if (!calibration) {
      return {
        ok: true,
        hint: "Oben ruhig halten – kalibriert",
        progress: null,
        angle: Math.round(elbow),
        drop,
        plank,
        calibrating: true,
        trackingLoss: false,
      };
    }
    const elbowProgress =
      (calibration.elbowTop - elbow) / Math.max(8, calibration.elbowTop - calibration.elbowDown);
    const dropProgress =
      (calibration.dropTop - drop) / Math.max(0.05, calibration.dropTop - calibration.dropBottom);
    return {
      ok: true,
      hint: "",
      progress: Math.min(elbowProgress, dropProgress),
      angle: Math.round(elbow),
      drop,
      plank,
      calibrating: false,
      trackingLoss: false,
    };
  }

  /**
   * From the front the hips are not visible, so the plank is checked the other
   * way round: the hands are planted, the shoulders travel. If both move by
   * the same amount, the person is not doing a push-up.
   */
  private handsMoveWithBody(image: Landmark[], nowMs: number): boolean {
    const wrist = midPoint(image[15], image[16]);
    const shoulder = midPoint(image[11], image[12]);
    if (!wrist || !shoulder) return false;
    this.wristHistory.push({ time: nowMs, y: wrist.y });
    this.shoulderHistory.push({ time: nowMs, y: shoulder.y });
    while (this.wristHistory.length > 2 && nowMs - this.wristHistory[0].time > 1000) {
      this.wristHistory.shift();
      this.shoulderHistory.shift();
    }
    if (this.wristHistory.length < 8) return false;
    const wristRange = spread(this.wristHistory.map((entry) => entry.y));
    const shoulderRange = spread(this.shoulderHistory.map((entry) => entry.y));
    return wristRange > 0.045 && wristRange > shoulderRange * 0.6;
  }
}

function spread(values: number[]): number {
  return Math.max(...values) - Math.min(...values);
}

/**
 * Shoulder-to-hand distance measured vertically, divided by shoulder width.
 * World landmarks are true metres, so this does not care how far the phone is
 * or how big the person looks. Falls back to the picture when the model only
 * gives 2D.
 */
function shoulderDrop(image: Landmark[], world: Landmark[]): number | null {
  const worldShoulders = midPoint(world[11], world[12]);
  const worldWrist = midPoint(world[15], world[16]);
  const width = world[11] && world[12] ? distance3(world[11], world[12]) : 0;
  if (worldShoulders && worldWrist && width > 0.12) {
    return Math.abs(worldShoulders.y - worldWrist.y) / width;
  }
  const shoulders = midPoint(image[11], image[12]);
  const wrist = midPoint(image[15], image[16]);
  const imageWidth = image[11] && image[12] ? Math.hypot(image[11].x - image[12].x, image[11].y - image[12].y) : 0;
  if (!shoulders || !wrist || imageWidth < 0.02) return null;
  return Math.abs(shoulders.y - wrist.y) / imageWidth;
}

/** Squats and pull-ups: one joint angle, fixed thresholds as before. */
const RANGES: Record<"squat" | "pullup", { down: number; up: number }> = {
  squat: { down: 105, up: 158 },
  pullup: { down: 90, up: 148 },
};

export class AngleAnalyzer {
  private filter = new OneEuroFilter(3, 0.08);

  constructor(private readonly activity: "squat" | "pullup") {}

  update(image: Landmark[] | undefined, world: Landmark[] | undefined, nowMs: number): Signals {
    const empty: Signals = {
      ok: false,
      hint: "",
      progress: null,
      angle: null,
      drop: null,
      plank: null,
      calibrating: false,
      trackingLoss: true,
    };
    if (!image || image.length < 33) return { ...empty, hint: "Vor die Kamera stellen" };
    if (bodySize(image) < 0.04) return { ...empty, hint: "Komm näher an die Kamera" };

    if (this.activity === "squat") {
      const angle = averageJointAngle(image, world, KNEES);
      if (angle === null) {
        return { ...empty, hint: "Zurücktreten: Hüfte, Knie, Füße ins Bild" };
      }
      return this.read(angle, nowMs);
    }

    const angle = averageJointAngle(image, world, ELBOWS);
    if (angle === null) return { ...empty, hint: "Hände und Schultern ins Bild" };
    return this.read(angle, nowMs);
  }

  private read(angle: number, nowMs: number): Signals {
    const range = RANGES[this.activity];
    const smooth = this.filter.filter(angle, nowMs);
    const span = Math.max(1, range.up - range.down);
    return {
      ok: true,
      hint: "",
      progress: (range.up - smooth) / span,
      angle: Math.round(smooth),
      drop: null,
      plank: null,
      calibrating: false,
      trackingLoss: false,
    };
  }
}

/* --------------------------------------------------------------- counter */

export type Phase = "top" | "bottom" | "unknown";

export interface CounterOutput {
  reps: number;
  phase: Phase;
  /** 0..100 progress of the movement (0 = extended, 100 = bottom). */
  meter: number | null;
  hint: string;
  ok: boolean;
  angle: number | null;
  drop: number | null;
  progress: number | null;
  prompt: string;
  /** Transient message such as "Too shallow — not counted". */
  notice: string;
  calibrating: boolean;
}

/** How far down counts as "bottom", per activity, in progress units. */
const DOWN_AT: Record<ActivityId, number> = { pushup: 0.85, squat: 1, pullup: 1 };
const UP_AT: Record<ActivityId, number> = { pushup: 0.3, squat: 0, pullup: 0 };
/** A rep needs the bottom seen in at least two frames — fast reps still count. */
const MIN_BOTTOM_FRAMES = 2;
const MIN_REP_GAP_MS = 400;
/** Hints survive brief tracking dropouts; only 1.5 s drops the half rep. */
const BRIDGE_MS = 1500;
/** Peaking in this band without reaching the bottom = a rep that didn't happen. */
const SHALLOW_AT = 0.5;
const NOTICE_MS = 1600;

export const PROMPTS: Record<ActivityId, { top: string; bottom: string; start: string }> = {
  pushup: {
    top: "Tiefer runter",
    bottom: "Ganz hoch – Arme strecken",
    start: "Plank, Blick zur Kamera",
  },
  squat: {
    top: "Runter, bis die Oberschenkel waagerecht sind",
    bottom: "Ganz aufstehen",
    start: "Aufrecht stehen, Kopf bis Füße im Bild",
  },
  pullup: {
    top: "Hochziehen, Ellenbogen beugen",
    bottom: "Langsam ablassen, Arme strecken",
    start: "Am Holm hängen, Arme lang",
  },
};

export const TIPS: Record<ActivityId, string[]> = {
  pushup: [
    "Handy auf den Boden, an etwas angelehnt, eine Armlänge entfernt.",
    "Plank davor, Hände unter den Schultern, beide Hände im Bild.",
    "Eine Sekunde oben halten – die App kalibriert auf deine Arme.",
    "Runter, bis die Brust fast den Boden berührt, dann ganz hoch.",
  ],
  squat: [
    "Handy etwa 2 m entfernt aufstellen, ganzer Körper im Bild.",
    "Aufrecht hinstellen, Füße schulterbreit, Blick zur Kamera.",
    "Runter, bis die Oberschenkel waagerecht sind, dann ganz aufstehen.",
  ],
  pullup: [
    "Handy vor der Stange, Hände und Schultern im Bild.",
    "Mit gestreckten Armen hängen.",
    "Hochziehen, bis die Ellenbogen ganz gebeugt sind, dann ganz ablassen.",
  ],
};

/**
 * Turns per-frame signals into reps. Pure time-based state machine, so it can
 * be driven by synthetic frames in tests:
 *  - bottom must be seen in >= 2 frames (not 300 ms), so quick reps count,
 *  - two reps are always >= 400 ms apart,
 *  - a short tracking loss holds the last state for 1.5 s,
 *  - peaking between "almost" and "down" reports a shallow rep instead of
 *    counting it.
 */
export class RepEngine {
  reps = 0;
  phase: Phase = "unknown";
  private bottomFrames = 0;
  private armed = false;
  private lastRepAt = Number.NEGATIVE_INFINITY;
  private lastGoodAt: number | null = null;
  private lastMeter: number | null = null;
  private lastProgress: number | null = null;
  private shallowPeak = 0;
  private notice = "";
  private noticeUntil = 0;

  constructor(private readonly activity: ActivityId) {}

  update(signals: Signals, nowMs: number): CounterOutput {
    if (!signals.ok || signals.progress === null) {
      const stale = this.lastGoodAt === null || nowMs - this.lastGoodAt > BRIDGE_MS;
      if (signals.trackingLoss && !stale) {
        // A single dropped frame is not a reason to shout at the user: keep the
        // last state and prompt until the bridge expires.
        const bridged: Signals = { ...signals, ok: true, hint: "", progress: this.lastProgress, trackingLoss: false };
        return this.output(bridged, nowMs, this.lastMeter);
      }
      if (stale) {
        this.phase = "unknown";
        this.bottomFrames = 0;
        this.armed = false;
        this.shallowPeak = 0;
        this.lastProgress = null;
      }
      return this.output(signals, nowMs, this.lastMeter);
    }
    this.lastGoodAt = nowMs;
    this.lastProgress = signals.progress;

    const progress = signals.progress;
    const down = DOWN_AT[this.activity];
    const up = UP_AT[this.activity];
    const meter = Math.round(Math.max(0, Math.min(100, progress * 100)));
    this.lastMeter = meter;

    if (progress >= down) {
      if (this.phase !== "bottom") {
        this.phase = "bottom";
        this.bottomFrames = 1;
      } else {
        this.bottomFrames += 1;
      }
      this.shallowPeak = 0;
    } else if (this.phase === "bottom" && progress <= up) {
      const held = this.bottomFrames >= MIN_BOTTOM_FRAMES;
      const rested = nowMs - this.lastRepAt >= MIN_REP_GAP_MS;
      if (this.armed && held && rested) {
        this.reps += 1;
        this.lastRepAt = nowMs;
      }
      this.phase = "top";
      this.armed = true;
      this.shallowPeak = 0;
      this.bottomFrames = 0;
    } else if (progress <= up) {
      if (this.phase === "unknown") this.armed = true;
      if (this.shallowPeak >= SHALLOW_AT) {
        this.notice = "Zu flach – nicht gezählt";
        this.noticeUntil = nowMs + NOTICE_MS;
      }
      this.phase = "top";
      this.armed = true;
      this.shallowPeak = 0;
      this.bottomFrames = 0;
    } else if (this.phase !== "bottom") {
      this.shallowPeak = Math.max(this.shallowPeak, progress);
    }

    return this.output(signals, nowMs, meter);
  }

  resetCalibrationHint(): void {
    this.notice = "";
    this.noticeUntil = 0;
  }

  private output(signals: Signals, nowMs: number, meter: number | null): CounterOutput {
    const words = PROMPTS[this.activity];
    const prompt = this.phase === "bottom" ? words.bottom : this.phase === "top" ? words.top : words.start;
    return {
      reps: this.reps,
      phase: this.phase,
      meter,
      hint: signals.hint,
      ok: signals.ok && signals.progress !== null,
      angle: signals.angle,
      drop: signals.drop,
      progress: signals.progress,
      prompt: signals.hint || prompt,
      notice: nowMs < this.noticeUntil ? this.notice : "",
      calibrating: signals.calibrating,
    };
  }
}

/* --------------------------------------------------------------- session */

/** One exercise session: analyzer in front, rep state machine behind. */
export class RepSession {
  readonly engine: RepEngine;
  private analyzer: PushupAnalyzer | AngleAnalyzer;

  constructor(activity: ActivityId) {
    this.engine = new RepEngine(activity);
    this.analyzer = activity === "pushup" ? new PushupAnalyzer() : new AngleAnalyzer(activity);
  }

  get reps(): number {
    return this.engine.reps;
  }

  get calibrated(): boolean {
    return !(this.analyzer instanceof PushupAnalyzer) || this.analyzer.calibration !== null;
  }

  resetCalibration(): void {
    if (this.analyzer instanceof PushupAnalyzer) {
      this.analyzer.resetCalibration();
      this.engine.resetCalibrationHint();
    }
  }

  update(image: Landmark[] | undefined, world: Landmark[] | undefined, nowMs: number): CounterOutput {
    return this.engine.update(this.analyzer.update(image, world, nowMs), nowMs);
  }
}
