import { useEffect, useMemo, useState } from "react";
import { daysAgo, emptyDay, useApp } from "../lib/store";
import { dateShort, weekdayShort } from "../lib/format";
import { ACTIVITIES } from "../lib/types";
import { guardStats, isNativeApp, type GuardDayStat } from "../lib/guard";

/** What one resisted opening was probably worth, from the app's own average. */
function savedMinutes(app: { opens: number; resisted: number; used: number }): number {
  const average = app.opens > 0 ? app.used / app.opens : 2;
  return Math.round(app.resisted * Math.max(1, average));
}

function GuardStats() {
  const [days, setDays] = useState<GuardDayStat[] | null>(null);
  const keys = useMemo(() => Array.from({ length: 7 }, (_, index) => daysAgo(6 - index)), []);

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
  const rows = keys.map((key) => byDay.get(key) ?? { day: key, earned: 0, used: 0, apps: [] });
  const opens = rows.reduce((sum, day) => sum + day.apps.reduce((inner, app) => inner + app.opens, 0), 0);
  const resisted = rows.reduce((sum, day) => sum + day.apps.reduce((inner, app) => inner + app.resisted, 0), 0);
  const saved = rows.reduce(
    (sum, day) => sum + day.apps.reduce((inner, app) => inner + savedMinutes(app), 0),
    0,
  );
  const earned = rows.reduce((sum, day) => sum + day.earned, 0);
  const used = rows.reduce((sum, day) => sum + day.used, 0);

  return (
    <>
      <div className="stat-tiles">
        <div className="tile">
          <b>{opens}</b>
          <span>Öffnungen diese Woche</span>
        </div>
        <div className="tile">
          <b>{resisted}</b>
          <span>widerstanden</span>
        </div>
        <div className="tile">
          <b>{saved}</b>
          <span>Min geschätzt gespart</span>
        </div>
      </div>

      <section className="card">
        <div className="row-between">
          <span className="label">7 Tage</span>
          <span className="label dim">
            +{earned} Min verdient · {used} Min genutzt
          </span>
        </div>
        {[...rows].reverse().map((day) => {
          const dayOpens = day.apps.reduce((sum, app) => sum + app.opens, 0);
          const dayResisted = day.apps.reduce((sum, app) => sum + app.resisted, 0);
          const daySaved = day.apps.reduce((sum, app) => sum + savedMinutes(app), 0);
          return (
            <div className="stat-day" key={day.day}>
              <div className="row-between stat-day-head">
                <b>{dateShort(day.day)}</b>
                <span className="label dim">
                  {day.earned > 0 ? `+${day.earned} Min · ` : ""}
                  {day.used} Min genutzt
                </span>
              </div>
              {day.apps.length === 0 ? (
                <p className="tiny">Keine überwachte App geöffnet.</p>
              ) : (
                <>
                  <p className="tiny">
                    {dayOpens}× geöffnet · {dayResisted}× doch nicht · ~{daySaved} Min gespart
                  </p>
                  {day.apps.map((app) => (
                    <div className="stat-app" key={app.pkg}>
                      <div className="row-between">
                        <span>{app.label || app.pkg}</span>
                        <b>{app.used} Min</b>
                      </div>
                      <span className="tiny">
                        {app.opens}× geöffnet · {app.resisted}× widerstanden · ~{savedMinutes(app)} Min gespart
                      </span>
                    </div>
                  ))}
                </>
              )}
            </div>
          );
        })}
      </section>
    </>
  );
}

function WebStats() {
  const state = useApp();
  const keys = useMemo(() => Array.from({ length: 7 }, (_, index) => daysAgo(6 - index)), []);
  const rows = keys.map((key) => ({ key, day: state.days[key] ?? emptyDay(key, state.settings.budget) }));
  const max = Math.max(
    state.settings.budget,
    ...rows.map((row) => Math.max(row.day.used, row.day.earned)),
    1,
  );

  const allDays = Object.values(state.days);
  const totalEarned = allDays.reduce((sum, day) => sum + day.earned, 0);
  const totalReps = allDays.reduce(
    (sum, day) => sum + ACTIVITIES.reduce((inner, activity) => inner + day.reps[activity.id], 0),
    0,
  );
  const trained = allDays.filter((day) => ACTIVITIES.some((activity) => day.reps[activity.id] > 0)).length;
  const lastWeekReps = rows.reduce(
    (sum, row) => sum + ACTIVITIES.reduce((inner, activity) => inner + row.day.reps[activity.id], 0),
    0,
  );

  return (
    <>
      <section className="card">
        <div className="row-between">
          <span className="label">Letzte 7 Tage</span>
          <span className="legend">
            <i className="dot earned" /> verdient <i className="dot used" /> verbraucht
          </span>
        </div>
        <div className="chart">
          {rows.map((row) => (
            <div className="chart-col" key={row.key}>
              <div className="chart-bars">
                <div
                  className="chart-bar earned"
                  style={{ height: `${(row.day.earned / max) * 100}%` }}
                  title={`${row.day.earned} Min verdient`}
                />
                <div
                  className="chart-bar used"
                  style={{ height: `${(row.day.used / max) * 100}%` }}
                  title={`${row.day.used} Min verbraucht`}
                />
              </div>
              <span className={`chart-day ${row.key === keys[keys.length - 1] ? "today" : ""}`}>
                {weekdayShort(row.key).slice(0, 2)}
              </span>
            </div>
          ))}
        </div>
      </section>

      <div className="stat-tiles">
        <div className="tile">
          <b>{lastWeekReps}</b>
          <span>Wiederholungen diese Woche</span>
        </div>
        <div className="tile">
          <b>{totalEarned}</b>
          <span>Min insgesamt verdient</span>
        </div>
        <div className="tile">
          <b>{trained}</b>
          <span>Tage trainiert</span>
        </div>
      </div>

      <section className="card">
        <div className="row-between">
          <span className="label">Insgesamt</span>
          <span className="label dim">{totalReps} Wiederholungen</span>
        </div>
        {ACTIVITIES.map((activity) => {
          const reps = allDays.reduce((sum, day) => sum + day.reps[activity.id], 0);
          const share = totalReps > 0 ? reps / totalReps : 0;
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

export function StatsView() {
  return (
    <div className="view">
      <header className="page-head">
        <h1 className="page-title">Statistik</h1>
        <p className="page-sub">Pro Tag und App: Öffnungen, Widerstand, Zeit.</p>
      </header>
      {isNativeApp() ? <GuardStats /> : <WebStats />}
    </div>
  );
}
