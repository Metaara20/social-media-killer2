import { useEffect, useState, type ReactNode } from "react";
import { AccountCard } from "../components/AccountCard";
import { accountView } from "../lib/accountView";
import { balanceOf, dayKey, debtOf, recordBorrowed, todayOf, useApp } from "../lib/store";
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

  const settings = state.settings;
  const rate = settings.perRep.pushup;
  const groups = debug?.groups ?? [];
  const measured = native && debug !== null;
  const used = measured ? groups.reduce((sum, group) => sum + group.used, 0) : day.used;

  // The guard's numbers, or — in the browser preview — the same arithmetic on
  // the local ledger. Never a second account in the Android app.
  const view = measured
    ? accountView({
        limit: debug.limit,
        carry: Math.max(0, debug.carry),
        earned: debug.bonus,
        borrowed: debug.borrowed,
        debtStart: debug.debtStart,
        debt: debug.debtLeft,
        used,
        allowed: debug.totalAllowed,
        left: debug.totalLeft,
        rate,
      })
    : (() => {
        const debt = debtOf(state);
        const left = Math.max(0, balanceOf(state));
        return accountView({
          limit: settings.budget,
          carry: 0,
          earned: day.earned,
          borrowed: day.borrowed,
          debtStart: debt,
          debt,
          used: day.used,
          allowed: left + day.used,
          left,
          rate,
        });
      })();

  const left = view.free;
  const blocked = measured ? (debug?.borrowed ?? 0) + 15 > settings.maxDebt : day.borrowed + 15 > settings.maxDebt;
  const frac = view.hasDebt
    ? 0
    : view.allowed > 0
      ? Math.min(1, Math.max(0, view.used / Math.max(1, view.allowed)))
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
      <AccountCard view={view} />

      <section className="home-hero">
        <Dial frac={frac} tone={view.hasDebt || left <= 0 ? "red" : "lime"}>
          <span className="dial-num">{view.hasDebt ? view.debt : left}</span>
          <span className="dial-unit">{view.hasDebt ? "Minuten Schulden" : "Minuten übrig"}</span>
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

      {notice && <div className="banner">{notice}</div>}
      <p className="home-date">{dateShort(dayKey())}</p>
    </div>
  );
}
