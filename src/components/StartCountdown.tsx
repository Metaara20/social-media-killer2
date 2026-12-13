import { useEffect, useRef } from "react";
import type { StartPhase } from "../lib/countdown";

/**
 * The 3 – 2 – 1 gate before an exercise: the number sits exactly in the middle
 * of the screen, very large, and every number zooms in once (1.4 → 1.0 in
 * 200 ms) with one short vibration. "Los" is the last step; the counter only
 * starts after it.
 *
 * The component is purely visual. The state comes from `countdown.ts`, so no
 * repetition can be booked before "Los". With the system setting "reduce
 * motion" the number just appears, and it still vibrates.
 */

function reducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

export function StartCountdown({ phase, left }: { phase: StartPhase; left: number }) {
  const number = useRef<HTMLDivElement>(null);
  const go = phase === "go";
  const visible = phase === "count" || go;

  useEffect(() => {
    if (!visible) return;
    try {
      navigator.vibrate?.(go ? 60 : 120);
    } catch {
      // no vibration motor: the number still shows
    }
    const node = number.current;
    if (!node || reducedMotion() || typeof node.animate !== "function") return;
    node.animate(
      [
        { transform: "scale(1.4)", opacity: 0 },
        { transform: "scale(1)", opacity: 1 },
      ],
      { duration: 200, easing: "cubic-bezier(0.2, 0.8, 0.2, 1)" },
    );
  }, [visible, go, left]);

  if (!visible) return null;

  return (
    <div
      className="start-countdown"
      aria-live="assertive"
      aria-atomic="true"
      style={{
        position: "fixed",
        inset: 0,
        display: "flex",
        alignItems: "center",
        justifyContent: "center",
        zIndex: 30,
        pointerEvents: "none",
      }}
    >
      <div
        key={`${phase}-${left}`}
        ref={number}
        style={{
          fontSize: go ? "clamp(72px, 22vw, 104px)" : "clamp(96px, 34vw, 140px)",
          lineHeight: 1,
          fontWeight: 800,
          letterSpacing: "-0.04em",
          color: go ? "#f2f2f5" : "#c8fa4b",
          textShadow: "0 10px 44px rgba(0, 0, 0, 0.65)",
        }}
      >
        {go ? "Los" : left}
      </div>
    </div>
  );
}
