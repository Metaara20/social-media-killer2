import { useEffect, useState } from "react";
import { guardDebug, type GuardDebug } from "../lib/guard";

const OVERLAYS: Record<string, string> = {
  block: "Sperrbild ist zu sehen",
  breath: "Atem-Pause ist zu sehen",
  "": "Nichts überdeckt",
};

/**
 * Plain read-out of the guard's last tick: which app it thinks is in front,
 * which group that app belongs to and what it has counted today.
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
    <section className="card">
      <div className="row-between">
        <span className="label">Wächter-Debug</span>
        <span className="label dim">{data.running ? "läuft" : "gestoppt"}</span>
      </div>

      <div className="debug-row">
        <span>Im Vordergrund</span>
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
        <span>Gezählt</span>
        <b>{data.groupId ? `${data.used} von ${data.allowed} Min` : "—"}</b>
      </div>
      <div className="debug-row">
        <span>Übrig</span>
        <b>{data.groupId ? `${Math.max(0, data.allowed - data.used)} Min` : "—"}</b>
      </div>
      <div className="debug-row">
        <span>Bildschirm</span>
        <b>{OVERLAYS[data.overlay] ?? data.overlay}</b>
      </div>

      {data.groups.map((group) => (
        <div className="debug-row" key={group.id}>
          <span>{group.name}</span>
          <b>
            {group.used} / {group.allowed} min
          </b>
        </div>
      ))}

      <p className="tiny">
        Letzte Prüfung {updated} · Trainingsbonus {data.bonus} Min · Pause alle{" "}
        {data.breakEvery || "—"} Min. Aktualisiert alle 2 Sekunden, solange dieser Bildschirm offen ist.
      </p>
      <button className="btn" onClick={() => void guardDebug().then(setData)}>
        Jetzt aktualisieren
      </button>
    </section>
  );
}
