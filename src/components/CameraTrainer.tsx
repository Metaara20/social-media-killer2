import { useCallback, useEffect, useRef, useState } from "react";
import { DrawingUtils, PoseLandmarker } from "@mediapipe/tasks-vision";
import {
  PUSHUP_DEPTHS,
  RepSession,
  type Landmark,
  type Phase,
  type PushupCalibration,
} from "../lib/counting";
import { getPoseLandmarker, type PosePrecision } from "../lib/pose";
import {
  START_READY,
  beginCountdown,
  canCancel,
  countdownTick,
  counts,
  finishCountdown,
  type StartState,
} from "../lib/countdown";
import { ACTIVITIES, type ActivityDef, type ActivityId, type PushupDepth } from "../lib/types";

interface Props {
  activity: ActivityDef;
  /** Minutes one rep is worth, so the HUD can show what is being earned. */
  rate: number;
  /** How deep a push-up has to go; can be switched while training. */
  depth: PushupDepth;
  onDepth: (depth: PushupDepth) => void;
  onRep: (reps: number) => void;
  /** Minutes left in the guard's account, so a rep can show the new balance. */
  leftNow?: number | null;
  /** Debt still owed, so the HUD can show what a rep pays off. */
  debtNow?: number | null;
  /** Debt at the start of the session, for the progress bar. */
  debtStart?: number | null;
  /** Repetitions still needed to be free again. */
  repsToFree?: number | null;
  /** The guard did not confirm the new earned total within three seconds. */
  guardError?: boolean;
  onRestartGuard?: () => void;
  /** X in the corner: the session is over, the caller shows the summary. */
  onEnd: () => void;
  onPick: (id: ActivityId) => void;
}

type Status = "starting" | "ready" | "error";
type Stage = "camera" | "model" | "ready";

const PRECISION_KEY = "smk.precision";
const SPEECH_KEY = "smk.speech";

function readPrecision(): PosePrecision {
  try {
    return localStorage.getItem(PRECISION_KEY) === "full" ? "full" : "lite";
  } catch {
    return "lite";
  }
}

function readSpeech(): boolean {
  try {
    return localStorage.getItem(SPEECH_KEY) !== "off";
  } catch {
    return true;
  }
}

function describeError(error: unknown): string {
  const name = (error as { name?: string } | null)?.name ?? "";
  const message = error instanceof Error ? error.message : String(error);
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Keine Kamera-Erlaubnis. Erlaube den Zugriff in den Einstellungen und starte noch einmal.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "Keine Kamera gefunden.";
  }
  if (name === "NotReadableError") {
    return "Die Kamera ist von einer anderen App belegt. Schließe sie und versuch es noch einmal.";
  }
  if (message.includes("getUserMedia")) return message;
  return "Die Kamera konnte nicht starten.";
}

const NUMBER_WORDS = [
  "null",
  "eins",
  "zwei",
  "drei",
  "vier",
  "fünf",
  "sechs",
  "sieben",
  "acht",
  "neun",
  "zehn",
  "elf",
  "zwölf",
];

function repWord(reps: number): string {
  return NUMBER_WORDS[reps] ?? String(reps);
}

/**
 * Full-screen camera coach: the video and the skeleton are both mirrored, so
 * what you see matches what you are doing. Counting lives in lib/counting.ts;
 * this component only feeds it frames, speaks, and draws the numbers large
 * enough to read from a metre away.
 */
export function CameraTrainer({
  activity,
  rate,
  depth,
  onDepth,
  onRep,
  leftNow,
  debtNow,
  debtStart,
  repsToFree,
  guardError,
  onRestartGuard,
  onEnd,
  onPick,
}: Props) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const canvasRef = useRef<HTMLCanvasElement | null>(null);
  const sessionRef = useRef<RepSession | null>(null);
  const repHandler = useRef(onRep);
  const audioRef = useRef<AudioContext | null>(null);
  const lastHint = useRef({ text: "", at: 0 });
  const [precision, setPrecision] = useState<PosePrecision>(readPrecision);
  const [speech, setSpeech] = useState(readSpeech);
  const speechRef = useRef(speech);
  const [sheet, setSheet] = useState(false);
  const [debug, setDebug] = useState(false);
  const [debtCleared, setDebtCleared] = useState(false);
  const [status, setStatus] = useState<Status>("starting");
  const [stage, setStage] = useState<Stage>("camera");
  const [error, setError] = useState("");
  const [hud, setHud] = useState({
    reps: 0,
    meter: null as number | null,
    hint: "",
    ok: false,
    angle: null as number | null,
    drop: null as number | null,
    prompt: "Such die Kamera",
    notice: "",
    calibrating: activity.id === "pushup",
    phase: "unknown" as Phase,
    progress: null as number | null,
    calibration: null as PushupCalibration | null,
  });
  const wasCalibrating = useRef(hud.calibrating);
  const [calibrated, setCalibrated] = useState(false);
  const [start, setStart] = useState<StartState>(START_READY);
  const startAt = useRef(0);
  const depthRef = useRef(depth);

  useEffect(() => {
    repHandler.current = onRep;
  }, [onRep]);

  // Depth changes take effect immediately; the camera keeps running.
  useEffect(() => {
    depthRef.current = depth;
    sessionRef.current?.setDepth(depth);
  }, [depth]);

  useEffect(() => {
    const was = wasCalibrating.current;
    wasCalibrating.current = hud.calibrating;
    if (!was || hud.calibrating || activity.id !== "pushup") return;
    setCalibrated(true);
    const timer = setTimeout(() => setCalibrated(false), 2200);
    return () => clearTimeout(timer);
  }, [hud.calibrating, activity.id]);

  useEffect(() => {
    speechRef.current = speech;
    try {
      localStorage.setItem(SPEECH_KEY, speech ? "on" : "off");
    } catch {
      // private mode: the choice just won't survive a reload
    }
    if (!speech) window.speechSynthesis?.cancel();
  }, [speech]);

  const speak = useCallback((text: string, interrupt = false) => {
    if (!speechRef.current || !text) return;
    const synth = window.speechSynthesis;
    if (!synth) return;
    if (interrupt) synth.cancel();
    const utterance = new SpeechSynthesisUtterance(text);
    utterance.lang = "de-DE";
    utterance.rate = interrupt ? 1 : 1.15;
    utterance.pitch = 1;
    synth.speak(utterance);
  }, []);

  const beep = useCallback(() => {
    try {
      const Ctx =
        window.AudioContext ??
        (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
      if (!Ctx) return;
      if (!audioRef.current) audioRef.current = new Ctx();
      const ctx = audioRef.current;
      void ctx.resume();
      const osc = ctx.createOscillator();
      const gain = ctx.createGain();
      osc.type = "sine";
      osc.frequency.value = 880;
      gain.gain.setValueAtTime(0.0001, ctx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.16, ctx.currentTime + 0.01);
      gain.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + 0.09);
      osc.connect(gain).connect(ctx.destination);
      osc.start();
      osc.stop(ctx.currentTime + 0.1);
    } catch {
      // no sound available: the count still works
    }
  }, []);

  const choosePrecision = (next: PosePrecision) => {
    setPrecision(next);
    try {
      localStorage.setItem(PRECISION_KEY, next);
    } catch {
      // private mode: the choice just won't survive a reload
    }
  };

  // 3 – 2 – 1: one vibration and one tone per number.
  useEffect(() => {
    if (start.phase !== "count") return;
    try {
      navigator.vibrate?.(120);
    } catch {
      // no vibration motor
    }
    beep();
    const id = window.setTimeout(() => setStart((current) => countdownTick(current)), 900);
    return () => window.clearTimeout(id);
  }, [start, beep]);

  // "Los" holds for a moment, then a fresh session starts to count. The
  // push-up calibration runs after the countdown, not during it.
  useEffect(() => {
    if (start.phase !== "go") return;
    speak("Los", true);
    const id = window.setTimeout(() => {
      sessionRef.current = new RepSession(activity.id, depthRef.current);
      startAt.current = performance.now();
      setStart((current) => finishCountdown(current));
    }, 700);
    return () => window.clearTimeout(id);
  }, [start.phase, activity.id, speak]);

  // The moment the last owed minute is paid: vibration, a tone and a word.
  const previousDebt = useRef<number | null>(debtNow ?? null);
  useEffect(() => {
    const before = previousDebt.current;
    const now = debtNow ?? 0;
    previousDebt.current = debtNow ?? null;
    if (before === null || before <= 0 || now > 0) return;
    setDebtCleared(true);
    try {
      navigator.vibrate?.(180);
    } catch {
      // no vibration motor
    }
    beep();
    const timer = setTimeout(() => setDebtCleared(false), 2600);
    return () => clearTimeout(timer);
  }, [debtNow, beep]);

  // Keep the screen on for the whole session.
  useEffect(() => {
    let stopped = false;
    let sentinel: WakeLockSentinel | null = null;
    const request = async () => {
      try {
        sentinel = (await navigator.wakeLock?.request("screen")) ?? null;
      } catch {
        // power saving mode: the phone may dim, the count still runs
      }
    };
    const onVisible = () => {
      if (document.visibilityState === "visible" && !stopped) void request();
    };
    void request();
    document.addEventListener("visibilitychange", onVisible);
    return () => {
      stopped = true;
      document.removeEventListener("visibilitychange", onVisible);
      void sentinel?.release().catch(() => undefined);
    };
  }, []);

  useEffect(() => {
    let stream: MediaStream | null = null;
    let frame = 0;
    let cancelled = false;
    let lastVideoTime = -1;
    let lastHudAt = 0;
    let seenReps = 0;
    // A new exercise or a new model starts at the gate again: nothing counts
    // until "Start" and "Los".
    sessionRef.current = null;
    startAt.current = 0;
    setStart(START_READY);

    const run = async () => {
      try {
        setStatus("starting");
        if (!navigator.mediaDevices?.getUserMedia) {
          throw new Error("Dieser Browser kann keine Kamera öffnen. Nutze die App oder localhost.");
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
        const landmarker = await getPoseLandmarker(precision);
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
          let world: Landmark[] | undefined;
          try {
            const result = landmarker.detectForVideo(v, performance.now());
            landmarks = result.landmarks?.[0] as unknown as Landmark[] | undefined;
            world = result.worldLandmarks?.[0] as unknown as Landmark[] | undefined;
          } catch {
            return;
          }

          g.clearRect(0, 0, c.width, c.height);
          if (landmarks) {
            draw.drawConnectors(landmarks as never, PoseLandmarker.POSE_CONNECTIONS, {
              color: "#c8fa4b",
              lineWidth: 4,
            });
            draw.drawLandmarks(landmarks as never, {
              color: "#0a0a0b",
              fillColor: "#c8fa4b",
              radius: 4,
              lineWidth: 2,
            });
          }

          const session = sessionRef.current;
          if (!session) {
            // Before "Los" the camera shows the pose and the hint, but no
            // repetition reaches the account.
            if (performance.now() - lastHudAt > 200) {
              lastHudAt = performance.now();
              setHud({
                reps: 0,
                meter: null,
                hint: "",
                ok: Boolean(landmarks),
                angle: null,
                drop: null,
                prompt: "Start drücken",
                notice: "",
                calibrating: false,
                phase: "unknown",
                progress: null,
                calibration: null,
              });
            }
            return;
          }
          const output = session.update(landmarks, world, performance.now() - startAt.current);
          if (output.reps > seenReps) {
            repHandler.current(output.reps - seenReps);
            seenReps = output.reps;
            beep();
            speak(repWord(output.reps));
          }

          const now = performance.now();
          if (now - lastHudAt > 100) {
            lastHudAt = now;
            setHud({
              reps: output.reps,
              meter: output.meter,
              hint: output.hint,
              ok: output.ok,
              angle: output.angle,
              drop: output.drop,
              prompt: output.prompt,
              notice: output.notice,
              calibrating: output.calibrating,
              phase: output.phase,
              progress: output.progress,
              calibration: output.calibration,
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
      sessionRef.current = null;
      window.speechSynthesis?.cancel();
    };
  }, [activity.id, precision, beep, speak]);

  // Say the corrections out loud, but not on every frame and not while the
  // phone is busy telling you the rep number.
  useEffect(() => {
    if (status !== "ready") return;
    if (hud.ok && !hud.calibrating) return;
    const text = hud.prompt;
    if (!text) return;
    const now = performance.now();
    if (text === lastHint.current.text && now - lastHint.current.at < 6000) return;
    lastHint.current = { text, at: now };
    speak(text, true);
  }, [hud.ok, hud.calibrating, hud.prompt, status, speak]);

  const recalibrate = () => {
    sessionRef.current?.resetCalibration();
    setSheet(false);
  };

  const beginStart = () => {
    if (status !== "ready") return;
    setStart(beginCountdown());
  };

  const cancelStart = () => {
    if (!canCancel(start)) return;
    setStart(START_READY);
  };

  return (
    <div className="train-full">
      <video ref={videoRef} className="train-video" playsInline muted autoPlay />
      <canvas ref={canvasRef} className="train-canvas" />
      <div className="train-scrim" />

      <div className="train-top">
        <button className="train-icon" onClick={onEnd} aria-label="Training beenden">
          ✕
        </button>
        <div className="train-chips">
          {ACTIVITIES.map((item) => (
            <button
              key={item.id}
              className={`train-chip ${item.id === activity.id ? "active" : ""}`}
              onClick={() => onPick(item.id)}
              aria-pressed={item.id === activity.id}
            >
              <span aria-hidden="true">{item.emoji}</span>
            </button>
          ))}
        </div>
        <div className="train-tools">
          <button
            className={`train-icon ${speech ? "on" : ""}`}
            onClick={() => setSpeech((on) => !on)}
            aria-label={speech ? "Sprachausgabe aus" : "Sprachausgabe an"}
          >
            {speech ? "🔊" : "🔇"}
          </button>
          <button className="train-icon" onClick={() => setSheet((on) => !on)} aria-label="Kamera-Optionen">
            ⚙
          </button>
        </div>
      </div>

      {guardError && (
        <div className="train-guard-error">
          <span>Guard nicht erreichbar</span>
          <button onClick={onRestartGuard}>Dienst neu starten</button>
        </div>
      )}

      {sheet && (
        <div className="train-sheet">
          <button
            className="camera-option"
            onClick={() => choosePrecision(precision === "full" ? "lite" : "full")}
          >
            {precision === "full" ? "Genau: an (langsamer)" : "Genau: aus (schneller)"}
          </button>
          <button className="camera-option" onClick={() => setDebug((on) => !on)}>
            {debug ? "Rohwerte aus" : "Rohwerte an"}
          </button>
          {activity.id === "pushup" && !hud.calibrating && (
            <button className="camera-option" onClick={recalibrate}>
              Neu kalibrieren
            </button>
          )}
        </div>
      )}

      {status !== "ready" ? (
        <div className="train-loading">
          {status === "starting" ? (
            <>
              <span className="spinner" aria-label="Kamera startet" />
              <p className="train-loading-text">
                {stage === "model"
                  ? "Zähler wird geladen – nur beim ersten Mal."
                  : "Kamera startet …"}
              </p>
            </>
          ) : (
            <p className="train-loading-text">{error}</p>
          )}
        </div>
      ) : (
        <>
          {!counts(start) && (
            <div className="train-start">
              {start.phase === "ready" && (
                <button className="train-start-btn" onClick={beginStart}>
                  Start
                </button>
              )}
              {start.phase === "count" && (
                <>
                  <div className="train-start-number">{start.left}</div>
                  <button className="train-start-cancel" onClick={cancelStart}>
                    Abbrechen
                  </button>
                </>
              )}
              {start.phase === "go" && <div className="train-start-number go">Los</div>}
            </div>
          )}
          {counts(start) && (
            <button className="train-done" onClick={onEnd}>
              Fertig
            </button>
          )}
          <div className={`train-prompt ${hud.ok ? "" : "warn"}`}>
            {hud.ok ? hud.prompt : hud.prompt || hud.hint}
          </div>
          {hud.notice && <div className="train-notice">{hud.notice}</div>}
          {calibrated && activity.id === "pushup" && <div className="train-calibrated">Kalibriert ✓</div>}
          {debtCleared && <div className="train-cleared">Schulden abbezahlt!</div>}

          <div className="train-hud">
            {debtNow !== null && debtNow !== undefined && (
              <div className={`train-debt ${debtNow > 0 ? "on" : "off"}`}>
                {debtNow > 0 ? (
                  <>
                    <span className="train-debt-line">
                      Schulden: <b>{debtNow}</b> Min
                    </span>
                    <div className="train-debt-bar">
                      <span
                        className="train-debt-fill"
                        style={{
                          width: `${
                            debtStart && debtStart > 0
                              ? Math.round(Math.min(1, Math.max(0, 1 - debtNow / debtStart)) * 100)
                              : 0
                          }%`,
                        }}
                      />
                    </div>
                    <span className="train-debt-goal">
                      Noch {repsToFree ?? 0} Liegestütze bis du wieder frei bist
                    </span>
                  </>
                ) : (
                  <span className="train-debt-line free">
                    +{hud.reps * rate} Min frei → jetzt {leftNow ?? "…"} Min für TikTok
                  </span>
                )}
              </div>
            )}
            <div className="train-reps" key={hud.reps}>
              {hud.reps}
            </div>
            <div className="train-earn">
              +{hud.reps * rate} Min
              {leftNow !== null && leftNow !== undefined && <span className="train-now">jetzt {leftNow} Min</span>}
            </div>
            <div className="train-meter">
              <span
                className="train-meter-fill"
                style={{ width: `${Math.max(0, Math.min(100, hud.meter ?? 0))}%` }}
              />
            </div>
            <div className="train-meter-label">Tiefe</div>
            {activity.id === "pushup" && (
              <div className="train-depth">
                {(Object.keys(PUSHUP_DEPTHS) as PushupDepth[]).map((id) => (
                  <button
                    key={id}
                    className={`train-depth-chip ${depth === id ? "active" : ""}`}
                    onClick={() => onDepth(id)}
                    aria-pressed={depth === id}
                  >
                    {PUSHUP_DEPTHS[id].label}
                  </button>
                ))}
              </div>
            )}
          </div>

          {debug && (
            <div className="camera-debug">
              <span>Ellbogen {hud.angle ?? "–"}°</span>
              <span>Kopf {hud.drop !== null ? hud.drop.toFixed(2) : "–"}</span>
              <span>Fortschritt {hud.progress !== null ? Math.round(hud.progress * 100) : "–"}%</span>
              <span>Phase {hud.phase}</span>
              <span>
                Kalibrierung{" "}
                {hud.calibration
                  ? `${Math.round(hud.calibration.elbowTop)}° / ${Math.round(hud.calibration.elbowDown)}°`
                  : "–"}
              </span>
              <span>Tiefe {PUSHUP_DEPTHS[depth].label}</span>
              <span>{hud.ok ? (hud.calibrating ? "kalibriert" : "erkannt") : "kein Signal"}</span>
            </div>
          )}
        </>
      )}
    </div>
  );
}
