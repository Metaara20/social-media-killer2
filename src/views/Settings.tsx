import { useEffect, useState } from "react";
import {
  eraseEverything,
  markAccountReset,
  resetAccount,
  resetToday,
  updateSettings,
  useApp,
} from "../lib/store";
import { ACTIVITIES, type ActivityId, type OpenPauseType, type PushupDepth } from "../lib/types";
import { PUSHUP_DEPTHS } from "../lib/counting";
import {
  clearLockImage,
  guardStatus,
  hasCustomLockImage,
  isNativeApp,
  openOverlaySettings,
  openUsageSettings,
  pickLockImage,
  resetGuardAccount,
  startGuard,
  stopGuard,
  type GuardStatus,
} from "../lib/guard";
import { GuardApps } from "../components/GuardApps";
import { GuardDebugCard } from "../components/GuardDebug";
import { Range } from "../components/Range";

const APK_FALLBACK = "https://metaara20.github.io/social-media-killer2/social-media-killer.apk";

const PAUSE_TYPES: { id: OpenPauseType; label: string; hint: string }[] = [
  { id: "breath", label: "Atmen", hint: "Ein Kreis atmet mit dir. Danach entscheidest du." },
  { id: "mirror", label: "Spiegel", hint: "Die Frontkamera zeigt kurz dein Gesicht." },
  { id: "intent", label: "Absicht", hint: "Eine kurze Frage, wofür du die App öffnest." },
  { id: "task", label: "Aufgabe", hint: "Eine kleine Rechenaufgabe vor dem Scrollen." },
  { id: "off", label: "Aus", hint: "Keine Pause beim Öffnen — nur die Atem-Pause beim Scrollen bleibt." },
];

function HourSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (hour: number) => void;
}) {
  return (
    <label className="hour-row">
      <span>{label}</span>
      <select className="hour-select" value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {Array.from({ length: 24 }, (_, hour) => (
          <option key={hour} value={hour}>
            {`${hour}`.padStart(2, "0")}:00
          </option>
        ))}
      </select>
    </label>
  );
}

/** A plain on/off row, used by the quiet-hours cards. */
function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

export function SettingsView({ onInstall }: { onInstall?: () => void }) {
  const state = useApp();
  const [confirmErase, setConfirmErase] = useState(false);
  const [confirmReset, setConfirmReset] = useState(false);
  const [guard, setGuard] = useState<GuardStatus | null>(null);
  const [customImage, setCustomImage] = useState(false);
  const { settings } = state;
  const native = isNativeApp();
  const apkUrl = native ? APK_FALLBACK : new URL("social-media-killer.apk", document.baseURI).href;
  const pause = PAUSE_TYPES.find((item) => item.id === settings.openPause) ?? PAUSE_TYPES[0];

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

      <GuardApps />

      <h2 className="section-title">Pause beim Öffnen</h2>
      <section className="card">
        <p className="note">
          Sobald eine überwachte App in den Vordergrund kommt, liegt kurz etwas davor — bevor du scrollen kannst.
        </p>
        <div className="chips">
          {PAUSE_TYPES.map((item) => (
            <button
              key={item.id}
              className={`chip ${settings.openPause === item.id ? "active" : ""}`}
              onClick={() => updateSettings({ openPause: item.id })}
            >
              {item.label}
            </button>
          ))}
        </div>
        <p className="tiny">{pause.hint}</p>
        <Range
          label="Dauer der Pause"
          value={settings.pauseSeconds}
          min={3}
          max={15}
          step={1}
          suffix="Sek"
          onChange={(pauseSeconds) => updateSettings({ pauseSeconds })}
        />
        <Range
          label="Nicht erneut zeigen, wenn du innerhalb von"
          value={settings.pauseSkipMinutes}
          min={0}
          max={15}
          step={1}
          suffix={settings.pauseSkipMinutes === 0 ? "aus" : "Min"}
          onChange={(pauseSkipMinutes) => updateSettings({ pauseSkipMinutes })}
        />
        <p className="tiny">Bei 0 erscheint die Pause bei jedem Öffnen.</p>
      </section>

      <h2 className="section-title">Atem-Pause beim Scrollen</h2>
      <section className="card">
        <Range
          label="Pause alle"
          value={settings.breakEvery}
          min={0}
          max={60}
          step={5}
          suffix={settings.breakEvery === 0 ? "aus" : "Min"}
          onChange={(breakEvery) => updateSettings({ breakEvery })}
        />
        <p className="tiny">
          Ab und zu legt sich eine kurze Atem-Pause über den Bildschirm. Bei 5 und 1 Minute Restzeit kommt zusätzlich
          ein dezenter Hinweis. 0 schaltet die Pausen aus.
        </p>
      </section>

      <h2 className="section-title">Training</h2>
      <section className="card">
        <span className="label">Minuten pro Wiederholung</span>
        {ACTIVITIES.map((activity) => (
          <Range
            key={activity.id}
            label={`${activity.emoji} ${activity.label}`}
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

      {native && (
        <>
          <h2 className="section-title">Sperrbild</h2>
          <section className="card">
            <div className="row-between">
              <span className="label">Bild hinter „Zeit ist um“</span>
              <span className="label dim">{customImage ? "eigenes Bild" : "Standard"}</span>
            </div>
            <p className="note">Wird auf 1600 px verkleinert und nur auf dem Gerät gespeichert.</p>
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
              <button className="btn ghost" disabled={!customImage} onClick={() => void clearLockImage().then(() => setCustomImage(false))}>
                Standard
              </button>
            </div>
          </section>
        </>
      )}

      <h2 className="section-title">Borgen</h2>
      <section className="card">
        <Range
          label="Maximale Schulden"
          value={settings.maxDebt}
          min={0}
          max={240}
          step={15}
          suffix="Min"
          onChange={(maxDebt) => updateSettings({ maxDebt })}
        />
        <p className="tiny">
          Bei 0 funktioniert „15 Min borgen“ nie. Geborgte Minuten fehlen am nächsten Tag — genau einmal.
        </p>
      </section>

      <h2 className="section-title">Ruhezeiten</h2>
      <section className="card">
        <Toggle
          label="Nachts komplett gesperrt"
          checked={settings.quietEnabled}
          onChange={(quietEnabled) => updateSettings({ quietEnabled })}
        />
        <div className="hour-pair">
          <HourSelect label="von" value={settings.quietStart} onChange={(quietStart) => updateSettings({ quietStart })} />
          <HourSelect label="bis" value={settings.quietEnd} onChange={(quietEnd) => updateSettings({ quietEnd })} />
        </div>
        <Toggle
          label="Schulzeit komplett gesperrt"
          checked={settings.schoolEnabled}
          onChange={(schoolEnabled) => updateSettings({ schoolEnabled })}
        />
        <div className="hour-pair">
          <HourSelect label="von" value={settings.schoolStart} onChange={(schoolStart) => updateSettings({ schoolStart })} />
          <HourSelect label="bis" value={settings.schoolEnd} onChange={(schoolEnd) => updateSettings({ schoolEnd })} />
        </div>
        <p className="tiny">In diesen Fenstern hilft auch Borgen nicht. Trainieren geht trotzdem.</p>
      </section>

      <h2 className="section-title">Konto &amp; Geräte</h2>
      {!native && (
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
          <p className="tiny">Gilt für die Website. In der Android-App zählen nur die Gruppenlimits.</p>
        </section>
      )}

      <section className="card">
        <span className="label">Android-Wächter</span>
        {!native ? (
          <p className="note">
            TikTok, Instagram und YouTube blockieren geht nur in der installierten Android-App. Lade die APK über den
            Knopf unten und richte sie hier ein.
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
              Der Wächter zählt nur die Apps in deinen Gruppen, sperrt sie, wenn das Konto leer ist, und legt die
              Pausen aus den Abschnitten oben ein. Beide Berechtigungen sind nötig.
            </p>
          </>
        )}
      </section>

      <section className="card">
        <span className="label">App installieren / aktualisieren</span>
        <p className="note">Die APK liegt direkt auf der Seite — kein Release, keine Quellcode-Datei.</p>
        <a className="btn primary download-apk" href={apkUrl} download="social-media-killer.apk">
          ⬇ APK herunterladen
        </a>
        {onInstall && (
          <button className="btn ghost" onClick={onInstall}>
            Zum Startbildschirm hinzufügen
          </button>
        )}
      </section>

      <section className="card">
        <span className="label">Konto zurücksetzen</span>
        <p className="note">
          Löscht alte geborgte Minuten und Schulden, ohne Training und Statistik anzutasten. Nützlich nach dem Update
          von der alten Doppel-Rechnung.
        </p>
        {confirmReset ? (
          <button
            className="btn danger"
            onClick={() => {
              void resetGuardAccount();
              resetAccount();
              markAccountReset();
              setConfirmReset(false);
            }}
          >
            Wirklich zurücksetzen?
          </button>
        ) : (
          <button className="btn" onClick={() => setConfirmReset(true)}>
            Konto zurücksetzen
          </button>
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

      {native && <GuardDebugCard />}
    </div>
  );
}
