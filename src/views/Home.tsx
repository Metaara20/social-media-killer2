import { useEffect, useState, type ReactNode } from "react";
import {
  balanceOf,
  dayKey,
  recordBorrowed,
  todayOf,
  useApp,
} from "../lib/store";
import { dateShort } from "../lib/format";
import {
  borrowMinutes,
  guardDebug,
  isNativeApp,
  takeBorrowedMinutes,
  type GuardDebug,
} from "../lib/guard";

function Dial({ frac, tone, children }: { frac: number; tone: "lime" | "red"; children: ReactNode }) {
  const radius = 88;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(1, Math.max(0, frac));
  return (
    <div className="dial">
      <svg viewBox="0 0 200 200" className="dial-svg" aria-hidden="true">
        <circle className="dial-track" cx="100" cy="100" r={radius} />
        <circle
          className={`dial-fill tone-${tone}`}
          cx="100"
          cy="100"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
        />
      </svg>
      <div className="dial-center">{children}</div>
    </div>
  );
}

/**
 * One screen, three things: how much time is left, train, borrow. Everything
 * else moved into the settings. In the Android app the guard measures the
 * grouped apps itself, so the ring shows what it counted.
 */
export function HomeView({ onTrain, onBorrowed }: { onTrain: () => void; onBorrowed?: () => void }) {
  const state = useApp();
  const day = todayOf(state);
  const native = isNativeApp();
  const [debug, setDebug] = useState<GuardDebug | null>(null);
  const [notice, setNotice] = useState("");

  useEffect(() => {
    if (!native) return;
    let alive = true;
    const load = () => {
      void guardDebug().then((next) => {
        if (alive) setDebug(next);
      });
    };
    load();
    const id = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [native]);

  const groups = debug?.groups ?? [];
  const measured = native && groups.length > 0;
  const left = measured ? groups.reduce((sum, group) => sum + group.left, 0) : Math.max(0, balanceOf(state));
  const used = measured ? groups.reduce((sum, group) => sum + group.used, 0) : day.used;
  const earned = measured ? (debug?.bonus ?? day.earned) : day.earned;
  const groupName = state.settings.groups[0]?.name ?? "Social Media";
  const blocked = day.borrowed + 15 > state.settings.maxDebt;
  const frac = left + used > 0 ? used / (left + used) : 0;

  const borrow = async () => {
    if (blocked) return;
    if (native) {
      const ok = await borrowMinutes(15);
      if (!ok) {
        setNotice("Schuldenlimit erreicht.");
        return;
      }
      const entries = await takeBorrowedMinutes();
      for (const entry of entries) recordBorrowed(entry.minutes, entry.day);
    } else {
      recordBorrowed(15);
    }
    setNotice("");
    onBorrowed?.();
  };

  return (
    <div className="view home-view">
      <section className="home-hero">
        <Dial frac={frac} tone={left > 0 ? "lime" : "red"}>
          <span className="dial-num">{left}</span>
          <span className="dial-unit">{left === 1 ? "Minute übrig" : "Minuten übrig"}</span>
        </Dial>
      </section>

      <div className="home-actions">
        <button className="btn primary home-train" onClick={onTrain}>
          💪 Trainieren
        </button>
        <button className="btn home-borrow" disabled={blocked} onClick={() => void borrow()}>
          {blocked ? "Schuldenlimit erreicht" : "⏳ 15 Min borgen"}
        </button>
      </div>

      <p className="home-line">
        +{earned} Min heute verdient · {used} Min {groupName} heute
      </p>

      {notice && <div className="banner">{notice}</div>}
      <p className="home-date">{dateShort(dayKey())}</p>
    </div>
  );
}
