import { useEffect, useRef, useState } from "react";
import {
  markPlanItemChecked,
  onPlanChanged,
  openPlanItems,
  planCacheFresh,
  readPlanCache,
  refreshDailyPlan,
  tickPlanItem,
  type PlanCache,
  type PlanItem,
} from "../lib/dailyPlan";
import { syncPlanToGuard } from "../lib/guard";
import { notionToken } from "../lib/notionHttp";
import { useApp } from "../lib/store";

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
 * The "Heute" card on the home screen. Shows the cached Daily Plan (max 5
 * items), works offline, shows the time of the last update and lets the
 * person tick to-dos right here. "Alle anzeigen" opens the full list.
 */
export function DailyPlanCard() {
  const state = useApp();
  const settings = state.settings;
  const source = settings.notionPlan.trim();
  const [cache, setCache] = useState<PlanCache | null>(() => readPlanCache());
  const [showAll, setShowAll] = useState(false);
  const [busy, setBusy] = useState(false);
  const [tickBusy, setTickBusy] = useState("");
  const [error, setError] = useState("");
  const touchY = useRef(0);

  useEffect(() => {
    const sync = () => setCache(readPlanCache());
    sync();
    return onPlanChanged(sync);
  }, []);

  if (!source) return null;

  const items = cache?.items ?? [];
  const open = openPlanItems(items);
  const shown = showAll ? items : items.slice(0, 5);
  const stale = cache !== null && !planCacheFresh(cache);

  const refresh = async (force: boolean) => {
    if (busy) return;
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
    // Only a tick that Notion confirmed counts: the cache is updated after ok.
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
    <section
      className="card plan-card"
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
        <button className="btn ghost plan-refresh" disabled={busy} onClick={() => void refresh(true)}>
          {busy ? "lädt …" : "Aktualisieren"}
        </button>
      </div>

      {cache && (
        <p className="tiny">
          Stand {standText(cache.fetchedAt)} · {open.length} offen
          {stale ? " · offline oder älter als 10 Min" : ""}
        </p>
      )}
      {!cache && !busy && (
        <p className="tiny">Noch nichts geladen. Ziehe die Karte nach unten oder tippe auf „Aktualisieren“.</p>
      )}
      {error && <p className="tiny neg">{error}</p>}

      {items.length > 0 && (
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
                </label>
              </li>
            );
          })}
        </ul>
      )}

      {items.length > 5 && (
        <button className="btn ghost" onClick={() => setShowAll((value) => !value)}>
          {showAll ? "Weniger anzeigen" : "Alle anzeigen"}
        </button>
      )}
    </section>
  );
}
