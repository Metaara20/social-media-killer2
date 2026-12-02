import { useEffect, useRef, useState } from "react";
import { secondsLeft } from "./safety";

export interface PendingChange {
  label: string;
  until: number;
}

/**
 * One change at a time waits out its seconds before it is applied. The change
 * is not persisted: closing the app cancels it, which is the safe direction.
 */
export function useDelayedAction(seconds: number) {
  const [pending, setPending] = useState<PendingChange | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const action = useRef<null | (() => void)>(null);

  useEffect(() => {
    if (!pending) return;
    const id = setInterval(() => setNow(Date.now()), 250);
    return () => clearInterval(id);
  }, [pending]);

  useEffect(() => {
    if (!pending || now < pending.until) return;
    const run = action.current;
    action.current = null;
    setPending(null);
    run?.();
  }, [pending, now]);

  const schedule = (label: string, run: () => void) => {
    const stamp = Date.now();
    action.current = run;
    setNow(stamp);
    setPending({ label, until: stamp + Math.max(0, seconds) * 1000 });
  };

  const cancel = () => {
    action.current = null;
    setPending(null);
  };

  return {
    pending,
    left: pending ? secondsLeft(pending.until, now) : 0,
    schedule,
    cancel,
  };
}
