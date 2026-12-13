import { useEffect, useMemo, useState } from "react";
import { AccountCard } from "../components/AccountCard";
import { PartyCard } from "../components/Party";
import { accountView } from "../lib/accountView";
import { balanceOf, dayKey, debtOf, noteStreak, recordBorrowed, todayOf, useApp } from "../lib/store";
import { computeStreak, streakLabel, streakNote, type StreakDay, type StreakResult } from "../lib/streak";
import { dateShort } from "../lib/format";
import { tapFeedback } from "../lib/haptics";
import { VI_ITEMS } from "../data/vi";
import { buildDayPlan } from "../lib/learn";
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
export function HomeView({
  onTrain,
  onBorrowed,
  onLearn,
}: {
  onTrain: () => void;
  onBorrowed?: () => void;
  onLearn?: () => void;
}) {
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
  const learnPlan = useMemo(
    () => buildDayPlan(VI_ITEMS, state.learn.items, dayKey(), settings.learnNewPerDay),
    [state.learn.items, settings.learnNewPerDay],
  );
  const learnDone = state.learn.days[dayKey()]?.done === true;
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
        maxDebt: settings.maxDebt,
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
          maxDebt: settings.maxDebt,
        });
      })();

  const blocked = measured ? (debug?.borrowed ?? 0) + 15 > settings.maxDebt : day.borrowed + 15 > settings.maxDebt;


  // The streak comes from the guard on the phone. In the browser it is built
  // from the days that really have a record, so a fresh install starts at 0.
  const webStreak = useMemo(() => {
    if (native) return null;
    const keys = Object.keys(state.days).sort();
    if (keys.length === 0) return computeStreak([], state.streak.best);
    const [year, month, date] = keys[0].split("-").map(Number);
    const cursor = new Date(year, (month ?? 1) - 1, date ?? 1);
    const today = new Date();
    const rows: StreakDay[] = [];
    while (cursor <= today && rows.length < 120) {
      const key = dayKey(cursor);
      const record = state.days[key];
      rows.push({
        day: key,
        used: record?.used ?? 0,
        allowed: (record?.budget ?? settings.budget) + (record?.earned ?? 0),
        borrowed: record?.borrowed ?? 0,
      });
      cursor.setDate(cursor.getDate() + 1);
    }
    return computeStreak(rows, state.streak.best);
  }, [native, state.days, state.streak.best, settings.budget]);

  // The guard stores the series up to yesterday and finalises it at
  // midnight; today counts on top while it is still under the limit.
  const nativeCount = debug ? (debug.goalMet ? debug.streak + 1 : 0) : 0;
  const streak: StreakResult = measured
    ? {
        count: nativeCount,
        best: Math.max(debug?.streakBest ?? 0, nativeCount, state.streak.best),
        today: debug?.goalMet ?? false,
        broke: !(debug?.goalMet ?? false) && (debug?.streak ?? 0) > 0,
      }
    : (webStreak ?? computeStreak([], state.streak.best));

  useEffect(() => {
    if (streak.best > state.streak.best) noteStreak(streak.best);
  }, [streak.best, state.streak.best]);

  // The one line under the series: what still counts today, in the same
  // numbers the account shows. No second calculation.
  const limitLeft = Math.max(0, view.allowed - view.borrowed - view.used);
  const streakLine = streak.today
    ? "Heute geschafft"
    : limitLeft > 0
      ? `Heute zählt: noch ${limitLeft} Min im Limit`
      : "Heute zählt nicht mehr";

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

      {settings.goalEnabled && (
        <section className={`streak-card${streak.count > 0 ? " on" : ""}`} aria-label="Serie">
          <span className="streak-flame" aria-hidden="true">
            🔥
          </span>
          <div className="streak-text">
            <b>{streakLabel(streak.count)}</b>
            <small>{streak.count > 0 ? `Beste Serie: ${streak.best}` : streakNote(streak)}</small>
            <small className="streak-count">{streakLine}</small>
          </div>
        </section>
      )}

      {settings.goalEnabled && streak.broke && <p className="streak-note">{streakNote(streak)}</p>}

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

      <PartyCard />

      {settings.learnEnabled && onLearn && (
        <button
          className="learn-card"
          onClick={() => {
            tapFeedback();
            onLearn();
          }}
        >
          <span className="learn-card-flag" aria-hidden="true">
            🇻🇳
          </span>
          <span className="learn-card-text">
            <b>Vietnamesisch</b>
            <small>
              {learnDone
                ? "Heute erledigt"
                : learnPlan.total > 0
                  ? `${learnPlan.fresh.length} neue · ${learnPlan.reviews.length + learnPlan.practice.length} Wiederholungen · ≈ 5 Min`
                  : "Morgen wieder"}
            </small>
          </span>
          <span className="learn-card-go" aria-hidden="true">
            ›
          </span>
        </button>
      )}

      {notice && <div className="banner">{notice}</div>}
      <p className="home-date">{dateShort(dayKey())}</p>
    </div>
  );
}
