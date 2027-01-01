import { useEffect, useMemo, useRef, useState } from "react";
import { AccountCard } from "../components/AccountCard";
import { SoundMiniPlayer } from "../components/SoundMiniPlayer";
import { ReadyCheck } from "../components/ReadyCheck";
import { DailyPlanCard } from "../components/DailyPlanCard";
import { PartyCard } from "../components/Party";
import { ZeitHolen } from "../components/ZeitHolen";
import { Card } from "../components/Card";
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
import { HOME_TILES } from "../lib/homeLayout";
import { openPlanItems, readPlanCache } from "../lib/dailyPlan";
import type { HomeTileId } from "../lib/types";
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
 * Home in three quiet zones:
 *   NOW   – the ring and one short line. Tapping the line opens the details.
 *   TODAY – one compact "Heute" card (plan + series with the week strip).
 *   DO    – exactly two big buttons: Trainieren and Zeit holen, then the
 *           small tiles and the slim party line.
 * In the Android app the guard owns the account, so this view only displays
 * its numbers — it never adds up a second budget of its own.
 */
export function HomeView({
  onTrain,
  onBorrowed,
  onLearn,
  onStats,
  onTasks,
  onSounds,
  onZeit,
}: {
  onTrain: () => void;
  onBorrowed?: () => void;
  onLearn?: () => void;
  onStats?: () => void;
  onTasks?: () => void;
  onSounds?: () => void;
  /** Bumped when the Android shortcut "Zeit holen" asks for the sheet. */
  onZeit?: number;
}) {
  const state = useApp();
  const day = todayOf(state);
  const native = isNativeApp();
  const [debug, setDebug] = useState<GuardDebug | null>(null);
  const [guardDays, setGuardDays] = useState<GuardDayStat[]>([]);
  const [notice, setNotice] = useState("");
  const [zeitOpen, setZeitOpen] = useState(false);
  const [partySignal, setPartySignal] = useState(0);

  useEffect(() => {
    if (onZeit && onZeit > 0) setZeitOpen(true);
  }, [onZeit]);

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
    // A finished task credit refreshes the ring at once, so CountUp rolls
    // from the old to the new value without waiting for the next poll.
    window.addEventListener("smk:plan-credit", load);
    return () => {
      alive = false;
      clearInterval(id);
      window.removeEventListener("smk:plan-credit", load);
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

  // What is switched on and in which order. "Ruhiger Modus" leaves only the
  // ring, today's plan and the two big buttons.
  const calm = settings.homeCalm;
  const hidden = settings.homeHidden ?? [];
  const order = settings.homeOrder ?? ["today", "streak", "tiles", "party"];
  const shownToday = calm || !hidden.includes("today");
  const shownStreak = !calm && settings.goalEnabled && !hidden.includes("streak");
  const shownTiles = !calm && !hidden.includes("tiles");
  const shownParty = !calm && !hidden.includes("party");
  const tileIds: HomeTileId[] = settings.homeTiles ?? [];
  const tileLabel = (id: HomeTileId) => HOME_TILES.find((tile) => tile.id === id)?.label ?? id;
  const hasTasks = settings.notionPlan.trim().length > 0 || openPlanItems(readPlanCache()?.items ?? []).length > 0;

  const runTile = (id: HomeTileId) => {
    tapFeedback(8);
    if (id === "learn") onLearn?.();
    else if (id === "tasks") onTasks?.();
    else if (id === "sounds") onSounds?.();
    else if (id === "stats") onStats?.();
    else if (id === "party") {
      if (shownParty) setPartySignal((value) => value + 1);
    } else if (id === "borrow") void borrow();
  };

  return (
    <div className="view home-view">
      {/* NOW – ring and one plain line. Nothing else above it. */}
      <div className="home-now">
        <ReadyCheck />
        <AccountCard view={view} onStats={onStats} />
      </div>

      {/* TODAY – the compact plan and the series, in the saved order. */}
      <div className="home-today">
        {order
          .filter((id) => (id === "today" ? shownToday : id === "streak" ? shownStreak : false))
          .map((id) =>
            id === "today" ? (
              <DailyPlanCard key="today" onAll={onTasks} />
            ) : (
              <Card
                key="streak"
                variant="plain"
                className={`streak-section${celebrate ? " milestone" : ""}`}
                aria-label="Serie"
              >
                <div className="row-between">
                  <span className="label">Serie</span>
                  <span className="streak-count">{streakLine}</span>
                </div>
                <div className="streak-line-row">
                  <span className="streak-flame" aria-hidden="true">
                    🔥
                  </span>
                  <div className="streak-text">
                    <b>{streakLabel(streak.count)}</b>
                    {streak.count > 0 && <small>Beste Serie: {streak.best}</small>}
                  </div>
                </div>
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
                {streak.broke && <p className="streak-note">{streakNote(streak)}</p>}
              </Card>
            ),
          )}
      </div>

      {/* DO – exactly one primary and one secondary action. */}
      <section className="home-do" aria-label="Loslegen">
        <button
          className="btn primary home-primary"
          onClick={() => {
            tapFeedback(12);
            onTrain();
          }}
        >
          Trainieren
        </button>
        <button
          className="btn secondary home-secondary"
          onClick={() => {
            tapFeedback(8);
            setZeitOpen(true);
          }}
        >
          Zeit holen
        </button>
      </section>

      {shownTiles && tileIds.length > 0 && (
        <div className="home-tiles" role="group" aria-label="Mehr vom Tag">
          {tileIds.map((id) => (
            <button
              key={id}
              type="button"
              className="home-tile"
              disabled={id === "borrow" && blocked}
              title={id === "borrow" && blocked ? "Schuldenlimit erreicht" : undefined}
              onClick={() => runTile(id)}
            >
              {tileLabel(id)}
            </button>
          ))}
        </div>
      )}

      {shownParty && <PartyCard openSignal={partySignal} />}

      {notice && <div className="banner">{notice}</div>}
      <p className="home-date">{dateShort(dayKey())}</p>

      <ZeitHolen
        open={zeitOpen}
        onClose={() => setZeitOpen(false)}
        native={native}
        blocked={blocked}
        hasTasks={hasTasks}
        learnLine={learnLine}
        onLearn={() => onLearn?.()}
        onTasks={() => onTasks?.()}
        onBorrow={() => void borrow()}
      />
      {<SoundMiniPlayer />}
    </div>
  );
}
