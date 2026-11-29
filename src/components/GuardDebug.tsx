import { useEffect, useState } from "react";
import { guardDebug, type GuardDebug } from "../lib/guard";

const OVERLAYS: Record<string, string> = {
  block: "Lock screen is showing",
  breath: "Breathing pause is showing",
  "": "Nothing covered",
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
        <span className="label">Guard debug</span>
        <span className="label dim">{data.running ? "running" : "stopped"}</span>
      </div>

      <div className="debug-row">
        <span>In front</span>
        <b>{data.foregroundLabel || "—"}</b>
      </div>
      <div className="debug-row">
        <span>Package</span>
        <b>{data.foreground || "—"}</b>
      </div>
      <div className="debug-row">
        <span>Group</span>
        <b>{data.groupName || "not watched"}</b>
      </div>
      <div className="debug-row">
        <span>Counted</span>
        <b>{data.groupId ? `${data.used} of ${data.allowed} min` : "—"}</b>
      </div>
      <div className="debug-row">
        <span>Left</span>
        <b>{data.groupId ? `${Math.max(0, data.allowed - data.used)} min` : "—"}</b>
      </div>
      <div className="debug-row">
        <span>Screen</span>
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
        Last check {updated} · training bonus {data.bonus} min · pause every{" "}
        {data.breakEvery || "—"} min. Updates every 2 seconds while this screen is open.
      </p>
      <button className="btn" onClick={() => void guardDebug().then(setData)}>
        Refresh now
      </button>
    </section>
  );
}
