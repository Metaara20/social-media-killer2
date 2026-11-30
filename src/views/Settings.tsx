import { useEffect, useState } from "react";
import { eraseEverything, resetToday, updateSettings, useApp } from "../lib/store";
import { ACTIVITIES, type ActivityId, type PushupDepth } from "../lib/types";
import { PUSHUP_DEPTHS } from "../lib/counting";
import {
  clearLockImage,
  guardStatus,
  hasCustomLockImage,
  isNativeApp,
  openOverlaySettings,
  openUsageSettings,
  pickLockImage,
  startGuard,
  stopGuard,
  type GuardStatus,
} from "../lib/guard";
import { GuardApps } from "../components/GuardApps";
import { GuardDebugCard } from "../components/GuardDebug";
import { Range } from "../components/Range";

export function SettingsView({ onInstall }: { onInstall?: () => void }) {
  const state = useApp();
  const [confirmErase, setConfirmErase] = useState(false);
  const [guard, setGuard] = useState<GuardStatus | null>(null);
  const [customImage, setCustomImage] = useState(false);
  const { settings } = state;

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void guardStatus().then((next) => {
        if (alive) setGuard(next);
      });
      void hasCustomLockImage().then((custom) => {
        if (alive) setCustomImage(custom);
      });
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return (
    <div className="view">
      <header className="page-head">
        <h1 className="page-title">Du</h1>
        <p className="page-sub">Einmal den Deal festlegen, dann leben.</p>
      </header>

      <section className="card">
        <span className="label">Tagesbudget</span>
        <Range
          label="Freie Bildschirmzeit pro Tag"
          value={settings.budget}
          min={10}
          max={240}
          step={5}
          suffix="Min"
          onChange={(budget) => updateSettings({ budget })}
        />
        <p className="tiny">Gilt auch für heute.</p>
      </section>

      <section className="card">
        <span className="label">Wechselkurs</span>
        {ACTIVITIES.map((activity) => (
          <Range
            key={activity.id}
            label={`Minuten pro Wiederholung ${activity.label}`}
            value={settings.perRep[activity.id]}
            min={1}
            max={15}
            step={1}
            suffix="Min"
            onChange={(value) =>
              updateSettings({ perRep: { [activity.id]: value } as Partial<Record<ActivityId, number>> })
            }
          />
        ))}
        <p className="tiny">Höhere Kurse heißen weniger Scrollen für die gleiche Arbeit.</p>
      </section>

      <section className="card">
        <span className="label">Liegestütz-Tiefe</span>
        <div className="chips">
          {(Object.keys(PUSHUP_DEPTHS) as PushupDepth[]).map((id) => (
            <button
              key={id}
              className={`chip ${settings.pushupDepth === id ? "active" : ""}`}
              onClick={() => updateSettings({ pushupDepth: id })}
            >
              {PUSHUP_DEPTHS[id].label}
            </button>
          ))}
        </div>
        <p className="tiny">
          {PUSHUP_DEPTHS[settings.pushupDepth].hint} Gilt für die Kamera; im Training lässt sich die Tiefe auch
          umschalten.
        </p>
      </section>

      <section className="card">
        <span className="label">Borgen</span>
        <Range
          label="Maximale Schulden"
          value={settings.maxDebt}
          min={0}
          max={240}
          step={15}
          suffix="Min"
          onChange={(maxDebt) => updateSettings({ maxDebt })}
        />
        <p className="tiny">Bei 0 funktioniert „15 Min borgen“ nie. Geborgte Minuten fehlen am nächsten Tag.</p>
      </section>

      {isNativeApp() && (
        <section className="card">
          <div className="row-between">
            <span className="label">Sperrbild</span>
            <span className="label dim">{customImage ? "eigenes Bild" : "Standard"}</span>
          </div>
          <p className="note">Bild hinter „Zeit ist um“. Wird auf 1600 px verkleinert und nur auf dem Gerät gespeichert.</p>
          <div className="row-gap">
            <button
              className="btn"
              onClick={() =>
                void pickLockImage().then((custom) => {
                  if (custom) setCustomImage(true);
                })
              }
            >
              Sperrbild wählen
            </button>
            <button
              className="btn ghost"
              disabled={!customImage}
              onClick={() =>
                void clearLockImage().then(() => setCustomImage(false))
              }
            >
              Standard
            </button>
          </div>
        </section>
      )}

      <section className="card">
        <span className="label">Pausen</span>
        <Range
          label="Atem-Pause während einer Session"
          value={settings.breakEvery}
          min={0}
          max={60}
          step={5}
          suffix={settings.breakEvery === 0 ? "aus" : "Min"}
          onChange={(breakEvery) => updateSettings({ breakEvery })}
        />
        <p className="tiny">Ab und zu legt sich eine kurze Atem-Pause über den Bildschirm. 0 schaltet sie aus.</p>
      </section>

      <GuardApps />

      <section className="card">
        <span className="label">Android-Wächter</span>
        {!isNativeApp() ? (
          <p className="note">
            TikTok, Instagram und YouTube blockieren geht nur in der installierten Android-App. Keine Website kann
            eine andere App überdecken — installiere die APK aus dem <b>Build Android APK</b>-Lauf auf GitHub und
            richte sie hier ein.
          </p>
        ) : (
          <>
            <div className="rep-row">
              <span>Nutzungszugriff</span>
              <b>{guard?.usageAccess ? "erlaubt" : "fehlt"}</b>
            </div>
            <div className="rep-row">
              <span>Über anderen Apps zeichnen</span>
              <b>{guard?.overlay ? "erlaubt" : "fehlt"}</b>
            </div>
            <div className="rep-row">
              <span>Wächter läuft</span>
              <b>{guard?.running ? "ja" : "nein"}</b>
            </div>
            <div className="row-gap">
              <button className="btn" onClick={() => void openUsageSettings()}>
                Nutzungszugriff
              </button>
              <button className="btn" onClick={() => void openOverlaySettings()}>
                Über Apps zeichnen
              </button>
            </div>
            {guard?.running ? (
              <button className="btn ghost" onClick={() => void stopGuard().then(() => setGuard(null))}>
                Wächter stoppen
              </button>
            ) : (
              <button className="btn primary" onClick={() => void startGuard()}>
                Wächter starten
              </button>
            )}
            <p className="tiny">
              Der Wächter zählt nur die Apps in deinen Gruppen, sperrt sie, wenn das Limit weg ist, und legt alle{" "}
              {settings.breakEvery || "—"} Minuten eine Atem-Pause ein. Beide Berechtigungen sind nötig.
            </p>
          </>
        )}
      </section>

      {isNativeApp() && <GuardDebugCard />}

      <section className="card">
        <span className="label">Installation</span>
        {onInstall ? (
          <>
            <p className="note">Auf den Startbildschirm legen, dann startet die App im Vollbild mit Kamera.</p>
            <button className="btn primary" onClick={onInstall}>
              Zum Startbildschirm hinzufügen
            </button>
          </>
        ) : (
          <p className="note">
            iPhone: in Safari öffnen, Teilen, dann <b>Zum Home-Bildschirm</b>. Android: Browsermenü, dann{" "}
            <b>App installieren</b>.
          </p>
        )}
      </section>

      <section className="card">
        <span className="label">Daten</span>
        <p className="note">Alles liegt nur auf diesem Gerät. Nichts wird hochgeladen.</p>
        <div className="row-gap">
          <button className="btn" onClick={resetToday}>
            Heute zurücksetzen
          </button>
          {confirmErase ? (
            <button
              className="btn danger"
              onClick={() => {
                eraseEverything();
                setConfirmErase(false);
              }}
            >
              Wirklich löschen?
            </button>
          ) : (
            <button className="btn ghost" onClick={() => setConfirmErase(true)}>
              Alles löschen
            </button>
          )}
        </div>
      </section>
    </div>
  );
}
