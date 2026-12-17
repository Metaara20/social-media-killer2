import { useEffect, useMemo, useState } from "react";
import { guardStats, isNativeApp, type GuardDayStat } from "../lib/guard";
import { dayKey, useApp } from "../lib/store";
import { streakDaysFromLedger, type StreakDay } from "../lib/streak";
import { monthCalendar, type DayMark } from "../lib/streakView";

const MARK_LABEL: Record<DayMark, string> = {
  done: "geschafft",
  missed: "verpasst",
  joker: "Joker",
  today: "heute",
  open: "offen",
  none: "keine Daten",
};

/**
 * Month calendar heat-map of the series days: done, today, missed, joker and
 * no data. It uses the same rows and the same joker rule as the streak.
 */
export function StreakCalendar() {
  const state = useApp();
  const native = isNativeApp();
  const today = dayKey();
  const [guardDays, setGuardDays] = useState<GuardDayStat[] | null>(null);
  const [offset, setOffset] = useState(0);

  useEffect(() => {
    if (!native) return;
    let alive = true;
    void guardStats().then((days) => {
      if (alive) setGuardDays(days);
    });
    return () => {
      alive = false;
    };
  }, [native]);

  const rows: StreakDay[] = useMemo(() => {
    if (native) {
      return (guardDays ?? []).map((day) => ({
        day: day.day,
        used: day.used,
        allowed: day.allowed,
        borrowed: day.borrowed,
        recorded: day.recorded !== false,
      }));
    }
    const ledger = Object.values(state.days).map((record) => ({
      day: record.date,
      budget: record.budget,
      earned: record.earned,
      used: record.used,
      borrowed: record.borrowed,
    }));
    return streakDaysFromLedger(ledger, state.settings.budget, state.settings.maxDebt, today);
  }, [native, guardDays, state.days, state.settings.budget, state.settings.maxDebt, today]);

  // Gap days the ledger filled in are not real days: the calendar shows no data.
  const recorded = rows.filter((row) => row.recorded !== false);

  const base = new Date();
  const shown = new Date(base.getFullYear(), base.getMonth() + offset, 1);
  const cells = monthCalendar(
    shown.getFullYear(),
    shown.getMonth(),
    recorded,
    today,
    state.settings.jokerEnabled,
  );
  const title = shown.toLocaleDateString("de-DE", { month: "long", year: "numeric" });

  return (
    <section className="card streak-calendar" aria-label="Kalender">
      <div className="row-between">
        <span className="label">Kalender</span>
        <div className="cal-nav">
          <button type="button" className="cal-btn" onClick={() => setOffset((value) => value - 1)} aria-label="Monat zurück">
            ‹
          </button>
          <b className="cal-title">{title}</b>
          <button
            type="button"
            className="cal-btn"
            onClick={() => setOffset((value) => value + 1)}
            aria-label="Monat vor"
            disabled={offset >= 0}
          >
            ›
          </button>
        </div>
      </div>
      <div className="cal-grid">
        {["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"].map((label) => (
          <span className="cal-head" key={label}>
            {label}
          </span>
        ))}
        {cells.map((cell, index) => (
          <span
            key={`${cell.day}-${index}`}
            className={`cal-cell ${cell.day ? cell.mark : "blank"}`}
            title={cell.day ? `${cell.day}: ${MARK_LABEL[cell.mark]}` : undefined}
          >
            {cell.label}
          </span>
        ))}
      </div>
      <p className="cal-legend">
        <i className="dot done" /> geschafft <i className="dot today" /> heute <i className="dot joker" /> Joker{" "}
        <i className="dot missed" /> verpasst
      </p>
    </section>
  );
}
