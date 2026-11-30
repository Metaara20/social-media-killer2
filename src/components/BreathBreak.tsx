import { useEffect, useState } from "react";
import { stopSession, useApp } from "../lib/store";
import { useNow } from "../lib/useNow";

/**
 * Every N minutes of a scrolling session a short breathing pause covers the
 * screen: the ring grows for three seconds, then you decide. Buttons only show
 * up after the three seconds, and after fifteen more everything continues by
 * itself. A website cannot reach other apps, so this is the in-app nudge.
 */
export function BreathBreak() {
  const state = useApp();
  const now = useNow(500);
  const session = state.session;
  const every = state.settings.breakEvery;

  const [seen, setSeen] = useState(0);
  const [open, setOpen] = useState(false);
  const [count, setCount] = useState(3);
  const [ready, setReady] = useState(false);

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
    setReady(false);
    setCount(3);
    const one = setTimeout(() => setCount(2), 1000);
    const two = setTimeout(() => setCount(1), 2000);
    const done = setTimeout(() => setReady(true), 3000);
    const close = setTimeout(() => setOpen(false), 18_000);
    return () => {
      clearTimeout(one);
      clearTimeout(two);
      clearTimeout(done);
      clearTimeout(close);
    };
  }, [open]);

  if (!open) return null;

  return (
    <div className="break-overlay" role="dialog" aria-live="polite">
      <div>
        <div className={`break-ring ${ready ? "done" : "out"}`}>
          <span className="break-count">{ready ? "✓" : count}</span>
        </div>
        <h2 className="break-title">{ready ? "Und?" : "Atme ein"}</h2>
        <p className="break-sub">{ready ? "Willst du wirklich weiterscrollen?" : "Drei Sekunden, langsam durch die Nase."}</p>
        {ready ? (
          <>
            <button
              className="btn primary"
              onClick={() => {
                setOpen(false);
                stopSession();
              }}
            >
              Ich hör auf
            </button>
            <button className="btn ghost" onClick={() => setOpen(false)}>
              Weiterschauen
            </button>
          </>
        ) : (
          <p className="break-sub">Kurz warten …</p>
        )}
      </div>
    </div>
  );
}
