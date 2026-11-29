import { useEffect, useState } from "react";
import { useApp } from "../lib/store";
import { useNow } from "../lib/useNow";

/**
 * Every N minutes of a scrolling session, a short breathing pause covers the
 * screen. It cannot stop the video behind it (a website cannot reach other
 * apps) — inside this app it covers the session screen, which is the nudge.
 */
export function BreathBreak() {
  const state = useApp();
  const now = useNow(500);
  const session = state.session;
  const every = state.settings.breakEvery;

  const [seen, setSeen] = useState(0);
  const [open, setOpen] = useState(false);
  const [phase, setPhase] = useState<"in" | "out" | "done">("in");

  const index = session && every > 0 ? Math.floor((now - session.startedAt) / (every * 60_000)) : 0;

  useEffect(() => {
    if (!session) setSeen(0);
  }, [session]);

  useEffect(() => {
    if (!session || every <= 0) return;
    if (index >= 1 && index > seen) {
      setSeen(index);
      setOpen(true);
    }
  }, [index, seen, session, every]);

  useEffect(() => {
    if (!open) return;
    setPhase("in");
    const out = setTimeout(() => setPhase("out"), 3000);
    const done = setTimeout(() => setPhase("done"), 6000);
    const close = setTimeout(() => setOpen(false), 8500);
    return () => {
      clearTimeout(out);
      clearTimeout(done);
      clearTimeout(close);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="break-overlay" role="dialog" aria-live="polite">
      <div>
        <div className={`break-ring ${phase}`}>
          <span className="break-count">{phase === "done" ? "✓" : phase === "in" ? "3" : "2"}</span>
        </div>
        <h2 className="break-title">
          {phase === "in" ? "Breathe in" : phase === "out" ? "Breathe out" : "That's it"}
        </h2>
        <p className="break-sub">
          {phase === "done" ? "Three slow breaths beat a fast feed." : "Three seconds, slowly, through your nose."}
        </p>
        <button className="btn" onClick={() => setOpen(false)}>
          Back to my time
        </button>
      </div>
    </div>
  );
}
