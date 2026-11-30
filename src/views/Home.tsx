import { useEffect, useState, type ReactNode } from "react";
import { balanceOf, dayKey, recordBorrowed, todayOf, useApp } from "../lib/store";
import { dateShort } from "../lib/format";
import {
  borrowMinutes,
  guardDebug,
  isNativeApp,
  refreshGuard,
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
 * One screen, three things: how much time is left, train, borrow. In the
 * Android app the guard owns the account, so this view only displays its
 * numbers — it never adds up a second budget of its own.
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
  const measured = native && debug !== null;
  const left = measured ? debug.totalLeft : Math.max(0, balanceOf(state));
  const used = measured ? groups.reduce((sum, group) => sum + group.used, 0) : day.used;
  const earned = measured ? debug.bonus : day.earned;
  const firstGroup = state.settings.groups[0]?.name ?? "Social Media";
  const debt = debug?.debt ?? 0;
  const carry = debug?.carry ?? 0;
  const borrowed = debug?.borrowed ?? 0;
  const blocked = measured ? (debug?.borrowed ?? 0) + 15 > state.settings.maxDebt : day.borrowed + 15 > state.settings.maxDebt;
  const frac = measured
    ? (debug.totalAllowed + left > 0 ? (debug.totalAllowed - left) / Math.max(1, debug.totalAllowed) : 0)
    : left + used > 0
      ? used / (left + used)
      : 0;

  const borrow = async () => {
    if (blocked) return;
    if (native) {
      const ok = await borrowMinutes(15);
      if (!ok) {
        setNotice("Schuldenlimit erreicht.");
        return;
      }
      await refreshGuard();
      setDebug(await guardDebug());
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

      {measured ? (
        <div className="account-lines">
          <p className="home-line">
            {debug.limit} Min Limit + {earned} verdient
            {carry > 0 ? ` + ${carry} Übertrag` : ""}
            {borrowed > 0 ? ` + ${borrowed} geborgt` : ""}
            {debt > 0 ? ` − ${debt} Schulden` : ""} = {debug.totalAllowed} Min
          </p>
          <p className="home-line dim">
            {used} Min {firstGroup} genutzt · {Math.max(0, debug.totalAllowed - used)} Min verbraucht
          </p>
        </div>
      ) : (
        <p className="home-line">
          +{earned} Min heute verdient · {used} Min {firstGroup} heute
        </p>
      )}

      {notice && <div className="banner">{notice}</div>}
      <p className="home-date">{dateShort(dayKey())}</p>
    </div>
  );
}
