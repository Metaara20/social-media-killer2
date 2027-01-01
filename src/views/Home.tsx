import { useEffect, useMemo, useRef, useState } from "react";
import { AccountCard } from "../components/AccountCard";
import { ReadyCheck } from "../components/ReadyCheck";
import { DailyPlanCard } from "../components/DailyPlanCard";
import { PartyCard } from "../components/Party";
import { accountView } from "../lib/accountView";
import { balanceOf, dayKey, debtOf, noteStreak, recordBorrowed, todayOf, useApp } from "../lib/store";
import {
  computeStreak,
  streakDaysFromLedger,
  streakLabel,
  streakNote,
  type StreakDay,
  type StreakResult,
} from "../lib/streak";
import { isMilestone, weekStrip } from "../lib/streakView";
import { dateShort } from "../lib/format";
import { tapFeedback } from "../lib/haptics";
import { VI_ITEMS } from "../data/vi";
import { buildDayPlan } from "../lib/learn";
import {
  borrowMinutes,
  guardDebug,
  guardStats,
  isNativeApp,
  refreshGuard,
  type GuardDayStat,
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
  onStats,
  onTasks,
  onSounds,
}: {
  onTrain: () => void;
  onBorrowed?: () => void;
  onLearn?: () => void;
  onStats?: () => void;
  onTasks?: () => void;
  onSounds?: () => void;
}) {
  const state = useApp();
  const day = todayOf(state);
  const native = isNativeApp();
  const [debug, setDebug] = useState<GuardDebug | null>(null);
  const [guardDays, setGuardDays] = useState<GuardDayStat[]>([]);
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

  // The guard's day rows, for the week strip under the series. They change
  // slowly (a minute at most), so a slow poll is enough.
  useEffect(() => {
    if (!native) return;
    let alive = true;
    const load = () => {
      void guardStats().then((days) => {
        if (alive) setGuardDays(days);
      });
    };
    load();
    const id = setInterval(load, 60000);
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
  const webRows = useMemo(() => {
    if (native) return null;
    // Same numbers as the guard: limit, earned and the carry from the day
    // before, where a negative carry is debt.
    const ledger = Object.values(state.days).map((record) => ({
      day: record.date,
      budget: record.budget,
      earned: record.earned,
      used: record.used,
      borrowed: record.borrowed,
    }));
    return streakDaysFromLedger(ledger, settings.budget, settings.maxDebt, dayKey());
  }, [native, state.days, settings.budget, settings.maxDebt]);

  const webStreak = useMemo(
    () => (webRows ? computeStreak(webRows, state.streak.best, { joker: settings.jokerEnabled }) : null),
    [webRows, state.streak.best, settings.jokerEnabled],
  );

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

  // The week strip: same rows, same joker rule as the number next to it.
  const stripRows: StreakDay[] =
    measured && native
      ? guardDays.map((row) => ({
          day: row.day,
          used: row.used,
          allowed: row.allowed,
          borrowed: row.borrowed,
          recorded: row.recorded !== false,
        }))
      : (webRows ?? []);
  const strip = weekStrip(stripRows, dayKey(), settings.jokerEnabled);

  // A short, quiet pulse when the series reaches 3, 7, 14 or 30 days.
  const [celebrate, setCelebrate] = useState(false);
  const lastCount = useRef(streak.count);
  useEffect(() => {
    const previous = lastCount.current;
    lastCount.current = streak.count;
    if (streak.count === previous || !isMilestone(streak.count)) return;
    setCelebrate(true);
    const id = window.setTimeout(() => setCelebrate(false), 900);
    return () => window.clearTimeout(id);
  }, [streak.count]);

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

  const learnLine = !settings.learnEnabled
    ? "Aus · in den Einstellungen einschalten"
    : learnDone
      ? "Heute erledigt · morgen wieder"
      : learnPlan.total > 0
        ? `${learnPlan.fresh.length} neue · ${learnPlan.reviews.length + learnPlan.practice.length} Wiederholungen · ≈ 5 Min`
        : "Heute nichts offen";

  return (
    <div className="view home-view">
      <ReadyCheck />
      <AccountCard view={view} />
      <DailyPlanCard />

      <div className="home-actions">
        <button
          className="btn primary home-train"
          onClick={() => {
            tapFeedback(12);
            onTrain();
          }}
        >
          Trainieren
        </button>
        <button
          className="btn primary home-learn"
          onClick={() => {
            tapFeedback(12);
            onLearn?.();
          }}
        >
          <span className="home-learn-title">Vietnamesisch üben</span>
          <small className="home-learn-sub">{learnLine}</small>
        </button>
        <button className="btn ghost home-borrow" disabled={blocked} onClick={() => void borrow()}>
          {blocked ? "Schuldenlimit erreicht" : "15 Min borgen"}
        </button>
        {settings.notionPlan.trim() && (
          <button className="btn primary home-tasks" onClick={() => onTasks?.()}>
            To-Do-Aufgaben
          </button>
        )}
        <button className="btn ghost home-sounds" onClick={() => onSounds?.()}>
          Sounds
        </button>
      </div>

      {settings.goalEnabled && (
        <section
          className={`streak-card${streak.count > 0 ? " on" : ""}${celebrate ? " milestone" : ""}`}
          aria-label="Serie"
        >
          <span className="streak-flame" aria-hidden="true">
            🔥
          </span>
          <div className="streak-text">
            <b>{streakLabel(streak.count)}</b>
            <small>{streak.count > 0 ? `Beste Serie: ${streak.best}` : streakNote(streak)}</small>
            <small className="streak-count">{streakLine}</small>
            {strip.length > 0 && (
              <div className="week-strip" role="group" aria-label="Diese Woche">
                {strip.map((cell) => (
                  <button
                    key={cell.day}
                    type="button"
                    className={`week-dot ${cell.mark}`}
                    onClick={() => onStats?.()}
                    aria-label={`${cell.day}: ${cell.mark}`}
                    title={cell.day}
                  >
                    {cell.label}
                  </button>
                ))}
              </div>
            )}
          </div>
        </section>
      )}

      {settings.goalEnabled && streak.broke && <p className="streak-note">{streakNote(streak)}</p>}

      <PartyCard />

      {notice && <div className="banner">{notice}</div>}
      <p className="home-date">{dateShort(dayKey())}</p>
    </div>
  );
}
