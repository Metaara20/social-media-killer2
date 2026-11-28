import { useMemo } from "react";
import { daysAgo, emptyDay, useApp } from "../lib/store";
import { weekdayShort } from "../lib/format";
import { ACTIVITIES } from "../lib/types";

export function StatsView() {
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
  const trained = allDays.filter((day) =>
    ACTIVITIES.some((activity) => day.reps[activity.id] > 0),
  ).length;
  const lastWeekReps = rows.reduce(
    (sum, row) => sum + ACTIVITIES.reduce((inner, activity) => inner + row.day.reps[activity.id], 0),
    0,
  );

  return (
    <div className="view">
      <header className="page-head">
        <h1 className="page-title">Stats</h1>
        <p className="page-sub">Seven days of scroll against seven days of work.</p>
      </header>

      <section className="card">
        <div className="row-between">
          <span className="label">Last 7 days</span>
          <span className="legend">
            <i className="dot earned" /> earned <i className="dot used" /> used
          </span>
        </div>
        <div className="chart">
          {rows.map((row) => (
            <div className="chart-col" key={row.key}>
              <div className="chart-bars">
                <div
                  className="chart-bar earned"
                  style={{ height: `${(row.day.earned / max) * 100}%` }}
                  title={`${row.day.earned} min earned`}
                />
                <div
                  className="chart-bar used"
                  style={{ height: `${(row.day.used / max) * 100}%` }}
                  title={`${row.day.used} min used`}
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
          <span>reps this week</span>
        </div>
        <div className="tile">
          <b>{totalEarned}</b>
          <span>min earned all time</span>
        </div>
        <div className="tile">
          <b>{trained}</b>
          <span>days trained</span>
        </div>
      </div>

      <section className="card">
        <div className="row-between">
          <span className="label">All time</span>
          <span className="label dim">{totalReps} reps</span>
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
    </div>
  );
}
