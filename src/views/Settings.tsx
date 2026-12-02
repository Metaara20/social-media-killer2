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
import { DraftRange, Range } from "../components/Range";
import { DangerAction, PendingBanner, PinGate } from "../components/Safety";
import { hashPin, isValidPin, LIMIT_WAIT_SECONDS, sanitizePin } from "../lib/safety";
import { useDelayedAction } from "../lib/useDelayed";
import { accountSummary, groupsSummary, limitsSummary, pauseSummary, trainingSummary } from "../lib/settingsMenu";
import { tapFeedback } from "../lib/haptics";

const APK_FALLBACK = "https://metaara20.github.io/social-media-killer2/social-media-killer.apk";

const PAUSE_TYPES: { id: OpenPauseType; label: string; hint: string }[] = [
  { id: "breath", label: "Atmen", hint: "Ein Kreis atmet mit dir. Danach entscheidest du." },
  { id: "mirror", label: "Spiegel", hint: "Die Frontkamera zeigt kurz dein Gesicht." },
  { id: "intent", label: "Absicht", hint: "Eine kurze Frage, wofür du die App öffnest." },
  { id: "task", label: "Aufgabe", hint: "Eine kleine Rechenaufgabe vor dem Scrollen." },
  { id: "off", label: "Aus", hint: "Keine Pause beim Öffnen — nur die Atem-Pause beim Scrollen bleibt." },
];

type SectionId = "apps" | "pauses" | "training" | "limits" | "account";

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

/** The optional PIN: set it, change it (with the old one), or turn it off. */
function PinSection({
  saved,
  protect,
  onChange,
}: {
  saved: string;
  protect: (run: () => void, title?: string) => void;
  onChange: (pin: string) => void;
}) {
  const [changing, setChanging] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  const save = () => {
    if (!isValidPin(value)) {
      setError("Bitte 4 bis 6 Ziffern.");
      return;
    }
    onChange(hashPin(value));
    setValue("");
    setChanging(false);
    setError("");
  };

  return (
    <section className="card">
      <div className="row-between">
        <span className="label">PIN</span>
        <span className="label dim">{saved ? "aktiv" : "aus"}</span>
      </div>
      <p className="note">
        Der PIN schützt das Erhöhen von Limits, das Entfernen von Apps und das Ausschalten der Sperre. Er liegt nur auf
        diesem Gerät.
      </p>

      {changing ? (
        <div className="pin-set">
          <input
            className="pin-input"
            type="password"
            inputMode="numeric"
            autoFocus
            maxLength={6}
            value={value}
            placeholder="4–6 Ziffern"
            aria-label="Neue PIN"
            onChange={(event) => {
              setValue(sanitizePin(event.target.value));
              setError("");
            }}
          />
          {error && <p className="gate-error">{error}</p>}
          <div className="row-gap">
            <button className="btn primary" disabled={!isValidPin(value)} onClick={save}>
              PIN speichern
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                setChanging(false);
                setValue("");
                setError("");
              }}
            >
              Abbrechen
            </button>
          </div>
        </div>
      ) : saved ? (
        <div className="row-gap">
          <button className="btn" onClick={() => protect(() => setChanging(true), "Aktuelle PIN")}>
            PIN ändern
          </button>
          <button className="btn ghost" onClick={() => protect(() => onChange(""), "Aktuelle PIN")}>
            PIN entfernen
          </button>
        </div>
      ) : (
        <button className="btn" onClick={() => setChanging(true)}>
          PIN festlegen
        </button>
      )}
    </section>
  );
}

export function SettingsView({ onInstall }: { onInstall?: () => void }) {
  const state = useApp();
  const [section, setSection] = useState<SectionId | null>(null);
  const [gate, setGate] = useState<{ title: string; run: () => void } | null>(null);
  const [guard, setGuard] = useState<GuardStatus | null>(null);
  const [customImage, setCustomImage] = useState(false);
  const { settings } = state;
  const native = isNativeApp();
  const apkUrl = native ? APK_FALLBACK : new URL("social-media-killer.apk", document.baseURI).href;
  const pause = PAUSE_TYPES.find((item) => item.id === settings.openPause) ?? PAUSE_TYPES[0];
  const debtLimit = useDelayedAction(LIMIT_WAIT_SECONDS);
  const trainingLimit = useDelayedAction(LIMIT_WAIT_SECONDS);

  const protect = (run: () => void, title = "PIN eingeben") => {
    if (!settings.pin) {
      run();
      return;
    }
    setGate({ title, run });
  };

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

  const setMaxDebt = (maxDebt: number) => {
    if (maxDebt <= settings.maxDebt) {
      updateSettings({ maxDebt });
      return;
    }
    protect(() => debtLimit.schedule(`Schuldenlimit ${maxDebt} Min`, () => updateSettings({ maxDebt })));
  };

  const setRate = (activityId: ActivityId, rate: number) => {
    if (rate <= settings.perRep[activityId]) {
      updateSettings({ perRep: { [activityId]: rate } });
      return;
    }
    protect(() =>
      trainingLimit.schedule(`${rate} Min pro Wiederholung`, () =>
        updateSettings({ perRep: { [activityId]: rate } }),
      ),
    );
  };

  const open = (id: SectionId) => {
    tapFeedback();
    setSection(id);
  };

  const sections: { id: SectionId; label: string; emoji: string; summary: string }[] = [
    { id: "apps", label: "Apps & Limits", emoji: "📱", summary: groupsSummary(settings.groups) },
    { id: "pauses", label: "Pausen", emoji: "🌙", summary: pauseSummary(settings) },
    { id: "training", label: "Training", emoji: "💪", summary: trainingSummary(settings) },
    { id: "limits", label: "Borgen & Ruhezeiten", emoji: "⏳", summary: limitsSummary(settings) },
    { id: "account", label: "Konto & Geräte", emoji: "🔐", summary: accountSummary(settings, guard, native) },
  ];
  const current = sections.find((item) => item.id === section);

  return (
    <div className="view settings-view">
      {!section ? (
        <>
          <header className="page-head">
            <h1 className="page-title">Einstellungen</h1>
            <p className="page-sub">Einmal den Deal festlegen, dann leben.</p>
          </header>

          <nav className="settings-menu" aria-label="Einstellungen">
            {sections.map((item) => (
              <button key={item.id} className="menu-row" onClick={() => open(item.id)}>
                <span className="menu-ico" aria-hidden="true">
                  {item.emoji}
                </span>
                <span className="menu-text">
                  <b>{item.label}</b>
                  <small>{item.summary}</small>
                </span>
                <span className="menu-go" aria-hidden="true">
                  ›
                </span>
              </button>
            ))}
          </nav>
          <p className="tiny settings-foot">Alles bleibt auf diesem Gerät. Nichts wird hochgeladen.</p>
        </>
      ) : (
        <>
          <button className="back-btn" onClick={() => setSection(null)}>
            ← Alle Einstellungen
          </button>
          <header className="page-head">
            <h1 className="page-title">{current?.label}</h1>
            <p className="page-sub">{current?.summary}</p>
          </header>

          {section === "apps" && (
            <>
              <GuardApps onProtected={(run) => protect(run)} />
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
            </>
          )}

          {section === "pauses" && (
            <>
              <section className="card">
                <span className="label">Pause beim Öffnen</span>
                <p className="note">
                  Sobald eine überwachte App in den Vordergrund kommt, liegt kurz etwas davor — bevor du scrollen
                  kannst.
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

              <section className="card">
                <span className="label">Atem-Pause beim Scrollen</span>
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
                  Ab und zu legt sich eine kurze Atem-Pause über den Bildschirm. Bei 5 und 1 Minute Restzeit kommt
                  zusätzlich ein dezenter Hinweis. 0 schaltet die Pausen aus.
                </p>
              </section>
            </>
          )}

          {section === "training" && (
            <>
              <section className="card">
                <span className="label">Minuten pro Wiederholung</span>
                {ACTIVITIES.map((activity) => (
                  <DraftRange
                    key={activity.id}
                    label={`${activity.emoji} ${activity.label}`}
                    value={settings.perRep[activity.id]}
                    min={1}
                    max={15}
                    step={1}
                    suffix="Min"
                    onCommit={(rate) => setRate(activity.id, rate)}
                  />
                ))}
                <PendingBanner
                  label={trainingLimit.pending?.label ?? ""}
                  left={trainingLimit.left}
                  onCancel={trainingLimit.cancel}
                />
                <p className="tiny">
                  Höhere Kurse heißen weniger Scrollen für die gleiche Arbeit. Ein höherer Kurs wird erst nach 30
                  Sekunden wirksam.
                </p>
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

              <details className="card advanced">
                <summary>Erweitert</summary>
                {native ? (
                  <>
                    <Toggle
                      label="Manuelles Zählen erlauben"
                      checked={settings.manualCount}
                      onChange={(manualCount) => updateSettings({ manualCount })}
                    />
                    <p className="tiny">
                      Standardmäßig aus. Dann zählt nur die Kamera. Wer den „+1“-Knopf wieder braucht, schaltet ihn hier
                      frei.
                    </p>
                  </>
                ) : (
                  <p className="tiny">Im Browser gibt es keine Kamera-Sperre; der Zähler bleibt sichtbar.</p>
                )}
              </details>
            </>
          )}

          {section === "limits" && (
            <>
              <section className="card">
                <span className="label">Borgen</span>
                <DraftRange
                  label="Maximale Schulden"
                  value={settings.maxDebt}
                  min={0}
                  max={240}
                  step={15}
                  suffix="Min"
                  onCommit={setMaxDebt}
                />
                <PendingBanner
                  label={debtLimit.pending?.label ?? ""}
                  left={debtLimit.left}
                  onCancel={debtLimit.cancel}
                />
                <p className="tiny">
                  Bei 0 funktioniert „15 Min borgen“ nie. Geborgte Minuten fehlen am nächsten Tag — genau einmal. Ein
                  höheres Limit wird erst nach 30 Sekunden wirksam.
                </p>
              </section>

              <section className="card">
                <span className="label">Ruhezeiten</span>
                <Toggle
                  label="Nachts komplett gesperrt"
                  checked={settings.quietEnabled}
                  onChange={(quietEnabled) => updateSettings({ quietEnabled })}
                />
                <div className="hour-pair">
                  <HourSelect
                    label="von"
                    value={settings.quietStart}
                    onChange={(quietStart) => updateSettings({ quietStart })}
                  />
                  <HourSelect
                    label="bis"
                    value={settings.quietEnd}
                    onChange={(quietEnd) => updateSettings({ quietEnd })}
                  />
                </div>
                <Toggle
                  label="Schulzeit komplett gesperrt"
                  checked={settings.schoolEnabled}
                  onChange={(schoolEnabled) => updateSettings({ schoolEnabled })}
                />
                <div className="hour-pair">
                  <HourSelect
                    label="von"
                    value={settings.schoolStart}
                    onChange={(schoolStart) => updateSettings({ schoolStart })}
                  />
                  <HourSelect
                    label="bis"
                    value={settings.schoolEnd}
                    onChange={(schoolEnd) => updateSettings({ schoolEnd })}
                  />
                </div>
                <p className="tiny">In diesen Fenstern hilft auch Borgen nicht. Trainieren geht trotzdem.</p>
              </section>
            </>
          )}

          {section === "account" && (
            <>
              <PinSection saved={settings.pin} protect={protect} onChange={(pin) => updateSettings({ pin })} />

              <section className="card">
                <span className="label">Android-Wächter</span>
                {!native ? (
                  <p className="note">
                    TikTok, Instagram und YouTube blockieren geht nur in der installierten Android-App. Lade die APK
                    über den Knopf unten und richte sie hier ein.
                  </p>
                ) : !guard ? (
                  <p className="note">Prüfe Berechtigungen …</p>
                ) : (
                  <>
                    <div className="rep-row">
                      <span>Nutzungszugriff</span>
                      <b>{guard.usageAccess ? "erlaubt" : "fehlt"}</b>
                    </div>
                    <div className="rep-row">
                      <span>Über anderen Apps zeichnen</span>
                      <b>{guard.overlay ? "erlaubt" : "fehlt"}</b>
                    </div>
                    <div className="rep-row">
                      <span>Wächter läuft</span>
                      <b>{guard.running ? "ja" : "nein"}</b>
                    </div>
                    <div className="row-gap">
                      <button className="btn" onClick={() => void openUsageSettings()}>
                        Nutzungszugriff
                      </button>
                      <button className="btn" onClick={() => void openOverlaySettings()}>
                        Über Apps zeichnen
                      </button>
                    </div>
                    {guard.running ? (
                      <button
                        className="btn ghost"
                        onClick={() =>
                          protect(
                            () => void stopGuard().then(() => guardStatus().then(setGuard)),
                            "Sperre ausschalten",
                          )
                        }
                      >
                        Wächter stoppen
                      </button>
                    ) : (
                      <button
                        className="btn primary"
                        onClick={() => {
                          tapFeedback(12);
                          void startGuard();
                        }}
                      >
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

              {native && (
                <section className="card">
                  <div className="row-between">
                    <span className="label">Sperrbild</span>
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
                    <button
                      className="btn ghost"
                      disabled={!customImage}
                      onClick={() => void clearLockImage().then(() => setCustomImage(false))}
                    >
                      Standard
                    </button>
                  </div>
                </section>
              )}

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

              <section className="card danger-card">
                <span className="label">Konto zurücksetzen</span>
                <p className="note">
                  Löscht alte geborgte Minuten und Schulden, ohne Training und Statistik anzutasten. Nützlich nach dem
                  Update von der alten Doppel-Rechnung.
                </p>
                <DangerAction
                  label="Konto zurücksetzen"
                  question="Willst du wirklich deine Schulden löschen?"
                  confirm="Ja, Schulden löschen"
                  onConfirm={() => {
                    void resetGuardAccount();
                    resetAccount();
                    markAccountReset();
                  }}
                />
              </section>

              <section className="card danger-card">
                <span className="label">Daten</span>
                <p className="note">Alles liegt nur auf diesem Gerät. Nichts wird hochgeladen.</p>
                <div className="row-gap">
                  <DangerAction
                    label="Heute zurücksetzen"
                    question="Willst du wirklich den heutigen Tag löschen?"
                    confirm="Ja, heute löschen"
                    onConfirm={resetToday}
                  />
                  <DangerAction
                    label="Alles löschen"
                    question="Willst du wirklich alles löschen? Training und Statistik sind dann weg."
                    confirm="Ja, alles löschen"
                    onConfirm={eraseEverything}
                  />
                </div>
              </section>

              {native && <GuardDebugCard />}
            </>
          )}
        </>
      )}

      {gate && (
        <PinGate
          title={gate.title}
          saved={settings.pin}
          onOk={() => {
            const run = gate.run;
            setGate(null);
            run();
          }}
          onCancel={() => setGate(null)}
        />
      )}
    </div>
  );
}
