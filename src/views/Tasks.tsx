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

/** How long a ticked task stays visible, struck through, before it leaves the list. */
const TICK_ANIM_MS = 700;

/**
 * The "To-Do-Aufgaben" screen: the full Daily Plan from Notion, all items,
 * open to-dos first in the list. Ticking writes to Notion and only counts
 * when Notion confirms; then the task pays its minutes into the account and
 * leaves the list. Works offline from the local cache.
 */
export function TasksView({ onBack }: { onBack: () => void }) {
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
  const stale = cache !== null && !planCacheFresh(cache);
  // Open to-dos and tasks plus headings and notes; a ticked task stays for a
  // moment (strike-through), then it disappears from the list.
  const shown = [...items]
    .sort((a, b) => Number(a.checked) - Number(b.checked))
    .filter(
      (item) =>
        item.kind === "heading" ||
        item.kind === "paragraph" ||
        !item.checked ||
        ticked[item.id] === true,
    );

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

  return (
    <div className="view tasks-view">
      <button className="back-btn" onClick={onBack}>
        ← Zurück
      </button>
      <header className="page-head">
        <h1 className="page-title">To-Do-Aufgaben</h1>
        <p className="page-sub">Deine Aufgaben aus Notion.</p>
      </header>

      <section className="card plan-card" aria-label="To-Do-Aufgaben">
        <div className="row-between">
          <span className="label">Aufgaben</span>
          <button className="btn ghost plan-refresh" disabled={busy || !source} onClick={() => void refresh(true)}>
            {busy ? "lädt …" : "Aktualisieren"}
          </button>
        </div>

        {!source && (
          <p className="note">Kein Daily Plan eingetragen. Öffne Einstellungen → Notion → Daily Plan und füge den Link ein.</p>
        )}
        <p className="tiny plan-credit-line">
          Heute bezahlt: {creditState.paid} / {settings.planMaxMinutes} Min
        </p>
        {cache && (
          <p className="tiny">
            {open.length} offen
            {stale ? " · offline oder älter als 10 Min" : ""}
          </p>
        )}
        {credit && <p className="tiny home-credit-note">{credit}</p>}
        {pendingCredits.map((entry) => (
          <p key={entry.id} className="tiny neg plan-credit-error">
            Abgehakt, Gutschrift fehlgeschlagen –{" "}
            <button type="button" className="link-btn plan-retry" onClick={() => void creditTask(entry)}>
              erneut versuchen
            </button>
          </p>
        ))}
        {error && <p className="tiny neg">{error}</p>}

        {source && cache && open.length === 0 && !busy && <p className="tiny">Heute erledigt.</p>}

        {source && !cache && !busy && (
          <p className="tiny">Noch nichts geladen. Ziehe die Seite nach unten oder tippe auf „Aktualisieren“.</p>
        )}

        {shown.length > 0 && (
          <ul className="plan-list">
            {shown.map((item) => {
              if (item.kind === "heading") {
                return (
                  <li key={item.id} className="plan-heading">
                    <b>{item.text}</b>
                  </li>
                );
              }
              if (item.kind === "paragraph") {
                return (
                  <li key={item.id} className="plan-text">
                    {item.text}
                  </li>
                );
              }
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
        )}
      </section>
    </div>
  );
}
