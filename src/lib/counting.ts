import type { ActivityId, PushupDepth } from "./types";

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

/**
 * Angle in degrees at `b`, from the picture only. Depth is left out: from the
 * front the model guesses it, and a guessed z bends the arm in the wrong place.
 */
export function angleAt2D(a: Landmark, b: Landmark, c: Landmark): number {
  const v1x = a.x - b.x;
  const v1y = a.y - b.y;
  const v2x = c.x - b.x;
  const v2y = c.y - b.y;
  const m1 = Math.hypot(v1x, v1y);
  const m2 = Math.hypot(v2x, v2y);
  if (m1 < 1e-6 || m2 < 1e-6) return 180;
  const cos = Math.min(1, Math.max(-1, (v1x * v2x + v1y * v2y) / (m1 * m2)));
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

/** Shoulder-to-hip distance in the picture: how much of the frame you fill. */
function bodySize(image: Landmark[]): number {
  const shoulders = midPoint(image[11], image[12]);
  const hips = midPoint(image[23], image[24]);
  if (!shoulders || !hips) return 0;
  return Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
}

/* ---------------------------------------------------------------- signals */

export interface Signals {
  ok: boolean;
  hint: string;
  /** 0 = fully extended/top, 1 = bottom. Values may overshoot; the meter clamps. */
  progress: number | null;
  /** Elbow angle in degrees, averaged over the visible arms. */
  angle: number | null;
  /** Nose-to-hands distance in shoulder widths: how far the head travelled. */
  drop: number | null;
  calibrating: boolean;
  /** True when the pose is missing, so the last state may be held briefly. */
  trackingLoss: boolean;
  /** Push-ups: arms and head both show a real share of the movement. */
  gate?: boolean;
  calibration?: PushupCalibration | null;
}

export interface PushupCalibration {
  elbowTop: number;
  elbowDown: number;
  dropTop: number;
  dropBottom: number;
}

export interface DepthLevel {
  id: PushupDepth;
  label: string;
  /** Share of your own movement range that counts as "down". */
  progress: number;
  /** Elbow angle that has to be reached as well. */
  elbow: number;
  hint: string;
}

/** `types.ts` holds the id, so the choice can be stored as plain JSON. */
export const PUSHUP_DEPTHS: Record<PushupDepth, DepthLevel> = {
  easy: { id: "easy", label: "Leicht", progress: 0.45, elbow: 125, hint: "Halbe Liegestütze reichen." },
  normal: { id: "normal", label: "Normal", progress: 0.65, elbow: 100, hint: "Brust deutlich Richtung Boden." },
  strict: { id: "strict", label: "Streng", progress: 0.85, elbow: 90, hint: "Fast bis zum Boden." },
};

const CALIBRATION_MS = 600;
const CALIBRATION_SPREAD = 28;
const CALIBRATION_GIVE_UP_MS = 3000;
/** Fallback when nobody holds still: ordinary values instead of waiting. */
const DEFAULT_ELBOW_TOP = 165;
const DEFAULT_DROP_TOP = 0.55;
/** The head is the bigger half of a push-up: the body travels, the arms bend. */
const HEAD_SHARE = 0.6;
/** Each signal has to show this share itself, so one alone cannot fake a rep. */
const MIN_SIGNAL = 0.3;
const TOP_WINDOW_MS = 1500;
/** Only a real rep teaches the bottom; a half dip changes nothing. */
const DIP_MIN_PROGRESS = 0.6;

/**
 * Push-ups are counted from the arms and the head only, both in the picture:
 * the elbow has to bend AND the head has to travel down towards the hands.
 * Legs, hips and the plank line are deliberately ignored — from the front the
 * pose model guesses them, and a sagging hip is not what makes a push-up.
 */
export class PushupAnalyzer {
  private elbowFilter = new OneEuroFilter(3.5, 0.12);
  private dropFilter = new OneEuroFilter(2.5, 0.15);
  private calWindowStart: number | null = null;
  private calFirstStart: number | null = null;
  private calElbow: number[] = [];
  private calDrop: number[] = [];
  private topSamples: { time: number; elbow: number; drop: number }[] = [];
  private dipElbow = Number.POSITIVE_INFINITY;
  private dipDrop = Number.POSITIVE_INFINITY;
  private dipProgress = 0;
  private dips: { elbow: number; drop: number }[] = [];
  private wristHistory: { time: number; y: number }[] = [];
  private shoulderHistory: { time: number; y: number }[] = [];
  calibration: PushupCalibration | null = null;

  resetCalibration(): void {
    this.calibration = null;
    this.calWindowStart = null;
    this.calFirstStart = null;
    this.calElbow = [];
    this.calDrop = [];
    this.topSamples = [];
    this.dips = [];
    this.resetDip();
    this.wristHistory = [];
    this.shoulderHistory = [];
    this.elbowFilter.reset();
    this.dropFilter.reset();
  }

  /** `world` is ignored on purpose: depth is too noisy from the front. */
  update(image: Landmark[] | undefined, _world: Landmark[] | undefined, nowMs: number): Signals {
    const empty: Signals = {
      ok: false,
      hint: "Ins Bild kommen",
      progress: null,
      angle: null,
      drop: null,
      calibrating: this.calibration === null,
      trackingLoss: true,
    };
    if (!image || image.length < 33) return empty;
    if (!isVisible(image[11]) || !isVisible(image[12])) {
      return { ...empty, hint: "Schultern ins Bild" };
    }
    if (shoulderWidth(image) < 0.03) {
      return { ...empty, hint: "Komm näher an die Kamera" };
    }
    if (!isVisible(image[0])) {
      return { ...empty, hint: "Kopf ins Bild" };
    }

    const rawElbow = averageElbowAngle(image);
    if (rawElbow === null) {
      return { ...empty, hint: "Arme und Hände ins Bild" };
    }
    const rawDrop = headDrop(image);
    if (rawDrop === null) {
      return { ...empty, hint: "Hände ins Bild" };
    }

    const elbow = this.elbowFilter.filter(rawElbow, nowMs);
    const drop = this.dropFilter.filter(rawDrop, nowMs);
    const base: Signals = {
      ok: true,
      hint: "",
      progress: null,
      angle: Math.round(elbow),
      drop,
      calibrating: this.calibration === null,
      trackingLoss: false,
      gate: true,
      calibration: this.calibration,
    };

    if (this.handsMoveWithBody(image, nowMs)) {
      return { ...base, ok: false, hint: "Hände bleiben am Boden" };
    }

    if (!this.calibration) {
      if (this.collectCalibration(elbow, drop, nowMs) === "pending") {
        return { ...base, hint: "Oben ruhig halten" };
      }
    }
    return this.measure(elbow, drop, nowMs);
  }

  /**
   * 0.6 s at the top is enough. A little wobble is fine; if it still does not
   * settle after 3 s, ordinary values take over so nothing hangs.
   */
  private collectCalibration(elbow: number, drop: number, nowMs: number): "pending" | "ready" {
    if (this.calWindowStart === null) {
      this.calWindowStart = nowMs;
      if (this.calFirstStart === null) this.calFirstStart = nowMs;
      this.calElbow = [];
      this.calDrop = [];
    }
    this.calElbow.push(elbow);
    this.calDrop.push(drop);
    if (nowMs - this.calWindowStart < CALIBRATION_MS) return "pending";

    const dropTop = median(this.calDrop);
    if (spread(this.calElbow) <= CALIBRATION_SPREAD && dropTop >= 0.2) {
      this.startCalibration(median(this.calElbow), dropTop);
      return "ready";
    }
    if (nowMs - (this.calFirstStart ?? nowMs) >= CALIBRATION_GIVE_UP_MS) {
      this.startCalibration(DEFAULT_ELBOW_TOP, DEFAULT_DROP_TOP);
      return "ready";
    }
    // Too much movement: look at a fresh window, still inside the 3 s budget.
    this.calWindowStart = null;
    return "pending";
  }

  private startCalibration(elbowTop: number, dropTop: number): void {
    this.calibration = {
      elbowTop,
      elbowDown: Math.max(40, elbowTop - 100),
      dropTop,
      dropBottom: Math.max(0.05, dropTop * 0.45),
    };
    this.dips = [];
    this.resetDip();
  }

  private resetDip(): void {
    this.dipElbow = Number.POSITIVE_INFINITY;
    this.dipDrop = Number.POSITIVE_INFINITY;
    this.dipProgress = 0;
  }

  private measure(elbow: number, drop: number, nowMs: number): Signals {
    const calibration = this.calibration;
    if (!calibration) {
      return {
        ok: true,
        hint: "Oben ruhig halten",
        progress: null,
        angle: Math.round(elbow),
        drop,
        calibrating: true,
        trackingLoss: false,
      };
    }
    const arm = clamp01(
      (calibration.elbowTop - elbow) / Math.max(12, calibration.elbowTop - calibration.elbowDown),
    );
    const head = clamp01(
      (calibration.dropTop - drop) / Math.max(0.06, calibration.dropTop - calibration.dropBottom),
    );
    const progress = HEAD_SHARE * head + (1 - HEAD_SHARE) * arm;
    this.learn(elbow, drop, progress, nowMs);
    return {
      ok: true,
      hint: "",
      progress,
      angle: Math.round(elbow),
      drop,
      calibrating: false,
      trackingLoss: false,
      gate: arm >= MIN_SIGNAL && head >= MIN_SIGNAL,
      calibration: this.calibration,
    };
  }

  /**
   * The thresholds follow your own movement: the highest values of the last
   * seconds are "up", the mean of the deepest points of the last three proper
   * reps is "down". Both glide, so no fixed range has to fit everybody.
   */
  private learn(elbow: number, drop: number, progress: number, nowMs: number): void {
    const calibration = this.calibration;
    if (!calibration) return;

    this.topSamples.push({ time: nowMs, elbow, drop });
    while (this.topSamples.length > 2 && nowMs - this.topSamples[0].time > TOP_WINDOW_MS) {
      this.topSamples.shift();
    }

    if (progress < 0.2) {
      const topElbow = Math.max(...this.topSamples.map((sample) => sample.elbow));
      const topDrop = Math.max(...this.topSamples.map((sample) => sample.drop));
      calibration.elbowTop += 0.12 * (topElbow - calibration.elbowTop);
      calibration.dropTop += 0.12 * (topDrop - calibration.dropTop);
      calibration.elbowTop = Math.max(calibration.elbowTop, calibration.elbowDown + 25);
      calibration.dropTop = Math.max(calibration.dropTop, calibration.dropBottom + 0.08);
    }

    if (progress > 0.35) {
      this.dipElbow = Math.min(this.dipElbow, elbow);
      this.dipDrop = Math.min(this.dipDrop, drop);
      this.dipProgress = Math.max(this.dipProgress, progress);
      return;
    }

    if (progress < 0.2 && this.dipProgress > 0) {
      if (this.dipProgress >= DIP_MIN_PROGRESS) {
        this.dips.push({ elbow: this.dipElbow, drop: this.dipDrop });
        if (this.dips.length > 3) this.dips.shift();
        const bottomElbow = mean(this.dips.map((sample) => sample.elbow)) ?? calibration.elbowDown;
        const bottomDrop = mean(this.dips.map((sample) => sample.drop)) ?? calibration.dropBottom;
        calibration.elbowDown += 0.25 * (bottomElbow - calibration.elbowDown);
        calibration.dropBottom += 0.25 * (bottomDrop - calibration.dropBottom);
        calibration.elbowDown = Math.min(Math.max(25, calibration.elbowDown), calibration.elbowTop - 25);
        calibration.dropBottom = Math.min(Math.max(0.02, calibration.dropBottom), calibration.dropTop * 0.85);
      }
      this.resetDip();
    }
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

/** Angle at the elbow, from the picture. Depth is only used when it is believable. */
function elbowAngle(image: Landmark[], side: [number, number, number]): number | null {
  const [a, b, c] = side;
  if (!isVisible(image[a]) || !isVisible(image[b]) || !isVisible(image[c])) return null;
  const p = image[a];
  const q = image[b];
  const r = image[c];
  const zs = [p.z, q.z, r.z];
  const zPlausible =
    zs.every((z) => Number.isFinite(z) && Math.abs(z) < 1.5) &&
    Math.max(...zs) - Math.min(...zs) < 0.5;
  return zPlausible ? angleAt3D(p, q, r) : angleAt2D(p, q, r);
}

/** Mean over the arms that are actually visible; one arm is enough. */
function averageElbowAngle(image: Landmark[]): number | null {
  const values: number[] = [];
  for (const side of ELBOWS) {
    const value = elbowAngle(image, side);
    if (value !== null) values.push(value);
  }
  return mean(values);
}

/** Shoulder width in the picture: the ruler every other distance is divided by. */
function shoulderWidth(image: Landmark[]): number {
  if (!image[11] || !image[12]) return 0;
  return Math.hypot(image[11].x - image[12].x, image[11].y - image[12].y);
}

/** Middle of the hands, using whichever ones are visible. */
function wristMid(image: Landmark[]): Landmark | null {
  const left = isVisible(image[15]) ? image[15] : undefined;
  const right = isVisible(image[16]) ? image[16] : undefined;
  if (left && right) return midPoint(left, right);
  return left ?? right ?? null;
}

/** How far the head dropped: nose to hands, measured in shoulder widths. */
function headDrop(image: Landmark[]): number | null {
  const nose = image[0];
  const width = shoulderWidth(image);
  if (!isVisible(nose) || width < 0.03) return null;
  const wrist = wristMid(image);
  if (!wrist) return null;
  return Math.abs(nose.y - wrist.y) / width;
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
  /** Push-ups only: what "up" and "down" currently mean. */
  calibration: PushupCalibration | null;
}

/** How far down counts as "bottom"; push-ups follow the chosen depth instead. */
const DOWN_AT: Record<ActivityId, number> = { pushup: 0.45, squat: 1, pullup: 1 };
const UP_AT: Record<ActivityId, number> = { pushup: 0.3, squat: 0, pullup: 0 };
/** A rep needs the bottom seen in at least two frames — fast reps still count. */
const MIN_BOTTOM_FRAMES = 2;
const MIN_REP_GAP_MS = 400;
/** Hints survive brief tracking dropouts; only 1.5 s drops the half rep. */
const BRIDGE_MS = 1500;
/** Peaking in this band without reaching the bottom = a rep that didn't happen. */
const SHALLOW_AT: Record<ActivityId, number> = { pushup: 0.25, squat: 0.5, pullup: 0.5 };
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
  private depth: PushupDepth;

  constructor(private readonly activity: ActivityId, depth: PushupDepth = "easy") {
    this.depth = depth;
  }

  /** Switches the depth live, without restarting the camera. */
  setDepth(depth: PushupDepth): void {
    this.depth = depth;
  }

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
    const up = UP_AT[this.activity];
    const meter = Math.round(Math.max(0, Math.min(100, progress * 100)));
    this.lastMeter = meter;

    if (this.isDeep(progress, signals)) {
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
      if (this.shallowPeak >= SHALLOW_AT[this.activity]) {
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

  /**
   * Down means: far enough for the chosen depth, both signals moving, and the
   * elbow really bent. The last part stops a nodding head from counting.
   */
  private isDeep(progress: number, signals: Signals): boolean {
    if (signals.gate === false) return false;
    if (this.activity !== "pushup") return progress >= DOWN_AT[this.activity];
    const level = PUSHUP_DEPTHS[this.depth];
    if (progress < level.progress) return false;
    return signals.angle === null || signals.angle <= level.elbow;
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
      calibration: signals.calibration ?? null,
    };
  }
}

/* --------------------------------------------------------------- session */

/** One exercise session: analyzer in front, rep state machine behind. */
export class RepSession {
  readonly engine: RepEngine;
  private analyzer: PushupAnalyzer | AngleAnalyzer;

  constructor(activity: ActivityId, depth: PushupDepth = "easy") {
    this.engine = new RepEngine(activity, depth);
    this.analyzer = activity === "pushup" ? new PushupAnalyzer() : new AngleAnalyzer(activity);
  }

  setDepth(depth: PushupDepth): void {
    this.engine.setDepth(depth);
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
