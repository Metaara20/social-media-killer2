import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { AccountCard } from "../components/AccountCard";
import { StreakCalendar } from "../components/StreakCalendar";
import { accountView, remainingDebt, type AccountView } from "../lib/accountView";
import { balanceOf, dayKey, daysAgo, debtOf, emptyDay, useApp } from "../lib/store";
import { manualMinutes } from "../lib/manual";
import { dateShort, timeShort, weekdayShort } from "../lib/format";
import { ACTIVITIES } from "../lib/types";
import { guardReasons, guardStats, isNativeApp, type GuardDayStat } from "../lib/guard";
import { whyLabel, whySummary, type WhyEntry } from "../lib/why";
import {
  dayBreakdown,
  dayTotals,
  latestTime,
  nightsAfterMidnight,
  partyMinutes,
  shortSpan,
  weeklyReview,
  type StatDay,
} from "../lib/stats";

/**
 * Today's account, the same card as the home screen. The numbers are only
 * passed through `accountView` — the guard stays the one ledger.
 */
function KontoBlock({ view }: { view: AccountView | null }) {
  return (
    <section className="stats-konto" aria-label="Konto">
      <span className="label">Konto heute</span>
      <AccountCard view={view} />
    </section>
  );
}

/** Today's account from the guard's own day row. */
function guardAccountView(day: GuardDayStat | undefined, rate: number): AccountView | null {
  if (!day) return null;
  const earned = Math.max(0, day.earned + day.earnedAlt);
  const debtStart = Math.max(0, day.debt);
  return accountView({
    limit: Math.max(0, day.limit),
    carry: Math.max(0, day.carry),
    earned,
    borrowed: Math.max(0, day.borrowed),
    debtStart,
    debt: remainingDebt(debtStart, earned, day.carry, day.borrowed),
    used: Math.max(0, day.used),
    allowed: Math.max(0, day.allowed),
    left: Math.max(0, day.allowed - day.used),
    rate,
  });
}

/** Today's account from the browser's own day record. */
function webAccountView(
  day: { budget: number; earned: number; used: number; borrowed: number },
  free: number,
  debt: number,
  rate: number,
): AccountView {
  return accountView({
    limit: day.budget,
    carry: 0,
    earned: day.earned,
    borrowed: day.borrowed,
    debtStart: debt,
    debt,
    used: day.used,
    // Same arithmetic as the home card: what is free plus what is used.
    allowed: day.used + free,
    left: free,
    rate,
  });
}

function Tiles({ items }: { items: { value: string; label: string }[] }) {
  return (
    <div className="stat-tiles four">
      {items.map((item) => (
        <div className="tile" key={item.label}>
          <b>{item.value}</b>
          <span>{item.label}</span>
        </div>
      ))}
    </div>
  );
}

function WeekChart({ days }: { days: StatDay[] }) {
  const max = Math.max(1, ...days.map((day) => Math.max(day.earned, day.used)));
  return (
    <div className="chart">
      {days.map((day, index) => (
        <div className="chart-col" key={day.day} style={{ "--i": index } as CSSProperties}>
          <div className="chart-bars">
            <div
              className="chart-bar earned"
              style={{ height: `${(day.earned / max) * 100}%` }}
              title={`${day.earned} Min verdient`}
            />
            <div
              className="chart-bar used"
              style={{ height: `${(day.used / max) * 100}%` }}
              title={`${day.used} Min verbraucht`}
            />
          </div>
          <span className={`chart-day ${index === days.length - 1 ? "today" : ""}`}>
            {weekdayShort(day.day).slice(0, 2)}
          </span>
        </div>
      ))}
    </div>
  );
}

function EmptyStats({ onTrain, web }: { onTrain?: () => void; web?: boolean }) {
  return (
    <section className="card empty-card">
      <span className="empty-mark" aria-hidden="true">
        🌱
      </span>
      <b>Noch keine Daten – los geht's</b>
      <p className="note">
        {web
          ? "Starte eine Trainingseinheit – dann steht hier deine Woche."
          : "Sobald du eine überwachte App öffnest oder trainierst, steht hier deine Woche."}
      </p>
      {onTrain && (
        <button className="btn primary" onClick={onTrain}>
          Jetzt trainieren
        </button>
      )}
    </section>
  );
}

/** The one sentence plus the "= X Folgen" comparison. */
function WeeklySentence({
  used,
  dayCount,
  settings,
}: {
  used: number;
  dayCount: number;
  settings: { baselineMinutes: number; episodeMinutes: number };
}) {
  const review = weeklyReview(used, dayCount, settings.baselineMinutes, settings.episodeMinutes);
  if (!review.text) return null;
  return (
    <div className="week-review">
      <p className="week-sentence">{review.text}</p>
      {review.episodes > 0 && (
        <p className="week-compare">
          = {review.episodes} {review.episodes === 1 ? "Folge" : "Folgen"} deiner Serie ({settings.episodeMinutes} Min)
        </p>
      )}
    </div>
  );
}

/** "Warum ich öffne": the last 20 reasons and the chips of this week. */
function WhySection({ entries }: { entries: WhyEntry[] }) {
  const summary = whySummary(entries, Date.now());
  if (summary.recent.length === 0) return null;
  return (
    <section className="card why-card">
      <div className="row-between">
        <span className="label">Warum ich öffne</span>
        <span className="label dim">letzte 20</span>
      </div>
      {summary.top && (
        <p className="note">
          Diese Woche am häufigsten: <b>{summary.top}</b> ({summary.week[0]?.count}×).
        </p>
      )}
      {summary.week.length > 0 && (
        <div className="why-chips">
          {summary.week.map((chip) => (
            <span className="why-chip" key={chip.label}>
              {chip.label} <b>{chip.count}</b>
            </span>
          ))}
        </div>
      )}
      <div className="why-list">
        {summary.recent.map((entry, index) => (
          <div className="why-row" key={`${entry.at}-${index}`}>
            <span className="why-time">{timeShort(entry.at)}</span>
            <span className="why-text">
              {whyLabel(entry)}
              {entry.text && <span className="why-own"> „{entry.text}“</span>}
            </span>
            <span className="why-app">{entry.group || "App"}</span>
          </div>
        ))}
      </div>
    </section>
  );
}

function PartyLine({ minutes }: { minutes: number }) {
  if (minutes <= 0) return null;
  return (
    <p className="tiny party-line">
      🎉 {shortSpan(minutes)} Party-Zeit diese Woche – zählt nicht als Schulden und bricht die Serie nicht.
    </p>
  );
}

function GuardStats({ onTrain }: { onTrain?: () => void }) {
  const { settings } = useApp();
  const [days, setDays] = useState<GuardDayStat[] | null>(null);
  const [reasons, setReasons] = useState<WhyEntry[]>([]);
  const keys = useMemo(() => Array.from({ length: 14 }, (_, index) => daysAgo(13 - index)), []);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void Promise.all([guardStats(), guardReasons()]).then(([next, why]) => {
        if (!alive) return;
        setDays(next);
        setReasons(why);
      });
    };
    load();
    const id = setInterval(load, 5000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  const byDay = new Map((days ?? []).map((day) => [day.day, day]));
  const rows: StatDay[] = keys.map((key) => {
    const found = byDay.get(key);
    return found
      ? {
          day: key,
          earned: found.earned + found.earnedAlt,
          earnedTraining: found.earned,
          earnedAlt: found.earnedAlt,
          used: found.used,
          apps: found.apps,
          allowed: found.allowed,
          limit: found.limit,
          carry: found.carry,
          borrowed: found.borrowed,
          debt: found.debt,
          partyCredit: found.partyCredit,
          late: found.late,
          night: found.night,
          party: found.party,
        }
      : { day: key, earned: 0, used: 0, apps: [] };
  });
  const thisWeek = rows.slice(7);
  const today = rows[rows.length - 1];
  const todayGuard = (days ?? []).find((day) => day.day === today.day);
  const konto = <KontoBlock view={guardAccountView(todayGuard, settings.perRep.pushup)} />;
  const todayTotals = dayTotals([today]);
  const weekTotals = dayTotals(thisWeek);
  const partyWeek = partyMinutes(thisWeek);
  const latest = latestTime(thisWeek);
  const nights = nightsAfterMidnight(thisWeek);
  // Only days that really happened: a fresh install must not look like a
  // week of saved time against the old baseline.
  const activeDays =
    thisWeek.filter(
      (day) =>
        day.used + day.earned + (day.party ?? 0) > 0 ||
        day.apps.some((app) => app.opens > 0 || app.resisted > 0),
    ).length || 1;
  const empty = weekTotals.used + weekTotals.earned + weekTotals.opens + weekTotals.resisted + partyWeek === 0;

  if (days === null) {
    return (
      <section className="card loading-card" aria-busy="true">
        <span className="spinner" aria-hidden="true" />
        <p className="note">Lade Statistik …</p>
      </section>
    );
  }

  if (empty) {
    return (
      <>
        {konto}
        <EmptyStats onTrain={onTrain} />
      </>
    );
  }

  return (
    <>
      {konto}
      <Tiles
        items={[
          { value: `${todayTotals.opens}`, label: "Heute geöffnet" },
          { value: `${todayTotals.resisted}`, label: "Doch nicht" },
          { value: `${todayTotals.saved} Min`, label: "Gesparte Zeit" },
          { value: shortSpan(todayTotals.used), label: "Zeit in Social Media" },
          { value: latest || "–", label: "Späteste Uhrzeit" },
          { value: `${nights}`, label: "Nächte nach Mitternacht" },
        ]}
      />

      <WeeklySentence used={weekTotals.used} dayCount={activeDays} settings={settings} />

      <section className="card">
        <div className="row-between">
          <span className="label">7 Tage</span>
          <span className="legend">
            <i className="dot earned" /> verdient <i className="dot used" /> verbraucht
          </span>
        </div>
        <WeekChart days={thisWeek} />
        <p className="tiny">
          Diese Woche {shortSpan(weekTotals.used)} in Social Media · {shortSpan(weekTotals.earned)} verdient.
        </p>
        <PartyLine minutes={partyWeek} />
      </section>

      <WhySection entries={reasons} />

      <details className="card stat-days">
        <summary className="row-between">
          <span className="label">Pro Tag</span>
          <span className="label dim">antippen</span>
        </summary>
        {[...thisWeek].reverse().map((day) => {
          const totals = dayTotals([day]);
          const split = dayBreakdown({
            limit: day.limit ?? 0,
            earnedTraining: day.earnedTraining ?? day.earned,
            earnedAlt: day.earnedAlt ?? 0,
            borrowed: day.borrowed ?? 0,
            carry: day.carry ?? 0,
            debt: day.debt ?? 0,
            partyCredit: day.partyCredit ?? 0,
            used: day.used,
            allowed: day.allowed,
          });
          return (
            <div className="stat-day" key={day.day}>
              <div className="row-between stat-day-head">
                <b>{dateShort(day.day)}</b>
                <span className="label dim">
                  {day.earned > 0 ? `+${day.earned} Min · ` : ""}
                  {day.used} Min genutzt
                </span>
              </div>
              <p className="tiny">
                {totals.opens}× geöffnet · {totals.resisted}× doch nicht · ~{totals.saved} Min gespart
                {day.party ? ` · ${day.party} Min Party` : ""}
                {day.late ? ` · bis ${day.late}` : ""}
              </p>
              <div className="day-split">
                {split.parts.map((part) => (
                  <span key={part.label}>
                    {part.label} <b>{part.value}</b>
                  </span>
                ))}
              </div>
              <p className="day-sentence">{split.sentence}</p>
            </div>
          );
        })}
      </details>
    </>
  );
}

function WebStats() {
  const state = useApp();
  const keys = useMemo(() => Array.from({ length: 7 }, (_, index) => daysAgo(6 - index)), []);
  const rows = keys.map((key) => state.days[key] ?? emptyDay(key, state.settings.budget));
  const week: StatDay[] = rows.map((day) => ({
    day: day.date,
    earned: day.earned,
    used: day.used,
    apps: [],
    allowed: day.budget + day.earned,
    party: day.party,
  }));
  const weekTotals = dayTotals(week);
  const partyWeek = partyMinutes(week);
  const activeDays = week.filter((day) => day.used + day.earned + (day.party ?? 0) > 0).length || 1;
  const today = rows[rows.length - 1];
  const konto = (
    <KontoBlock
      view={webAccountView(today, Math.max(0, balanceOf(state)), debtOf(state), state.settings.perRep.pushup)}
    />
  );
  const todayReps = ACTIVITIES.reduce((sum, activity) => sum + today.reps[activity.id], 0);
  const trained = rows.filter((day) => ACTIVITIES.some((activity) => day.reps[activity.id] > 0)).length;
  const weekReps = rows.reduce(
    (sum, day) => sum + ACTIVITIES.reduce((inner, activity) => inner + day.reps[activity.id], 0),
    0,
  );
  const empty = weekTotals.used + weekTotals.earned + weekReps + partyWeek === 0;

  if (empty) {
    return (
      <>
        {konto}
        <EmptyStats web />
      </>
    );
  }

  return (
    <>
      {konto}
      <Tiles
        items={[
          { value: `${weekTotals.opens}`, label: "Öffnungen" },
          { value: `${weekTotals.resisted}`, label: "Doch nicht" },
          { value: `${weekTotals.saved} Min`, label: "Gesparte Zeit" },
          { value: shortSpan(weekTotals.used), label: "Zeit in Social Media" },
          { value: "–", label: "Späteste Uhrzeit" },
          { value: "–", label: "Nächte nach Mitternacht" },
        ]}
      />

      <WeeklySentence used={weekTotals.used} dayCount={activeDays} settings={state.settings} />

      <section className="card">
        <div className="row-between">
          <span className="label">Letzte 7 Tage</span>
          <span className="legend">
            <i className="dot earned" /> verdient <i className="dot used" /> verbraucht
          </span>
        </div>
        <WeekChart days={week} />
        <PartyLine minutes={partyWeek} />
      </section>

      <section className="card">
        <div className="row-between">
          <span className="label">Training</span>
          <span className="label dim">
            {trained} {trained === 1 ? "Tag" : "Tage"} · {todayReps} heute
          </span>
        </div>
        {ACTIVITIES.map((activity) => {
          const reps = rows.reduce((sum, day) => sum + day.reps[activity.id], 0);
          const share = weekReps > 0 ? reps / weekReps : 0;
          return (
            <div className="bar-row" key={activity.id}>
              <div className="bar-head">
                <span>
                  <span aria-hidden="true">{activity.emoji}</span> {activity.label}
                </span>
                <b>{reps}</b>
              </div>
              <div className="bar-track">
                <span className="bar-fill" style={{ width: `${Math.max(2, share * 100)}%` }} />
              </div>
            </div>
          );
        })}
      </section>
    </>
  );
}

/** Today's earned minutes by source, as far as the app keeps them apart. */
function CreditSplit() {
  const state = useApp();
  const today = state.days[dayKey()];
  const manual = manualMinutes(today?.manual ?? [], state.settings.manualMaxMinutes);
  const camera = Math.max(0, (today?.earned ?? 0) - manual);
  if (camera + manual === 0) return null;
  return (
    <section className="card" aria-label="Verdient heute">
      <span className="label">Verdient heute</span>
      <div className="day-split">
        <span>
          Kamera <b>{camera}</b>
        </span>
        <span>
          Manuell <b>{manual}</b>
        </span>
      </div>
      <p className="tiny">
        Lernen, Mathe und Mails kommen vom Wächter dazu und erscheinen dort als „verdient“.
      </p>
    </section>
  );
}

export function StatsView({ onTrain, onBack }: { onTrain?: () => void; onBack?: () => void }) {
  return (
    <div className="view stats-view">
      {onBack && (
        <button className="back-btn" onClick={onBack}>
          ← Mehr
        </button>
      )}
      <header className="page-head">
        <h1 className="page-title">Statistik</h1>
        <p className="page-sub">Diese Woche, pro Tag und App: Öffnungen, Widerstand, Zeit.</p>
      </header>
      <CreditSplit />
      <StreakCalendar />
      {isNativeApp() ? <GuardStats onTrain={onTrain} /> : <WebStats />}
    </div>
  );
}
