import { useEffect, useState } from "react";
import { gmailDiagnose, guardDebug, type GmailDiagnosis, type GuardDebug } from "../lib/guard";
import { todayOf, useApp } from "../lib/store";

const OVERLAYS: Record<string, string> = {
  block: "Sperrbild ist zu sehen",
  gate: "Tor ist zu sehen",
  math: "Rechenaufgaben sind zu sehen",
  breath: "Atem-Pause ist zu sehen",
  alternative: "Auswahl ist zu sehen",
  hint: "Kurzer Hinweis",
  "": "Nichts überdeckt",
};

const PAUSES: Record<string, string> = {
  off: "aus",
  breath: "Tor an",
};

/**
 * Small read-out of the guard's last tick: the whole account in one place, so
 * it is obvious why something is locked. No arithmetic of its own — and the
 * one line that shows whether the app's earned minutes really arrived.
 */
export function GuardDebugCard() {
  const state = useApp();
  const [data, setData] = useState<GuardDebug | null>(null);
  const [diag, setDiag] = useState<GmailDiagnosis | null>(null);
  const [diagBusy, setDiagBusy] = useState(false);
  const appEarned = todayOf(state).earned;

  const loadDiag = () => {
    setDiagBusy(true);
    void gmailDiagnose()
      .then((result) => setDiag(result))
      .finally(() => setDiagBusy(false));
  };

  useEffect(() => {
    loadDiag();
  }, []);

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
  const mismatch = appEarned !== data.bonus;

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
            <span>Übertrag</span>
            <b>+{data.carry} Min</b>
          </div>
          <div className="debug-row">
            <span>verdient heute (App)</span>
            <b>{appEarned} Min</b>
          </div>
          <div className="debug-row">
            <span>bonus (Guard)</span>
            <b className={mismatch ? "neg" : undefined}>{data.bonus} Min</b>
          </div>
          <div className="debug-row">
            <span>Geborgt</span>
            <b>+{data.borrowed} Min</b>
          </div>
          <div className="debug-row">
            <span>Schulden von gestern</span>
            <b>−{data.debtStart} Min</b>
          </div>
          <div className="debug-row">
            <span>Schulden offen</span>
            <b className={data.debtLeft > 0 ? "neg" : undefined}>{data.debtLeft} Min</b>
          </div>
          <div className="debug-row">
            <span>abbezahlt</span>
            <b>{data.debtPaid} Min</b>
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
            <span>Heute geöffnet</span>
            <b>{data.opens}×</b>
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
            <span>Tor</span>
            <b>{PAUSES[data.pause] ?? (data.pause || "—")}</b>
          </div>
          <div className="debug-row">
            <span>Pausen-Stufe</span>
            <b>{data.breathStage}</b>
          </div>
          <div className="debug-row">
            <span>Nächste Pause</span>
            <b>{data.breathNextSeconds} s</b>
          </div>
          <div className="debug-row">
            <span>Letzte Nutzung</span>
            <b>{data.breathLastEnd ? new Date(data.breathLastEnd).toLocaleTimeString() : "—"}</b>
          </div>
          <div className="debug-row">
            <span>Gesperrtes Fenster</span>
            <b>{data.window === "quiet" ? "Schlafenszeit" : data.window === "school" ? "Schulzeit" : "offen"}</b>
          </div>
          <div className="debug-row">
            <span>Vokabel-Antworten warten</span>
            <b>{data.learnQueued}</b>
          </div>
          <div className="debug-row">
            <span>Spracherkennung zuletzt</span>
            <b className={data.voiceError ? "neg" : undefined}>{data.voiceError || "—"}</b>
          </div>
          <div className="debug-row">
            <span>Ablauf</span>
            <b>{data.flow || "—"}</b>
          </div>
          <div className="debug-row">
            <span>Tastatur am Feld</span>
            <b>{data.imeAttached ? "ja" : "nein"}</b>
          </div>
          <div className="debug-row">
            <span>Tor erneut nach</span>
            <b>{data.sessionMinutes} Min</b>
          </div>
          <div className="debug-row">
            <span>Google</span>
            <b>{data.gmailConnected ? data.gmailEmail || "verbunden" : "nicht verbunden"}</b>
          </div>
          <div className="debug-row">
            <span>Mail-Option</span>
            <b>{data.mailCount} Mails · {data.mailFilter}</b>
          </div>
          <div className="debug-row">
            <span>Google-Anmeldung verfügbar</span>
            <b className={data.gmailConfigured ? undefined : "neg"}>{data.gmailConfigured ? "ja" : "nein"}</b>
          </div>
        </div>

        <div className="debug-diag">
          <div className="row-between">
            <span className="label">Google-Verbindung prüfen</span>
            <button className="btn ghost" disabled={diagBusy} onClick={loadDiag}>
              {diagBusy ? "prüft …" : "Jetzt prüfen"}
            </button>
          </div>
          <ul className="diag-list">
            {(!diag || diag.steps.length === 0) && <li className="tiny">Noch nicht geprüft.</li>}
            {diag?.steps.map((step) => (
              <li key={step.key} className={step.ok ? "diag-ok" : "diag-bad"}>
                <b>{step.ok ? "✅" : "❌"} {step.label}</b>
                <span className="tiny"> {step.detail}</span>
              </li>
            ))}
          </ul>
        </div>

        {mismatch && (
          <div className="banner danger">
            <b>App und Guard sind nicht gleich</b>
            <span>
              Die App hat {appEarned} Min verdient, der Guard kennt {data.bonus} Min. Einmal trainieren oder den Dienst
              neu starten, dann gleicht es sich an.
            </span>
          </div>
        )}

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
