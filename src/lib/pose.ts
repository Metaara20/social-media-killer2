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

/** Angle in degrees at `b` between `a` and `c`. Straight limb = 180. */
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

function midpoint(a: Landmark | undefined, b: Landmark | undefined): Landmark | null {
  if (!a || !b) return null;
  return { x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, z: (a.z + b.z) / 2, visibility: 1 };
}

/** 0° = body horizontal (plank), 90° = body upright. */
function torsoAngle(landmarks: Landmark[]): number | null {
  const shoulders = midpoint(landmarks[11], landmarks[12]);
  const hips = midpoint(landmarks[23], landmarks[24]);
  if (!shoulders || !hips) return null;
  const dx = Math.abs(shoulders.x - hips.x);
  const dy = Math.abs(shoulders.y - hips.y);
  if (dx + dy < 1e-6) return null;
  return (Math.atan2(dy, dx) * 180) / Math.PI;
}

function torsoSize(landmarks: Landmark[]): number {
  const shoulders = midpoint(landmarks[11], landmarks[12]);
  const hips = midpoint(landmarks[23], landmarks[24]);
  if (!shoulders || !hips) return 0;
  return Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
}

/** Joint angle of whichever side is best tracked (left, right, or their mean). */
function sideAngle(landmarks: Landmark[], shoulder: number, joint: number, end: number): number | null {
  const angles: number[] = [];
  for (const offset of [0, 1]) {
    const a = landmarks[shoulder + offset];
    const b = landmarks[joint + offset];
    const c = landmarks[end + offset];
    if (visible(a) && visible(b) && visible(c)) angles.push(angleAt(a, b, c));
  }
  if (angles.length === 0) return null;
  return angles.reduce((sum, value) => sum + value, 0) / angles.length;
}

/* -------------------------------------------------------------- counting */

export interface FrameReading {
  /** Smoothed joint angle, or null when the body cannot be measured. */
  angle: number | null;
  postureOk: boolean;
  hint: string;
}

export interface CounterSpec {
  down: number;
  up: number;
}

export const COUNTER_SPEC: Record<ActivityId, CounterSpec> = {
  pushup: { down: 100, up: 155 },
  squat: { down: 108, up: 162 },
  pullup: { down: 80, up: 150 },
};

export const PROMPTS: Record<ActivityId, { top: string; bottom: string; start: string }> = {
  pushup: { top: "Lower your chest", bottom: "Push up", start: "Get into a plank" },
  squat: { top: "Squat down", bottom: "Stand up", start: "Stand side-on" },
  pullup: { top: "Pull yourself up", bottom: "Lower down", start: "Hang from the bar" },
};

export function readFrame(activity: ActivityId, landmarks: Landmark[] | undefined): FrameReading {
  if (!landmarks || landmarks.length < 33) {
    return { angle: null, postureOk: false, hint: "Step into the camera" };
  }

  const torso = torsoAngle(landmarks);
  const size = torsoSize(landmarks);
  const elbow = sideAngle(landmarks, 11, 13, 15);
  const knee = sideAngle(landmarks, 23, 25, 27);

  if (torso === null) {
    return { angle: null, postureOk: false, hint: "Step into the camera" };
  }
  if (size < 0.06) {
    return { angle: null, postureOk: false, hint: "Move closer to the camera" };
  }

  if (activity === "pushup") {
    if (torso > 45) {
      return { angle: elbow, postureOk: false, hint: "Plank position — body sideways to the camera" };
    }
    if (elbow === null) return { angle: null, postureOk: false, hint: "Keep arms and hands in the shot" };
    return { angle: elbow, postureOk: true, hint: "" };
  }

  if (activity === "squat") {
    if (torso < 45) return { angle: knee, postureOk: false, hint: "Stand up, sideways to the camera" };
    if (knee === null) return { angle: null, postureOk: false, hint: "Step back so knees and feet are visible" };
    return { angle: knee, postureOk: true, hint: "" };
  }

  // pull-ups
  if (torso < 45) return { angle: elbow, postureOk: false, hint: "Hang upright, facing the camera" };
  if (elbow === null) return { angle: null, postureOk: false, hint: "Keep hands and shoulders in the shot" };
  return { angle: elbow, postureOk: true, hint: "" };
}

export type Phase = "top" | "bottom" | "unknown";

export interface CounterOutput {
  reps: number;
  phase: Phase;
  angle: number | null;
  hint: string;
  ok: boolean;
}

/**
 * Counts one rep per full down-and-up cycle. Starts from "top" (arms straight,
 * standing, or hanging) so half a movement at the start never counts.
 */
export class RepCounter {
  reps = 0;
  private readonly spec: CounterSpec;
  private smooth: number | null = null;
  private phase: Phase = "unknown";
  private lastRepAt = 0;

  constructor(private readonly activity: ActivityId) {
    this.spec = COUNTER_SPEC[activity];
  }

  update(reading: FrameReading, now: number): CounterOutput {
    if (reading.angle === null || !reading.postureOk) {
      return { reps: this.reps, phase: this.phase, angle: null, hint: reading.hint, ok: false };
    }
    // The display is smoothed; the state machine reads the raw angle so a
    // shallow rep still registers. The two thresholds are far enough apart
    // that landmark jitter cannot cross both, and 400 ms stops double counts.
    const raw = reading.angle;
    this.smooth = this.smooth === null ? raw : this.smooth * 0.6 + raw * 0.4;

    if (raw <= this.spec.down) {
      this.phase = "bottom";
    } else if (raw >= this.spec.up) {
      if (this.phase === "bottom" && now - this.lastRepAt > 400) {
        this.reps += 1;
        this.lastRepAt = now;
      }
      this.phase = "top";
    }

    return {
      reps: this.reps,
      phase: this.phase,
      angle: Math.round(this.smooth),
      hint: "",
      ok: true,
    };
  }

  prompt(): string {
    const words = PROMPTS[this.activity];
    if (this.phase === "bottom") return words.bottom;
    if (this.phase === "top") return words.top;
    return words.start;
  }
}
