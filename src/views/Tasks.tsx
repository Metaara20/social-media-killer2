import { useEffect, useState } from "react";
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
import { useApp } from "../lib/store";

/**
 * The "To-Do-Aufgaben" screen: the full Daily Plan from Notion, all items,
 * open to-dos first in the list. Ticking writes to Notion and only counts
 * when Notion confirms. Works offline from the local cache.
 */
export function TasksView({ onBack }: { onBack: () => void }) {
  const state = useApp();
  const settings = state.settings;
  const source = settings.notionPlan.trim();
  const [cache, setCache] = useState<PlanCache | null>(() => readPlanCache());
  const [busy, setBusy] = useState(false);
  const [tickBusy, setTickBusy] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    const sync = () => setCache(readPlanCache());
    sync();
    return onPlanChanged(sync);
  }, []);

  const items = cache?.items ?? [];
  const open = openPlanItems(items);
  const stale = cache !== null && !planCacheFresh(cache);
  const openFirst = [...items].sort((a, b) => Number(a.checked) - Number(b.checked));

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

  const tick = async (item: PlanItem) => {
    if (tickBusy) return;
    setTickBusy(item.id);
    setError("");
    const result = await tickPlanItem(notionToken(), item);
    if (result.ok) {
      setCache(markPlanItemChecked(item.id));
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
        {cache && (
          <p className="tiny">
            {open.length} offen
            {stale ? " · offline oder älter als 10 Min" : ""}
          </p>
        )}
        {error && <p className="tiny neg">{error}</p>}

        {source && openFirst.length === 0 && !busy && (
          <p className="tiny">Noch nichts geladen. Ziehe die Seite nach unten oder tippe auf „Aktualisieren“.</p>
        )}

        {openFirst.length > 0 && (
          <ul className="plan-list">
            {openFirst.map((item) => {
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
                  <b className="plan-min-tag">
                    {taskBonusMinutes(item.id, settings.planTaskMinutes, settings.planBonus)} Min
                  </b>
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
