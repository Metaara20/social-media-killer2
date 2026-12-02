import { useEffect, useMemo, useState, type CSSProperties } from "react";
import { daysAgo, emptyDay, useApp } from "../lib/store";
import { dateShort, weekdayShort } from "../lib/format";
import { ACTIVITIES } from "../lib/types";
import { guardStats, isNativeApp, type GuardDayStat } from "../lib/guard";
import { compareWeeks, dayTotals, shortSpan, type StatDay } from "../lib/stats";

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

function GuardStats({ onTrain }: { onTrain?: () => void }) {
  const [days, setDays] = useState<GuardDayStat[] | null>(null);
  const keys = useMemo(() => Array.from({ length: 14 }, (_, index) => daysAgo(13 - index)), []);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void guardStats().then((next) => {
        if (alive) setDays(next);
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
      ? { day: key, earned: found.earned, used: found.used, apps: found.apps }
      : { day: key, earned: 0, used: 0, apps: [] };
  });
  const thisWeek = rows.slice(7);
  const lastWeek = rows.slice(0, 7);
  const today = rows[rows.length - 1];
  const todayTotals = dayTotals([today]);
  const weekTotals = dayTotals(thisWeek);
  const lastTotals = dayTotals(lastWeek);
  const comparison = compareWeeks(weekTotals.used, lastTotals.used, lastTotals.used + lastTotals.earned > 0);
  const empty =
    weekTotals.used + weekTotals.earned + weekTotals.opens + weekTotals.resisted === 0;

  if (days === null) {
    return (
      <section className="card loading-card" aria-busy="true">
        <span className="spinner" aria-hidden="true" />
        <p className="note">Lade Statistik …</p>
      </section>
    );
  }

  if (empty) return <EmptyStats onTrain={onTrain} />;

  return (
    <>
      <Tiles
        items={[
          { value: `${todayTotals.opens}`, label: "Heute geöffnet" },
          { value: `${todayTotals.resisted}`, label: "Doch nicht (widerstanden)" },
          { value: `${todayTotals.saved} Min`, label: "Gesparte Zeit (geschätzt)" },
          { value: shortSpan(todayTotals.used), label: "Zeit in Social Media" },
        ]}
      />

      {comparison && <p className="week-sentence">{comparison}</p>}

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
      </section>

      <details className="card stat-days">
        <summary className="row-between">
          <span className="label">Pro Tag</span>
          <span className="label dim">antippen</span>
        </summary>
        {[...thisWeek].reverse().map((day) => {
          const totals = dayTotals([day]);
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
              </p>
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
  const prevKeys = useMemo(() => Array.from({ length: 7 }, (_, index) => daysAgo(13 - index)), []);
  const rows = keys.map((key) => state.days[key] ?? emptyDay(key, state.settings.budget));
  const prevRows = prevKeys.map((key) => state.days[key] ?? emptyDay(key, state.settings.budget));
  const week: StatDay[] = rows.map((day) => ({ day: day.date, earned: day.earned, used: day.used, apps: [] }));
  const previous: StatDay[] = prevRows.map((day) => ({
    day: day.date,
    earned: day.earned,
    used: day.used,
    apps: [],
  }));
  const weekTotals = dayTotals(week);
  const lastTotals = dayTotals(previous);
  const today = rows[rows.length - 1];
  const todayReps = ACTIVITIES.reduce((sum, activity) => sum + today.reps[activity.id], 0);
  const trained = rows.filter((day) => ACTIVITIES.some((activity) => day.reps[activity.id] > 0)).length;
  const weekReps = rows.reduce(
    (sum, day) => sum + ACTIVITIES.reduce((inner, activity) => inner + day.reps[activity.id], 0),
    0,
  );
  const comparison = compareWeeks(weekTotals.used, lastTotals.used, lastTotals.used + lastTotals.earned > 0);
  const empty = weekTotals.used + weekTotals.earned + weekReps === 0;

  if (empty) return <EmptyStats web />;

  return (
    <>
      <Tiles
        items={[
          { value: shortSpan(today.used), label: "Heute genutzt" },
          { value: shortSpan(today.earned), label: "Heute verdient" },
          { value: `${todayReps}`, label: "Wiederholungen heute" },
          { value: `${trained}`, label: "Tage trainiert" },
        ]}
      />

      {comparison && <p className="week-sentence">{comparison}</p>}

      <section className="card">
        <div className="row-between">
          <span className="label">Letzte 7 Tage</span>
          <span className="legend">
            <i className="dot earned" /> verdient <i className="dot used" /> verbraucht
          </span>
        </div>
        <WeekChart days={week} />
      </section>

      <section className="card">
        <div className="row-between">
          <span className="label">Übungen diese Woche</span>
          <span className="label dim">{weekReps} Wiederholungen</span>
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

export function StatsView({ onTrain }: { onTrain?: () => void }) {
  return (
    <div className="view stats-view">
      <header className="page-head">
        <h1 className="page-title">Statistik</h1>
        <p className="page-sub">Pro Tag und App: Öffnungen, Widerstand, Zeit.</p>
      </header>
      {isNativeApp() ? <GuardStats onTrain={onTrain} /> : <WebStats />}
    </div>
  );
}
