import { useEffect, useRef, useState } from "react";
import {
  markPlanItemChecked,
  onPlanChanged,
  openPlanItems,
  planCacheFresh,
  readPlanCache,
  refreshDailyPlan,
  taskBonusMinutes,
  tickPlanItem,
  type PlanCache,
  type PlanItem,
} from "../lib/dailyPlan";
import { syncPlanToGuard } from "../lib/guard";
import { notionToken } from "../lib/notionHttp";
import { PLAN_CREDIT_EVENT, creditNote, taskCreditBadge } from "../lib/planCredit";
import { creditPlanTaskAnywhere } from "../lib/planCreditRun";
import { useApp } from "../lib/store";
import { usePlanCreditState } from "../lib/usePlanCredit";
import { Card } from "./Card";

/** How many tasks fit in the compact "Heute" card on Home. */
const HOME_ITEMS = 4;
/** How long a ticked task stays visible, struck through, before it leaves the list. */
const TICK_ANIM_MS = 700;

function standText(fetchedAt: number): string {
  try {
    return new Date(fetchedAt).toLocaleString("de-DE", {
      weekday: "short",
      hour: "2-digit",
      minute: "2-digit",
    });
  } catch {
    return new Date(fetchedAt).toLocaleTimeString();
  }
}

/**
 * The compact "Heute" card on the home screen: the cached Daily Plan with at
 * most four open tick boxes (to-dos and database tasks, habit rows included).
 * A tick is written to Notion and only counts when Notion confirms; then the
 * task pays its minutes into the account (debt first, daily cap, once a day)
 * and leaves the list. "Alle" opens the full list.
 */
export function DailyPlanCard({ onAll }: { onAll?: () => void }) {
  const state = useApp();
  const settings = state.settings;
  const source = settings.notionPlan.trim();
  const [cache, setCache] = useState<PlanCache | null>(() => readPlanCache());
  const [busy, setBusy] = useState(false);
  const [tickBusy, setTickBusy] = useState("");
  const [ticked, setTicked] = useState<Record<string, boolean>>({});
  const [credit, setCredit] = useState("");
  const [error, setError] = useState("");
  /** Notion confirmed the tick, but the credit call failed: retry only the credit. */
  const [pendingCredits, setPendingCredits] = useState<{ id: string; text: string; bonus: number }[]>([]);
  const { state: creditState, setState: setCreditState } = usePlanCreditState();
  const touchY = useRef(0);
  const creditTimer = useRef(0);

  useEffect(() => {
    const sync = () => setCache(readPlanCache());
    sync();
    return onPlanChanged(sync);
  }, []);

  useEffect(
    () => () => {
      window.clearTimeout(creditTimer.current);
    },
    [],
  );

  const items = cache?.items ?? [];
  const open = openPlanItems(items);
  // Open to-dos and tasks (habits are database tasks); a just-ticked one stays
  // for a moment so the strike-through animation is visible, then it goes.
  const visible = items
    .filter((item) => (item.kind === "todo" || item.kind === "task") && (!item.checked || ticked[item.id] === true))
    .slice(0, HOME_ITEMS);
  const stale = cache !== null && !planCacheFresh(cache);

  const refresh = async (force: boolean) => {
    if (busy || !source) return;
    setBusy(true);
    setError("");
    const result = await refreshDailyPlan({
      source,
      doneProp: settings.notionPlanDoneProp,
      dateProp: settings.notionPlanDateProp,
      force,
    });
    if (result.ok) {
      setCache(result.cache);
      void syncPlanToGuard(settings);
    } else {
      setError(result.error ?? "Notion hat nicht geantwortet.");
      setCache(result.cache ?? readPlanCache());
    }
    setBusy(false);
  };

  const creditTask = async (entry: { id: string; text: string; bonus: number }) => {
    const wasPaid = creditState.ids.includes(entry.id);
    const { result, state: next } = await creditPlanTaskAnywhere(entry.id, entry.bonus, settings.planMaxMinutes);
    setCreditState(next);
    if (!result.ok) {
      setPendingCredits((list) => (list.some((item) => item.id === entry.id) ? list : [...list, entry]));
      return;
    }
    setPendingCredits((list) => list.filter((item) => item.id !== entry.id));
    window.dispatchEvent(new Event(PLAN_CREDIT_EVENT));
    const note =
      result.minutes > 0
        ? creditNote(entry.text, result.minutes, result.debtMinutes, result.accountMinutes)
        : wasPaid
          ? `„${entry.text}“ erledigt · war schon bezahlt.`
          : `„${entry.text}“ erledigt · Tageslimit für Aufgaben erreicht.`;
    setCredit(note);
    window.clearTimeout(creditTimer.current);
    creditTimer.current = window.setTimeout(() => setCredit(""), 5000);
  };

  const tick = async (item: PlanItem) => {
    if (tickBusy) return;
    setTickBusy(item.id);
    setError("");
    // Only a tick that Notion confirmed counts: the cache is updated after ok.
    const result = await tickPlanItem(notionToken(), item);
    if (result.ok) {
      const bonus = taskBonusMinutes(item.id, settings.planTaskMinutes, settings.planBonus);
      setCache(markPlanItemChecked(item.id));
      setTicked((previous) => ({ ...previous, [item.id]: true }));
      window.setTimeout(() => {
        setTicked((previous) => {
          const next = { ...previous };
          delete next[item.id];
          return next;
        });
      }, TICK_ANIM_MS);
      await creditTask({ id: item.id, text: item.text, bonus });
      void syncPlanToGuard(settings);
    } else {
      setError(result.error ?? "Notion hat das Abhaken nicht bestätigt.");
    }
    setTickBusy("");
  };

  const creditLine = credit ? <p className="tiny home-credit-note">{credit}</p> : null;

  // Empty, done or not connected: one calm line instead of an empty card.
  if (!source) {
    return (
      <>
        <p className="home-calm-line">
          <span>Heute: keine Aufgaben verbunden.</span>
          {onAll && (
            <button type="button" className="btn tertiary home-calm-action" onClick={onAll}>
              To-Do öffnen
            </button>
          )}
        </p>
        {creditLine}
      </>
    );
  }
  if (!cache && !busy) {
    return (
      <p className="home-calm-line">
        <span>Heute: noch nichts geladen.</span>
        <button type="button" className="btn tertiary home-calm-action" onClick={() => void refresh(true)}>
          Laden
        </button>
      </p>
    );
  }
  if (cache && open.length === 0) {
    return (
      <>
        <p className="home-calm-line">
          <span>Heute erledigt.</span>
          {onAll && (
            <button type="button" className="btn tertiary home-calm-action" onClick={onAll}>
              Alle
            </button>
          )}
        </p>
        {creditLine}
      </>
    );
  }

  return (
    <Card
      className="plan-card home-today-card"
      aria-label="Heute"
      onTouchStart={(event) => {
        touchY.current = event.touches[0]?.clientY ?? 0;
      }}
      onTouchEnd={(event) => {
        const endY = event.changedTouches[0]?.clientY ?? 0;
        if (endY - touchY.current > 70) void refresh(true);
      }}
    >
      <div className="row-between">
        <span className="label">Heute</span>
        <span className="home-today-actions">
          <button
            type="button"
            className="icon-btn"
            aria-label="Aktualisieren"
            title={busy ? "lädt …" : "Aktualisieren"}
            disabled={busy}
            onClick={() => void refresh(true)}
          >
            ↻
          </button>
          {onAll && (
            <button type="button" className="btn tertiary home-all" onClick={onAll}>
              Alle
            </button>
          )}
        </span>
      </div>

      <p className="tiny plan-credit-line">
        Heute bezahlt: {creditState.paid} / {settings.planMaxMinutes} Min
      </p>

      {visible.length > 0 ? (
        <ul className="plan-list">
          {visible.map((item) => {
            const badge = taskCreditBadge(
              item.id,
              taskBonusMinutes(item.id, settings.planTaskMinutes, settings.planBonus),
              creditState,
              settings.planMaxMinutes,
            );
            return (
              <li key={item.id} className={`plan-todo${item.checked ? " done" : ""}`}>
                <label>
                  <input
                    type="checkbox"
                    checked={item.checked}
                    disabled={item.checked || tickBusy === item.id}
                    onChange={() => void tick(item)}
                  />{" "}
                  <span>{item.text}</span>
                  <b className={`plan-min-tag badge-${badge.kind}`}>{badge.label}</b>
                </label>
              </li>
            );
          })}
        </ul>
      ) : (
        <p className="tiny">Keine offenen Aufgaben. Ziehe die Karte nach unten, um neu zu laden.</p>
      )}

      {creditLine}

      {pendingCredits.map((entry) => (
        <p key={entry.id} className="tiny neg plan-credit-error">
          Abgehakt, Gutschrift fehlgeschlagen –{" "}
          <button type="button" className="link-btn plan-retry" onClick={() => void creditTask(entry)}>
            erneut versuchen
          </button>
        </p>
      ))}

      {open.length > 0 && (
        <p className="tiny">
          {open.length} offen
          {cache ? ` · Stand ${standText(cache.fetchedAt)}` : ""}
          {stale ? " · offline oder älter als 10 Min" : ""}
        </p>
      )}
      {error && <p className="tiny neg">{error}</p>}
    </Card>
  );
}
