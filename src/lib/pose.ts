import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { ActivityId } from "./types";

/** Minimal shape of a MediaPipe pose landmark (normalized 0..1 coordinates). */
export interface Landmark {
  x: number;
  y: number;
  z: number;
  visibility: number;
}

export const POSE_CONNECTIONS = PoseLandmarker.POSE_CONNECTIONS;

let landmarkerPromise: Promise<PoseLandmarker> | null = null;

function assetUrl(path: string): string {
  // BASE_URL is "./" so this also works from a GitHub Pages subpath.
  return new URL(import.meta.env.BASE_URL + path, document.baseURI).href;
}

/** Load the on-device pose model once; all exercises share it. */
export function getPoseLandmarker(): Promise<PoseLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const fileset = await FilesetResolver.forVisionTasks(assetUrl("wasm"));
      const model = assetUrl("models/pose_landmarker_lite.task");
      const create = (delegate: "GPU" | "CPU") =>
        PoseLandmarker.createFromOptions(fileset, {
          baseOptions: { modelAssetPath: model, delegate },
          runningMode: "VIDEO",
          numPoses: 1,
          minPoseDetectionConfidence: 0.5,
          minPosePresenceConfidence: 0.5,
          minTrackingConfidence: 0.5,
        });
      try {
        return await create("GPU");
      } catch {
        return await create("CPU");
      }
    })().catch((error) => {
      landmarkerPromise = null;
      throw error;
    });
  }
  return landmarkerPromise;
}

/* ------------------------------------------------------------------ maths */

function visible(point: Landmark | undefined): boolean {
  return !!point && (point.visibility ?? 1) > 0.5;
}

function mid(a: Landmark | undefined, b: Landmark | undefined): Landmark | null {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, visibility: 1 };
}

/** Angle in degrees at `b` between `a` and `c`, ignoring depth. Straight = 180. */
export function angleAt(a: Landmark, b: Landmark, c: Landmark): number {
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

/**
 * Angle including MediaPipe's relative depth. This is what makes counting work
 * from the front: an arm pointing at the camera looks short in 2D but its
 * depth component still describes a straight or bent elbow.
 */
export function angle3(a: Landmark, b: Landmark, c: Landmark): number {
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

/** Elbow angle of whichever arms are tracked; averaging both cancels jitter. */
function elbowAngle(landmarks: Landmark[]): number | null {
  const values: number[] = [];
  for (const offset of [0, 1]) {
    const shoulder = landmarks[11 + offset];
    const elbow = landmarks[13 + offset];
    const wrist = landmarks[15 + offset];
    if (visible(shoulder) && visible(elbow) && visible(wrist)) values.push(angle3(shoulder, elbow, wrist));
  }
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Knee angle (hip-knee-ankle) of whichever legs are tracked. Straight = 180. */
function kneeAngle(landmarks: Landmark[]): number | null {
  const values: number[] = [];
  for (const offset of [0, 1]) {
    const hip = landmarks[23 + offset];
    const knee = landmarks[25 + offset];
    const ankle = landmarks[27 + offset];
    if (visible(hip) && visible(knee) && visible(ankle)) values.push(angle3(hip, knee, ankle));
  }
  if (values.length === 0) return null;
  return values.reduce((sum, value) => sum + value, 0) / values.length;
}

/** Shoulder-to-hip distance in the picture: how much of the frame you fill. */
function bodySize(landmarks: Landmark[]): number {
  const shoulders = mid(landmarks[11], landmarks[12]);
  const hips = mid(landmarks[23], landmarks[24]);
  if (!shoulders || !hips) return 0;
  return Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
}

/* -------------------------------------------------------------- counting */

/**
 * The elbow/knee angle at the bottom and at the top of a rep. The wide gap
 * between the two is the point: a joint hovering around one threshold cannot
 * count, which is what caused the phantom reps before.
 */
const RANGES: Record<ActivityId, { down: number; up: number }> = {
  // A push-up seen head-on foreshortens the arm, so "down" is a bit higher
  // than a side-on 90 degrees.
  pushup: { down: 100, up: 145 },
  squat: { down: 105, up: 158 },
  pullup: { down: 90, up: 148 },
};

export interface FrameReading {
  /** Joint angle in degrees that the counter thresholds against. */
  value: number | null;
  /** What the person has to fix before counting can continue. */
  hint: string;
  ok: boolean;
}

const clamp100 = (value: number): number => Math.max(0, Math.min(100, value));

/**
 * Reads one camera frame. Every exercise is measured by a joint angle, which
 * is far steadier than the old shoulder-width trick.
 */
export function readFrame(activity: ActivityId, landmarks: Landmark[] | undefined): FrameReading {
  if (!landmarks || landmarks.length < 33) {
    return { value: null, hint: "Step in front of the camera", ok: false };
  }
  if (bodySize(landmarks) < 0.04) {
    return { value: null, hint: "You are too far away — move closer", ok: false };
  }

  if (activity === "pushup") {
    if (!visible(landmarks[11]) || !visible(landmarks[12])) {
      return { value: null, hint: "Shoulders out of shot — aim the phone at your upper body", ok: false };
    }
    const elbow = elbowAngle(landmarks);
    if (elbow === null) {
      return { value: null, hint: "Keep both hands in the shot — move the phone back a little", ok: false };
    }
    return { value: elbow, hint: "", ok: true };
  }

  if (activity === "squat") {
    const knee = kneeAngle(landmarks);
    if (knee === null) {
      return { value: null, hint: "Step back until hips, knees and feet are all in the frame", ok: false };
    }
    return { value: knee, hint: "", ok: true };
  }

  const elbow = elbowAngle(landmarks);
  if (elbow === null) {
    return { value: null, hint: "Hands and shoulders must be in the shot", ok: false };
  }
  return { value: elbow, hint: "", ok: true };
}

/** What to do next, depending on where in the movement you are. */
export const PROMPTS: Record<ActivityId, { top: string; bottom: string; start: string }> = {
  pushup: {
    top: "Lower your chest slowly",
    bottom: "Push all the way up — arms straight",
    start: "Plank, facing the phone",
  },
  squat: {
    top: "Sit down until your thighs are level",
    bottom: "Stand up fully",
    start: "Stand tall, head to feet in the frame",
  },
  pullup: {
    top: "Pull up until your elbows are fully bent",
    bottom: "Lower down until your arms are straight",
    start: "Hang from the bar, arms straight",
  },
};

/** Setup steps, shown until the first rep of a session lands. */
export const TIPS: Record<ActivityId, string[]> = {
  pushup: [
    "Phone on the floor, leaning against something, about an arm's length away.",
    "Plank facing it, hands under your shoulders, both hands visible.",
    "Lower until your elbows are near 90°, then push all the way up.",
  ],
  squat: [
    "Phone propped up about 2 m away, your whole body in the frame.",
    "Stand tall, feet shoulder-width apart, facing the camera.",
    "Sit down until your thighs are level, then stand up fully.",
  ],
  pullup: [
    "Phone in front of the bar, hands and shoulders in the shot.",
    "Start hanging with straight arms.",
    "Pull until your elbows are fully bent, then lower all the way down.",
  ],
};

export type Phase = "top" | "bottom" | "unknown";

export interface CounterOutput {
  reps: number;
  phase: Phase;
  /** 0..100 progress of the movement (0 = extended, 100 = bottom). */
  meter: number | null;
  hint: string;
  ok: boolean;
  /** Live joint angle, so the HUD can show what the counter sees. */
  angle: number | null;
}

/**
 * Counts one rep per full bottom-and-back cycle. A rep needs the joint to pass
 * the "down" threshold, stay there for at least 300 ms, and reach the "up"
 * threshold again at least 700 ms after the previous rep — landmark jitter and
 * fast wobbles cannot produce a rep, and a lost pose resets the cycle.
 */
export class RepCounter {
  reps = 0;
  private phase: Phase = "unknown";
  /** When the joint first reached the bottom. */
  private downSince = Number.NEGATIVE_INFINITY;
  /** Negative infinity so the very first rep is never swallowed. */
  private lastRepAt = Number.NEGATIVE_INFINITY;
  /** Frames in a row without usable joints. */
  private lostFrames = 0;
  /** A rep only counts after you have been fully extended once. */
  private armed = false;

  constructor(private readonly activity: ActivityId) {}

  update(reading: FrameReading, now: number): CounterOutput {
    if (!reading.ok || reading.value === null) {
      this.lostFrames += 1;
      // About a second without a readable pose drops the half-finished rep,
      // so walking into the frame cannot cash in a movement you never did.
      if (this.lostFrames > 12) {
        this.phase = "unknown";
        this.downSince = Number.NEGATIVE_INFINITY;
        this.armed = false;
      }
      return { reps: this.reps, phase: this.phase, meter: null, hint: reading.hint, ok: false, angle: null };
    }

    this.lostFrames = 0;
    const range = RANGES[this.activity];
    const angle = reading.value;
    const span = Math.max(1, range.up - range.down);
    const meter = clamp100(((range.up - angle) / span) * 100);

    if (this.phase === "bottom") {
      if (angle >= range.up) {
        const held = now - this.downSince;
        if (this.armed && held >= 300 && now - this.lastRepAt >= 700) {
          this.reps += 1;
          this.lastRepAt = now;
        }
        this.phase = "top";
      }
    } else if (angle <= range.down) {
      this.phase = "bottom";
      this.downSince = now;
    } else if (angle >= range.up) {
      this.phase = "top";
      this.armed = true;
    }

    return { reps: this.reps, phase: this.phase, meter: Math.round(meter), hint: "", ok: true, angle: Math.round(angle) };
  }

  prompt(): string {
    const words = PROMPTS[this.activity];
    if (this.phase === "bottom") return words.bottom;
    if (this.phase === "top") return words.top;
    return words.start;
  }
}
