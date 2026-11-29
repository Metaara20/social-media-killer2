import { useEffect, useRef, useState } from "react";
import { DrawingUtils, PoseLandmarker } from "@mediapipe/tasks-vision";
import { PROMPTS, RepCounter, TIPS, getPoseLandmarker, readFrame, type Landmark } from "../lib/pose";
import type { ActivityDef } from "../lib/types";

interface Props {
  activity: ActivityDef;
  onRep: (reps: number) => void;
}

type Status = "starting" | "ready" | "error";
type Stage = "camera" | "model" | "ready";

function describeError(error: unknown): string {
  const name = (error as { name?: string } | null)?.name ?? "";
  const message = error instanceof Error ? error.message : String(error);
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Camera permission was denied. Allow camera access for this site in your browser settings, then try again — or count manually below.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "No usable camera found on this device. Count manually below instead.";
  }
  if (name === "NotReadableError") {
    return "The camera is busy in another app. Close that app and try again.";
  }
  if (message.includes("getUserMedia") || message.includes("camera")) {
    return message;
  }
  return "The camera could not start. Count manually below instead.";
}

/**
 * Live camera coach: the video and the skeleton are both mirrored, so what you
 * see on screen matches what you are doing in front of the phone.
 */
export function CameraTrainer({ activity, onRep }: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const repHandler = useRef(onRep);
  const [status, setStatus] = useState<Status>("starting");
  const [stage, setStage] = useState<Stage>("camera");
  const [waited, setWaited] = useState(false);
  const [error, setError] = useState("");
  const [hud, setHud] = useState({
    reps: 0,
    meter: null as number | null,
    hint: "",
    ok: false,
    angle: null as number | null,
    prompt: PROMPTS[activity.id].start,
  });

  useEffect(() => {
    repHandler.current = onRep;
  }, [onRep]);

  // A permission prompt that nobody answers would otherwise spin forever.
  useEffect(() => {
    if (status !== "starting" || stage !== "camera") {
      setWaited(false);
      return;
    }
    const id = setTimeout(() => setWaited(true), 3500);
    return () => clearTimeout(id);
  }, [status, stage]);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let cancelled = false;
    let lastVideoTime = -1;
    let lastHudAt = 0;
    let seenReps = 0;
    const counter = new RepCounter(activity.id);
    const startedAt = performance.now();

    const run = async () => {
      try {
        setStatus("starting");
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("This browser cannot open the camera. Open the app over HTTPS or on localhost.");
        }
        stream = await navigator.mediaDevices.getUserMedia({
          audio: false,
          video: { facingMode: "user", width: { ideal: 960 }, height: { ideal: 720 } },
        });
        const video = videoRef.current;
        if (!video || cancelled) return;
        video.srcObject = stream;
        await video.play();
        if (cancelled) return;
        setStage("model");
        const landmarker = await getPoseLandmarker();
        if (cancelled) return;
        setStage("ready");

        const canvas = canvasRef.current;
        const ctx = canvas?.getContext("2d");
        if (!canvas || !ctx) return;
        canvas.width = video.videoWidth || 640;
        canvas.height = video.videoHeight || 480;
        const draw = new DrawingUtils(ctx);
        setStatus("ready");

        const loop = () => {
          if (cancelled) return;
          frame = requestAnimationFrame(loop);
          const v = videoRef.current;
          const c = canvasRef.current;
          if (!v || !c || v.readyState < 2) return;
          if (v.currentTime === lastVideoTime) return;
          lastVideoTime = v.currentTime;
          if (c.width !== v.videoWidth || c.height !== v.videoHeight) {
            c.width = v.videoWidth;
            c.height = v.videoHeight;
          }
          const g = c.getContext("2d");
          if (!g) return;

          let landmarks: Landmark[] | undefined;
          try {
            const result = landmarker.detectForVideo(v, performance.now());
            landmarks = result.landmarks?.[0] as unknown as Landmark[] | undefined;
          } catch {
            return;
          }

          g.clearRect(0, 0, c.width, c.height);
          if (landmarks) {
            draw.drawConnectors(landmarks as never, PoseLandmarker.POSE_CONNECTIONS, { color: "#c8fa4b", lineWidth: 4 });
            draw.drawLandmarks(landmarks as never, { color: "#0a0a0b", fillColor: "#c8fa4b", radius: 4, lineWidth: 2 });
          }

          const output = counter.update(readFrame(activity.id, landmarks), performance.now() - startedAt);
          if (output.reps > seenReps) {
            repHandler.current(output.reps - seenReps);
            seenReps = output.reps;
          }

          const now = performance.now();
          if (now - lastHudAt > 120) {
            lastHudAt = now;
            setHud({
              reps: output.reps,
              meter: output.meter,
              hint: output.hint,
              ok: output.ok,
              angle: output.angle,
              prompt: output.ok ? counter.prompt() : output.hint,
            });
          }
        };
        frame = requestAnimationFrame(loop);
      } catch (caught) {
        if (cancelled) return;
        setStatus("error");
        setError(describeError(caught));
      }
    };

    void run();

    return () => {
      cancelled = true;
      cancelAnimationFrame(frame);
      stream?.getTracks().forEach((track) => track.stop());
    };
  }, [activity.id]);

  return (
    <section className="card camera-card">
      <div className="camera-frame">
        <video ref={videoRef} className="camera-video" playsInline muted autoPlay />
        <canvas ref={canvasRef} className="camera-canvas" />
        {status !== "ready" && (
          <div className="camera-overlay">
            {status === "starting" ? (
              <div className="camera-loading">
                <span className="spinner" aria-label="Starting camera" />
                <p className="camera-error">
                  {stage === "model"
                    ? "Loading the rep counter — one time only, about 6 MB."
                    : waited
                      ? "Waiting for camera permission. Allow it in the browser prompt, or count by hand below."
                      : "Starting camera…"}
                </p>
              </div>
            ) : (
              <p className="camera-error">{error}</p>
            )}
          </div>
        )}
        {status === "ready" && (
          <>
            <div className={`camera-prompt${hud.ok ? "" : " warn"}`}>{hud.ok ? hud.prompt : hud.hint || hud.prompt}</div>
            <div className="camera-reps">
              <span className="camera-reps-num">{hud.reps}</span>
              <span className="camera-reps-label">{activity.plural}</span>
            </div>
            {hud.angle !== null && <div className="camera-angle-num">{hud.angle}°</div>}
            {hud.meter !== null && (
              <div className="camera-angle">
                <span className="camera-angle-fill" style={{ width: `${hud.meter}%` }} />
              </div>
            )}
          </>
        )}
      </div>
      {hud.reps === 0 ? (
        <ol className="camera-tips">
          {TIPS[activity.id].map((tip) => (
            <li key={tip}>{tip}</li>
          ))}
        </ol>
      ) : (
        <p className="hint-line">{activity.frameHint}</p>
      )}
    </section>
  );
}
