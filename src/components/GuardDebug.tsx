import { useEffect, useState } from "react";
import { guardDebug, type GuardDebug } from "../lib/guard";

const OVERLAYS: Record<string, string> = {
  block: "Sperrbild ist zu sehen",
  open: "Öffnungs-Pause ist zu sehen",
  breath: "Atem-Pause ist zu sehen",
  hint: "Kurzer Hinweis",
  "": "Nichts überdeckt",
};

const PAUSES: Record<string, string> = {
  off: "aus",
  breath: "Atmen",
  mirror: "Spiegel",
  intent: "Absicht",
  task: "Aufgabe",
};

/**
 * Small read-out of the guard's last tick: the whole account in one place, so
 * it is obvious why something is locked. No arithmetic of its own.
 */
export function GuardDebugCard() {
  const [data, setData] = useState<GuardDebug | null>(null);

  useEffect(() => {
    let alive = true;
    const load = () => {
      void guardDebug().then((next) => {
        if (alive) setData(next);
      });
    };
    load();
    const id = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, []);

  if (!data) return null;

  const updated = data.updatedAt ? new Date(data.updatedAt).toLocaleTimeString() : "—";

  return (
    <section className="card debug-card">
      <details>
        <summary className="row-between">
          <span className="label">Diagnose</span>
          <span className="label dim">{data.running ? "läuft" : "gestoppt"}</span>
        </summary>

        <div className="debug-grid">
          <div className="debug-row">
            <span>Limit</span>
            <b>{data.limit} Min</b>
          </div>
          <div className="debug-row">
            <span>Verdient</span>
            <b>+{data.bonus} Min</b>
          </div>
          <div className="debug-row">
            <span>Übertrag</span>
            <b>+{data.carry} Min</b>
          </div>
          <div className="debug-row">
            <span>Geborgt</span>
            <b>+{data.borrowed} Min</b>
          </div>
          <div className="debug-row">
            <span>Schulden</span>
            <b>−{data.debt} Min</b>
          </div>
          <div className="debug-row">
            <span>Genutzt</span>
            <b>{data.used} Min</b>
          </div>
          <div className="debug-row">
            <span>Erlaubt</span>
            <b>{data.totalAllowed} Min</b>
          </div>
          <div className="debug-row">
            <span>Übrig</span>
            <b>{data.totalLeft} Min</b>
          </div>
          <div className="debug-row">
            <span>App im Vordergrund</span>
            <b>{data.foregroundLabel || "—"}</b>
          </div>
          <div className="debug-row">
            <span>Paket</span>
            <b>{data.foreground || "—"}</b>
          </div>
          <div className="debug-row">
            <span>Gruppe</span>
            <b>{data.groupName || "nicht beobachtet"}</b>
          </div>
          <div className="debug-row">
            <span>Overlay</span>
            <b>{OVERLAYS[data.overlay] ?? data.overlay}</b>
          </div>
          <div className="debug-row">
            <span>Öffnungs-Pause</span>
            <b>{PAUSES[data.pause] ?? (data.pause || "—")}</b>
          </div>
          <div className="debug-row">
            <span>Heute geöffnet</span>
            <b>{data.opens}×</b>
          </div>
        </div>

        {data.groups.map((group) => (
          <div className="debug-row" key={group.id}>
            <span>{group.name}</span>
            <b>
              {group.used} / {group.allowed} Min
            </b>
          </div>
        ))}

        <p className="tiny">
          Letzte Prüfung {updated} · Pause alle {data.breakEvery || "—"} Min. Aktualisiert alle 2 Sekunden, solange
          dieser Bildschirm offen ist.
        </p>
        <button className="btn" onClick={() => void guardDebug().then(setData)}>
          Jetzt aktualisieren
        </button>
      </details>
    </section>
  );
}
