import { useEffect, useRef, useState } from "react";

const reduced = () =>
  typeof window !== "undefined" &&
  typeof window.matchMedia === "function" &&
  window.matchMedia("(prefers-reduced-motion: reduce)").matches;

const visible = () => typeof document === "undefined" || document.visibilityState !== "hidden";

/**
 * A number that rolls from its old value to the new one. It starts at the
 * value itself, so a background tab or a paused animation frame never shows a
 * wrong zero. Pass `from` to count up from somewhere on mount (the training
 * result counts up from zero). With reduced motion, or while the app is not
 * on screen, it just shows the number.
 */
export function CountUp({
  value,
  duration = 700,
  from,
}: {
  value: number;
  duration?: number;
  /** Start value on mount. Defaults to `value` (no count-up on open). */
  from?: number;
}) {
  const calm = reduced() || !visible();
  const start = from === undefined ? value : from;
  const [shown, setShown] = useState(() => (calm ? value : start));
  const shownRef = useRef(calm ? value : start);
  const frame = useRef(0);

  useEffect(() => {
    if (reduced() || !visible() || shownRef.current === value) {
      shownRef.current = value;
      setShown(value);
      return;
    }
    const begin = shownRef.current;
    const started = performance.now();
    const tick = (now: number) => {
      const t = Math.min(1, (now - started) / duration);
      const eased = 1 - Math.pow(1 - t, 3);
      const next = Math.max(0, Math.round(begin + (value - begin) * eased));
      shownRef.current = next;
      setShown(next);
      if (t < 1) frame.current = requestAnimationFrame(tick);
    };
    frame.current = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(frame.current);
  }, [value, duration]);

  return <>{shown}</>;
}
