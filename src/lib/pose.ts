import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";

export type PosePrecision = "lite" | "full";

const landmarkers = new Map<PosePrecision, Promise<PoseLandmarker>>();

function assetUrl(path: string): string {
  // BASE_URL is "./" so this also works from a GitHub Pages subpath.
  return new URL(import.meta.env.BASE_URL + path, document.baseURI).href;
}

/**
 * Load the on-device pose model once per precision level; all exercises share
 * it. "full" is noticeably more accurate on arms pointing at the camera, at
 * roughly twice the compute.
 */
export function getPoseLandmarker(precision: PosePrecision = "lite"): Promise<PoseLandmarker> {
  const cached = landmarkers.get(precision);
  if (cached) return cached;

  const promise = (async () => {
    const fileset = await FilesetResolver.forVisionTasks(assetUrl("wasm"));
    const model = assetUrl(
      precision === "full" ? "models/pose_landmarker_full.task" : "models/pose_landmarker_lite.task",
    );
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
    landmarkers.delete(precision);
    throw error;
  });

  landmarkers.set(precision, promise);
  return promise;
}
