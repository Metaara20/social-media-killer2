import { useEffect, useState } from "react";
import {
  guardStatus,
  isNativeApp,
  openBatterySettings,
  openNotificationSettings,
  openOverlaySettings,
  openUsageSettings,
  startGuard,
  type GuardStatus,
} from "../lib/guard";

const SEEN_KEY = "smk.readyCheck.v1";

function seen(): boolean {
  try {
    return localStorage.getItem(SEEN_KEY) === "done";
  } catch {
    return true;
  }
}

function markSeen(): void {
  try {
    localStorage.setItem(SEEN_KEY, "done");
  } catch {
    // private mode: the check simply comes again next start
  }
}

interface ReadyRow {
  id: string;
  label: string;
  hint: string;
  ok: boolean;
  action: () => void;
  actionLabel: string;
}

function rowsOf(status: GuardStatus): ReadyRow[] {
  return [
    {
      id: "usage",
      label: "Nutzungszugriff",
      hint: "Erkennt, welche App gerade offen ist.",
      ok: status.usageAccess,
      action: () => void openUsageSettings(),
      actionLabel: "Öffnen",
    },
    {
      id: "overlay",
      label: "Über andere Apps zeichnen",
      hint: "Zeigt Tor und Sperrbild.",
      ok: status.overlay,
      action: () => void openOverlaySettings(),
      actionLabel: "Öffnen",
    },
    {
      id: "notifications",
      label: "Benachrichtigungen",
      hint: "Hinweise und Erinnerungen.",
      ok: status.notifications,
      action: () => void openNotificationSettings(),
      actionLabel: "Öffnen",
    },
    {
      id: "battery",
      label: "Akku-Optimierung aus",
      hint: "Hält den Wächter am Laufen.",
      ok: status.batteryExempt,
      action: () => void openBatterySettings(),
      actionLabel: "Öffnen",
    },
    {
      id: "running",
      label: "Wächter läuft",
      hint: "Zählt die Minuten in den Apps.",
      ok: status.running,
      action: () => void startGuard(),
      actionLabel: "Starten",
    },
  ];
}

const WEB_ROWS: { id: string; label: string; hint: string }[] = [
  { id: "usage", label: "Nutzungszugriff", hint: "Erkennt, welche App gerade offen ist." },
  { id: "overlay", label: "Über andere Apps zeichnen", hint: "Zeigt Tor und Sperrbild." },
  { id: "notifications", label: "Benachrichtigungen", hint: "Hinweise und Erinnerungen." },
  { id: "battery", label: "Akku-Optimierung aus", hint: "Hält den Wächter am Laufen." },
  { id: "running", label: "Wächter läuft", hint: "Zählt die Minuten in den Apps." },
];

/**
 * "Alles aktiv?": the quick health check.
 * - variant "banner" (default, on Home): a slim banner only while something
 *   is missing. Tapping it opens the list.
 * - variant "page" (on Mehr): the same list inline, always visible.
 */
export function ReadyCheck({ variant = "banner" }: { variant?: "banner" | "page" }) {
  const native = isNativeApp();
  const [status, setStatus] = useState<GuardStatus | null>(null);
  const [open, setOpen] = useState(false);
  const [wasSeen, setWasSeen] = useState(seen);

  useEffect(() => {
    if (!native) return;
    let alive = true;
    const load = () => {
      void guardStatus().then((next) => {
        if (alive) setStatus(next);
      });
    };
    load();
    const id = setInterval(load, 3000);
    // Coming back from the Android settings: check again at once.
    const onVisible = () => {
      if (document.visibilityState === "visible") load();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      alive = false;
      clearInterval(id);
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, [native]);

  useEffect(() => {
    if (variant !== "banner" || !native || !status || wasSeen) return;
    setOpen(true);
    markSeen();
    setWasSeen(true);
  }, [variant, native, status, wasSeen]);

  if (variant === "page") {
    if (!native) {
      return (
        <section className="card ready-page" aria-label="Hilfe und Start-Check">
          <span className="label">Hilfe / Start-Check</span>
          <p className="note">
            Diese Website zeigt nur die Zeit. Auf dem Handy zählt und sperrt die Android-App. Dafür braucht sie:
          </p>
          <div className="ready-rows">
            {WEB_ROWS.map((row) => (
              <div className="ready-row" key={row.id}>
                <span className="ready-dot" aria-hidden="true" />
                <span className="ready-text">
                  <b>{row.label}</b>
                  <small>{row.hint}</small>
                </span>
              </div>
            ))}
          </div>
          <p className="tiny">Die App findest du in den Einstellungen unter „Über“.</p>
        </section>
      );
    }
    if (!status) {
      return (
        <section className="card ready-page" aria-label="Hilfe und Start-Check">
          <span className="label">Hilfe / Start-Check</span>
          <p className="note">Prüfe Berechtigungen …</p>
        </section>
      );
    }
    const rows = rowsOf(status);
    const missing = rows.filter((row) => !row.ok);
    return (
      <section className="card ready-page" aria-label="Hilfe und Start-Check">
        <div className="row-between">
          <span className="label">Hilfe / Start-Check</span>
          <span className={`pill ${missing.length > 0 ? "danger" : ""}`}>
            {missing.length === 0 ? "Alles aktiv" : `${missing.length} offen`}
          </span>
        </div>
        <p className="note">Diese Punkte braucht der Wächter, damit er die Zeit zählt und das Tor zeigt.</p>
        <div className="ready-rows">
          {rows.map((row) => (
            <div className={`ready-row ${row.ok ? "ok" : "missing"}`} key={row.id}>
              <span className="ready-dot" aria-hidden="true" />
              <span className="ready-text">
                <b>{row.label}</b>
                <small>{row.ok ? "Aktiv" : row.hint}</small>
              </span>
              {!row.ok && (
                <button className="btn ghost ready-btn" onClick={row.action}>
                  {row.actionLabel}
                </button>
              )}
            </div>
          ))}
        </div>
        <p className="tiny">
          Eine Bedienungshilfe braucht die App nicht: der Wächter liest den Nutzungszugriff und zeichnet das Tor über
          andere Apps.
        </p>
      </section>
    );
  }

  if (!native || !status) return null;
  const rows = rowsOf(status);
  const missing = rows.filter((row) => !row.ok);

  return (
    <>
      {!open && missing.length > 0 && (
        <button type="button" className="banner ready-banner" onClick={() => setOpen(true)}>
          <b>
            Noch {missing.length} {missing.length === 1 ? "Punkt" : "Punkte"} offen
          </b>
          <span>Der Wächter ist noch nicht vollständig aktiv. Antippen für die Liste.</span>
        </button>
      )}
      {open && (
        <div className="gate-backdrop" role="presentation" onClick={() => setOpen(false)}>
          <div
            className="gate ready-gate"
            role="dialog"
            aria-modal="true"
            aria-label="Alles aktiv?"
            onClick={(event) => event.stopPropagation()}
          >
            <h2>Alles aktiv?</h2>
            <p className="note">Diese Punkte braucht der Wächter, damit er die Zeit zählt und das Tor zeigt.</p>
            <div className="ready-rows">
              {rows.map((row) => (
                <div className={`ready-row ${row.ok ? "ok" : "missing"}`} key={row.id}>
                  <span className="ready-dot" aria-hidden="true" />
                  <span className="ready-text">
                    <b>{row.label}</b>
                    <small>{row.ok ? "Aktiv" : row.hint}</small>
                  </span>
                  {!row.ok && (
                    <button className="btn ghost ready-btn" onClick={row.action}>
                      {row.actionLabel}
                    </button>
                  )}
                </div>
              ))}
            </div>
            <p className="tiny">
              Eine Bedienungshilfe braucht die App nicht: der Wächter liest den Nutzungszugriff und zeichnet das Tor
              über andere Apps.
            </p>
            <button className="btn primary" onClick={() => setOpen(false)}>
              Fertig
            </button>
          </div>
        </div>
      )}
    </>
  );
}
