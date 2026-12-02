import { useEffect, useState } from "react";
import { AccountCard } from "../components/AccountCard";
import { accountView } from "../lib/accountView";
import { balanceOf, dayKey, debtOf, recordBorrowed, todayOf, useApp } from "../lib/store";
import { dateShort } from "../lib/format";
import { tapFeedback } from "../lib/haptics";
import {
  borrowMinutes,
  guardDebug,
  isNativeApp,
  refreshGuard,
  type GuardDebug,
} from "../lib/guard";

/**
 * One screen, three things: how much time is left, train, borrow. In the
 * Android app the guard owns the account, so this view only displays its
 * numbers — it never adds up a second budget of its own. The ring carries the
 * only big number on the screen.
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

  const blocked = measured ? (debug?.borrowed ?? 0) + 15 > settings.maxDebt : day.borrowed + 15 > settings.maxDebt;

  const borrow = async () => {
    if (blocked) return;
    tapFeedback(8);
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

      <div className="home-actions">
        <button
          className="btn primary home-train"
          onClick={() => {
            tapFeedback(12);
            onTrain();
          }}
        >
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
