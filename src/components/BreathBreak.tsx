import { useEffect, useRef, useState } from "react";
import { BREATH_EXHALE_SECONDS, BREATH_INHALE_SECONDS, nextBreath, type BreathState } from "../lib/pauses";
import { dayKey, stopSession, useApp } from "../lib/store";

/**
 * The breathing pause in the browser preview. The phone's guard owns the real
 * one; this is the same rule with the same pure function: four seconds in,
 * six seconds out, the seconds run down, and "Weiterschauen" only works when
 * the pause is over. Pressing it makes the next pause longer; "Ich hör auf"
 * leaves the stage as it is.
 *
 * One clock, driven by timestamps: a re-render or a hidden tab cannot start a
 * second countdown.
 */
export function BreathBreak() {
  const state = useApp();
  const session = state.session;
  const every = state.settings.breakEvery;
  const settings = state.settings;

  const [open, setOpen] = useState(false);
  const [now, setNow] = useState(() => Date.now());
  const [startedAt, setStartedAt] = useState(0);
  const [seconds, setSeconds] = useState(0);
  const stage = useRef<BreathState>({ stage: 0, lastEnd: 0, lastDay: "" });
  const shownFor = useRef(0);

  const elapsedMs = open ? Math.max(0, now - startedAt) : 0;
  const done = open && elapsedMs >= seconds * 1000;
  const elapsed = Math.floor(elapsedMs / 1000);
  const left = Math.max(0, seconds - elapsed);
  const phase = elapsed % (BREATH_INHALE_SECONDS + BREATH_EXHALE_SECONDS) < BREATH_INHALE_SECONDS ? "in" : "out";

  // A pause opens when the session crosses each interval. The index is stored
  // so a re-render cannot open the same pause twice.
  useEffect(() => {
    if (!session || every <= 0) {
      shownFor.current = 0;
      return;
    }
    const index = Math.floor((Date.now() - session.startedAt) / (every * 60_000));
    if (index < 1 || index <= shownFor.current) return;
    shownFor.current = index;
    const plan = nextBreath({
      kind: "breath",
      now: Date.now(),
      today: dayKey(),
      state: stage.current,
      settings: {
        openSeconds: settings.pauseOpenSeconds,
        baseSeconds: settings.pauseBaseSeconds,
        stepSeconds: settings.pauseStepSeconds,
        maxSeconds: settings.pauseMaxSeconds,
        resetMinutes: settings.pauseResetMinutes,
      },
    });
    // A reset must stick: the next "Weiterschauen" counts from the stage
    // this pause really used, not from the old one.
    stage.current = { ...stage.current, stage: plan.stage };
    setSeconds(plan.seconds);
    setStartedAt(Date.now());
    setNow(Date.now());
    setOpen(true);
  }, [
    session,
    every,
    settings.pauseOpenSeconds,
    settings.pauseBaseSeconds,
    settings.pauseStepSeconds,
    settings.pauseMaxSeconds,
    settings.pauseResetMinutes,
  ]);

  // One interval while the pause is open, cleared when it closes.
  useEffect(() => {
    if (!open) return;
    const id = window.setInterval(() => setNow(Date.now()), 250);
    return () => window.clearInterval(id);
  }, [open]);

  if (!open) return null;

  const close = (continueScrolling: boolean) => {
    const at = Date.now();
    const today = dayKey();
    stage.current = continueScrolling
      ? { stage: Math.min(999, stage.current.stage + 1), lastEnd: at, lastDay: today }
      : { ...stage.current, lastEnd: at, lastDay: today };
    setOpen(false);
    if (!continueScrolling) stopSession();
  };

  return (
    <div className="break-overlay" role="dialog" aria-live="polite">
      <div>
        <div
          className={`break-ring ${done ? "done" : phase === "in" ? "in" : "out"}`}
          style={{
            transform: `scale(${done ? 1 : phase === "in" ? 1.35 : 0.8})`,
            transition: `transform ${(done ? 0.3 : phase === "in" ? BREATH_INHALE_SECONDS : BREATH_EXHALE_SECONDS)}s ease-in-out`,
          }}
        >
          <span className="break-count">{done ? "✓" : left}</span>
        </div>
        <h2 className="break-title">{done ? "Und?" : phase === "in" ? "Einatmen" : "Ausatmen"}</h2>
        <p className="break-sub">
          {done
            ? `Pause ${stage.current.stage + 1}: ${seconds} s. Willst du wirklich weiterscrollen?`
            : phase === "in"
              ? "Langsam durch die Nase, vier Sekunden."
              : "Langsam aus dem Mund, sechs Sekunden."}
        </p>
        {done ? (
          <>
            <button className="btn primary" onClick={() => close(false)}>
              Ich hör auf
            </button>
            <button className="btn ghost" onClick={() => close(true)}>
              Weiterschauen
            </button>
          </>
        ) : (
          <p className="break-sub">Noch {left} Sekunden …</p>
        )}
      </div>
    </div>
  );
}
