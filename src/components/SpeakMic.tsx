import { useEffect, useState } from "react";

export type SpeakPhase = "idle" | "listening" | "checking" | "right" | "fast" | "wrong";

const LABELS: Record<SpeakPhase, string> = {
  idle: "Bereit",
  listening: "Ich höre zu…",
  checking: "Ausgewertet…",
  right: "Richtig!",
  fast: "Fast",
  wrong: "Nochmal",
};

const RING_RADIUS = 44;
const RING_LENGTH = 2 * Math.PI * RING_RADIUS;

function reducedMotion(): boolean {
  try {
    return typeof window !== "undefined" && typeof window.matchMedia === "function"
      ? window.matchMedia("(prefers-reduced-motion: reduce)").matches
      : false;
  } catch {
    return false;
  }
}

function useCalm(): boolean {
  const [calm, setCalm] = useState(reducedMotion);
  useEffect(() => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-reduced-motion: reduce)");
    const update = () => setCalm(media.matches);
    update();
    media.addEventListener?.("change", update);
    return () => media.removeEventListener?.("change", update);
  }, []);
  return calm;
}

/**
 * Round microphone button with live level: the button scales with the voice,
 * three rings expand and fade with it, and a thin countdown ring shows how
 * long the 8 seconds still last. With reduced motion the motions become
 * colour and opacity changes.
 */
export function SpeakMic({
  phase,
  level,
  remaining,
  partial,
  disabled,
  onTap,
}: {
  phase: SpeakPhase;
  /** Smoothed microphone level, 0…1. */
  level: number;
  /** Share of listening time left, 0…1. */
  remaining: number;
  /** Live words heard so far while listening. */
  partial: string;
  disabled: boolean;
  onTap: () => void;
}) {
  const calm = useCalm();
  const active = phase === "listening";
  const lvl = active ? Math.min(1, Math.max(0, level)) : 0;
  const pulse = calm ? 1 : 1 + lvl * 0.25;
  const left = Math.min(1, Math.max(0, remaining));

  return (
    <div className={`speak-mic phase-${phase}`} data-phase={phase}>
      <div className="speak-mic-stage">
        {[0, 1, 2].map((index) => (
          <span
            key={index}
            className="speak-ring"
            aria-hidden="true"
            style={{
              transform: calm ? "none" : `scale(${1 + lvl * (0.45 + index * 0.22)})`,
              opacity: lvl > 0.02 ? lvl * (0.6 - index * 0.16) : 0,
            }}
          />
        ))}
        <svg className="speak-count" viewBox="0 0 104 104" aria-hidden="true">
          <circle className="speak-count-track" cx="52" cy="52" r={RING_RADIUS} />
          <circle
            className="speak-count-bar"
            cx="52"
            cy="52"
            r={RING_RADIUS}
            strokeDasharray={`${RING_LENGTH}`}
            strokeDashoffset={`${RING_LENGTH * (1 - left)}`}
            style={{ opacity: active ? 1 : 0 }}
          />
        </svg>
        <div className="speak-mic-pulse" style={{ transform: calm ? "none" : `scale(${pulse})` }}>
          <button
            type="button"
            className="speak-mic-btn"
            onClick={onTap}
            disabled={disabled}
            aria-label={disabled ? LABELS[phase] : "Mikrofon"}
          >
            {phase === "checking" ? (
              <span className="speak-spinner" aria-hidden="true" />
            ) : phase === "right" ? (
              <span className="speak-check" aria-hidden="true">
                ✓
              </span>
            ) : (
              <span aria-hidden="true">🎙</span>
            )}
          </button>
        </div>
      </div>
      <span className="speak-label">{LABELS[phase]}</span>
      {active && partial && <p className="speak-partial tiny dim">{partial}</p>}
      <div className="speak-level" aria-hidden="true">
        <span style={{ width: `${Math.round(lvl * 100)}%` }} />
      </div>
    </div>
  );
}
