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

/** Elbow angle of whichever arm is tracked better. */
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

/* -------------------------------------------------------------- counting */

export interface FrameReading {
  /**
   * The raw number the counter thresholds against. Its meaning depends on the
   * exercise: shoulder width for push-ups, squat depth 0..100, elbow angle for
   * pull-ups.
   */
  value: number | null;
  hint: string;
  ok: boolean;
}

const clamp100 = (value: number): number => Math.max(0, Math.min(100, value));

/**
 * Push-ups are counted by how much the shoulder line widens: lowering your
 * chest moves it towards the phone, so the shoulders fill more of the frame.
 * That works face-on — you never have to lie sideways to the camera.
 */
export function readPushup(landmarks: Landmark[]): FrameReading {
  const left = landmarks[11];
  const right = landmarks[12];
  const shoulders = mid(left, right);
  const hips = mid(landmarks[23], landmarks[24]);
  if (!shoulders || !hips) return { value: null, hint: "Get your upper body in the shot", ok: false };
  if (!visible(left) || !visible(right)) return { value: null, hint: "Both shoulders need to be visible", ok: false };
  if (!mid(landmarks[15], landmarks[16])) return { value: null, hint: "Keep your hands in the shot", ok: false };

  const torso = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
  if (torso < 0.04) return { value: null, hint: "Move closer to the camera", ok: false };

  const width = Math.hypot(left.x - right.x, left.y - right.y);
  if (width < 0.02) return { value: null, hint: "Face the camera, chest towards the phone", ok: false };
  return { value: width, hint: "", ok: true };
}

/**
 * Squat depth is body-relative, so it works from the front and from the side
 * and does not depend on how far the phone stands: the hip drops towards the
 * knee, so the hip-knee gap shrinks against the torso length.
 */
export function readSquat(landmarks: Landmark[]): FrameReading {
  const shoulders = mid(landmarks[11], landmarks[12]);
  const hips = mid(landmarks[23], landmarks[24]);
  const knees = mid(landmarks[25], landmarks[26]);
  if (!shoulders || !hips || !knees) return { value: null, hint: "Step back so hips and knees are in the shot", ok: false };

  const torso = Math.hypot(shoulders.x - hips.x, shoulders.y - hips.y);
  if (torso < 0.04) return { value: null, hint: "Move closer to the camera", ok: false };

  // Screen y grows downwards: standing = knee well below hip, squatting = level.
  const gap = knees.y - hips.y;
  if (gap <= 0) return { value: null, hint: "Stand up straight, facing the phone", ok: false };

  const depth = clamp100((1 - gap / torso) * 100);
  return { value: depth, hint: "", ok: true };
}

export function readFrame(activity: ActivityId, landmarks: Landmark[] | undefined): FrameReading {
  if (!landmarks || landmarks.length < 33) return { value: null, hint: "Step into the camera", ok: false };

  if (activity === "pushup") return readPushup(landmarks);
  if (activity === "squat") return readSquat(landmarks);

  // Pull-ups: hang face-on to the bar, so the elbow angle is visible.
  const elbow = elbowAngle(landmarks);
  if (elbow === null) return { value: null, hint: "Keep hands and shoulders in the shot", ok: false };
  return { value: elbow, hint: "", ok: true };
}

export const PROMPTS: Record<ActivityId, { top: string; bottom: string; start: string }> = {
  pushup: { top: "Lower your chest", bottom: "Push up", start: "Plank, facing the phone" },
  squat: { top: "Squat down", bottom: "Stand up", start: "Stand facing the phone" },
  pullup: { top: "Pull yourself up", bottom: "Lower down", start: "Hang from the bar" },
};

export type Phase = "top" | "bottom" | "unknown";

export interface CounterOutput {
  reps: number;
  phase: Phase;
  /** 0..100 progress of the movement, for the HUD bar. */
  meter: number | null;
  hint: string;
  ok: boolean;
}

/**
 * Counts one rep per full down-and-up cycle. Thresholds are far enough apart
 * that landmark jitter cannot cross both, and 400 ms stops double counts.
 */
export class RepCounter {
  reps = 0;
  /** Push-ups: the narrowest shoulder width seen, i.e. the top of the rep. */
  private shoulderBase: number | null = null;
  private phase: Phase = "unknown";
  /** Negative infinity so the very first rep is never swallowed by the debounce. */
  private lastRepAt = Number.NEGATIVE_INFINITY;

  constructor(private readonly activity: ActivityId) {}

  update(reading: FrameReading, now: number): CounterOutput {
    if (reading.value === null || !reading.ok) {
      return { reps: this.reps, phase: this.phase, meter: null, hint: reading.hint, ok: false };
    }

    let meter: number;
    let isDown: boolean;
    let isUp: boolean;

    if (this.activity === "pushup") {
      // Baseline = furthest position (smallest shoulders). It follows you in
      // immediately and drifts up slowly, so a new phone position re-bases.
      this.shoulderBase =
        this.shoulderBase === null ? reading.value : Math.min(reading.value, this.shoulderBase * 1.001);
      const grown = reading.value / this.shoulderBase;
      isDown = grown >= 1.15;
      isUp = grown <= 1.06;
      meter = clamp100((grown - 1) * 400);
    } else if (this.activity === "squat") {
      isDown = reading.value >= 50;
      isUp = reading.value <= 28;
      meter = reading.value;
    } else {
      isDown = reading.value <= 85;
      isUp = reading.value >= 145;
      meter = clamp100(((180 - reading.value) / 120) * 100);
    }

    if (isDown) {
      this.phase = "bottom";
    } else if (isUp) {
      if (this.phase === "bottom" && now - this.lastRepAt > 400) {
        this.reps += 1;
        this.lastRepAt = now;
      }
      this.phase = "top";
    }

    return { reps: this.reps, phase: this.phase, meter: Math.round(meter), hint: "", ok: true };
  }

  prompt(): string {
    const words = PROMPTS[this.activity];
    if (this.phase === "bottom") return words.bottom;
    if (this.phase === "top") return words.top;
    return words.start;
  }
}
