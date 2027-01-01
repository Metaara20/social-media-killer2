import { useEffect, useState } from "react";
import { Range } from "../../components/Range";
import { DangerAction } from "../../components/Safety";
import {
  clearLockImage,
  clearReasonImage,
  guardStatus,
  hasCustomLockImage,
  hasReasonImage,
  isNativeApp,
  openOverlaySettings,
  openUsageSettings,
  pickLockImage,
  pickReasonImage,
  resetGuardAccount,
  startGuard,
  stopGuard,
  type GuardStatus,
} from "../../lib/guard";
import { INTENT_CHOICES } from "../../lib/pauses";
import { markAccountReset, resetAccount, useApp } from "../../lib/store";
import { tapFeedback } from "../../lib/haptics";
import { Block, PinSection, Row, Toggle, useSettingsCtx } from "./parts";

/** PIN, pauses, waits, the guard and the lock image. */
export function SicherheitSection() {
  const state = useApp();
  const { settings } = state;
  const native = isNativeApp();
  const { change, protect } = useSettingsCtx();
  const [guard, setGuard] = useState<GuardStatus | null>(null);
  const [customImage, setCustomImage] = useState(false);
  const [reasonImage, setReasonImage] = useState(false);

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void guardStatus().then((next) => {
        if (alive) setGuard(next);
      });
      void hasCustomLockImage().then((custom) => {
        if (alive) setCustomImage(custom);
      });
      void hasReasonImage().then((custom) => {
        if (alive) setReasonImage(custom);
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
    <>
      <Block ids={["pin"]}>
        <Row id="pin">
          <PinSection saved={settings.pin} protect={protect} onChange={(pin) => change({ pin })} />
        </Row>
      </Block>

      <Block ids={["intentLimit"]}>
        <Row id="intentLimit">
          <Toggle label="" checked={settings.intentLimit} onChange={(intentLimit) => change({ intentLimit })} />
          <p className="tiny">
            Die Frage kommt bei jedem Öffnen einer überwachten App – unabhängig davon, welcher Pausenweg gewählt ist.
            Die Antwort setzt ein kleines Limit für diesen Besuch, auch wenn dein Tageslimit noch Zeit hätte. Danach
            kommt das Sperrbild.
          </p>
          <div className="chips">
            {INTENT_CHOICES.map((choice) => (
              <span className="chip static" key={choice.id}>
                {choice.label}
              </span>
            ))}
          </div>
          <p className="tiny">
            „Langeweile“ zeigt stattdessen die Alternativen – nicht „Weiter“. Ausschalten hier entfernt die Frage ganz.
          </p>
        </Row>
      </Block>

      <Block
        label="Pausen"
        ids={[
          "pauseOpenSeconds",
          "breakEvery",
          "pauseBaseSeconds",
          "pauseMaxSeconds",
          "pauseStepSeconds",
          "pauseResetMinutes",
        ]}
      >
        <Row id="pauseOpenSeconds">
          <Range
            label=""
            value={settings.pauseOpenSeconds}
            min={3}
            max={15}
            step={1}
            suffix="Sek"
            onChange={(pauseOpenSeconds) => change({ pauseOpenSeconds })}
          />
          <p className="tiny">
            Nur „Weiter“ nach dem Atmen verlängert die nächste Pause um {settings.pauseStepSeconds} s. „Doch nicht“
            nicht.
          </p>
        </Row>
        <Row id="breakEvery">
          <p className="note">
            Nach dieser Zeit ununterbrochener Nutzung kommt die Atempause: erst einatmen, dann ausatmen. Sie beginnt bei{" "}
            {settings.pauseBaseSeconds} s.
          </p>
          <div className="chips">
            {[0, 5, 10, 15, 20].map((minutes) => (
              <button
                key={minutes}
                className={`chip ${settings.breakEvery === minutes ? "active" : ""}`}
                onClick={() => change({ breakEvery: minutes })}
              >
                {minutes === 0 ? "Aus" : `${minutes} Min`}
              </button>
            ))}
          </div>
        </Row>
        <Row id="pauseBaseSeconds">
          <Range
            label=""
            value={settings.pauseBaseSeconds}
            min={5}
            max={60}
            step={5}
            suffix="Sek"
            onChange={(pauseBaseSeconds) => change({ pauseBaseSeconds })}
          />
          <p className="tiny">
            Vier Sekunden ein, sechs Sekunden aus. „Weiterschauen“ macht die nächste Pause um {settings.pauseStepSeconds}{" "}
            s länger, „Doch nicht“ nicht.
          </p>
        </Row>
        <Row id="pauseMaxSeconds">
          <Range
            label=""
            value={settings.pauseMaxSeconds}
            min={15}
            max={90}
            step={5}
            suffix="Sek"
            onChange={(pauseMaxSeconds) => change({ pauseMaxSeconds })}
          />
        </Row>
        <Row id="pauseStepSeconds">
          <Range
            label=""
            value={settings.pauseStepSeconds}
            min={0}
            max={15}
            step={2}
            suffix={settings.pauseStepSeconds === 0 ? "fest" : "Sek"}
            onChange={(pauseStepSeconds) => change({ pauseStepSeconds })}
          />
          <p className="tiny">
            Die Stufe gilt für beide Pausen zusammen. Nach einer Pause ohne überwachte App bleibt sie erhalten, auch
            wenn du nach fünf Minuten zurückkommst. Erst nach dieser Zeit beginnt sie wieder bei der Basis:
          </p>
        </Row>
        <Row id="pauseResetMinutes">
          <div className="chips">
            {[30, 60, 90, 120].map((minutes) => (
              <button
                key={minutes}
                className={`chip ${settings.pauseResetMinutes === minutes ? "active" : ""}`}
                onClick={() => change({ pauseResetMinutes: minutes })}
              >
                {minutes} Min
              </button>
            ))}
          </div>
          <p className="tiny">
            Um Mitternacht beginnt die Stufe immer wieder bei der Basis. Bei 5 und 1 Minute Restzeit kommt zusätzlich
            ein dezenter Hinweis.
          </p>
        </Row>
      </Block>

      <Block ids={["afterBreath", "borrowWaitSeconds"]}>
        <Row id="afterBreath">
          <div className="chips">
            {(
              [
                { id: "auto", label: "Automatisch" },
                { id: "direct", label: "Direkt entscheiden" },
                { id: "task", label: "Erst eine Aufgabe" },
              ] as const
            ).map((choice) => (
              <button
                key={choice.id}
                className={`chip ${settings.afterBreath === choice.id ? "active" : ""}`}
                onClick={() => change({ afterBreath: choice.id })}
              >
                {choice.label}
              </button>
            ))}
          </div>
          <p className="tiny">
            „Automatisch“ zeigt die Auswahl nach dem Atmen, wenn weniger als 10 Minuten übrig sind. Sonst kommt
            „Weiterschauen“ direkt.
          </p>
        </Row>
        <Row id="borrowWaitSeconds">
          <Range
            label=""
            value={settings.borrowWaitSeconds}
            min={0}
            max={60}
            step={5}
            suffix={settings.borrowWaitSeconds === 0 ? "aus" : "Sek"}
            onChange={(borrowWaitSeconds) => change({ borrowWaitSeconds })}
          />
          <p className="tiny">
            Gilt für das Borgen auf dem Sperrbild. Bei 0 ist es sofort möglich, solange das Schuldenlimit es erlaubt.
          </p>
        </Row>
      </Block>

      <Block label="Dein Satz" ids={["reason"]}>
        <Row id="reason">
          <p className="tiny">
            Er steht auf dem Sperrbild, in der Pause beim Öffnen und in der Nachtsperre – groß und ruhig.
          </p>
          <textarea
            className="reason-input"
            maxLength={120}
            rows={3}
            value={settings.reason}
            placeholder="Ich will mehr Zeit für …"
            aria-label="Dein Warum-Satz"
            onChange={(event) => change({ reason: event.target.value })}
          />
          {native && (
            <div className="row-gap">
              <button
                className="btn"
                onClick={() =>
                  void pickReasonImage().then((custom) => {
                    if (custom) setReasonImage(true);
                  })
                }
              >
                Warum-Bild wählen
              </button>
              <button
                className="btn ghost"
                disabled={!reasonImage}
                onClick={() => void clearReasonImage().then(() => setReasonImage(false))}
              >
                Ohne Bild
              </button>
            </div>
          )}
          <p className="tiny">Das Bild wird verkleinert und bleibt auf diesem Gerät. Ohne eigenes Bild gilt dein Sperrbild.</p>
        </Row>
      </Block>

      <Block label="Alternativen" ids={["vocab", "altBonus"]}>
        <Row id="vocab">
          <p className="tiny">
            Fünf Wörter, die auf dem Sperrbild und bei „Langeweile“ zum Lernen angeboten werden – eine pro Zeile.
          </p>
          <textarea
            className="reason-input vocab-input"
            rows={5}
            value={settings.vocab.join("\n")}
            placeholder="danke\nbitte\nheute"
            aria-label="Vokabeln"
            onChange={(event) =>
              change({
                vocab: event.target.value
                  .split("\n")
                  .map((word) => word.trim())
                  .filter(Boolean)
                  .slice(0, 5),
              })
            }
          />
        </Row>
        <Row id="altBonus">
          <Range
            label=""
            value={settings.altBonus}
            min={0}
            max={5}
            step={1}
            suffix="Min"
            onChange={(altBonus) => change({ altBonus })}
          />
          <p className="tiny">
            Atmen gibt immer 0 Min. Die Gutschrift ist frei und wird nie zu Schulden; Training zahlt wie immer.
          </p>
        </Row>
      </Block>

      <Block className="danger-card" ids={["accountReset"]}>
        <Row id="accountReset">
          <p className="tiny">
            Löscht alte geborgte Minuten und Schulden, ohne Training und Statistik anzutasten. Nützlich nach dem Update
            von der alten Doppel-Rechnung.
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
        </Row>
      </Block>

      <Block label="Android-Wächter" ids={["guard"]}>
        <Row id="guard">
          {!native ? (
            <p className="note">
              TikTok, Instagram und YouTube blockieren geht nur in der installierten Android-App. Lade die APK über den
              Knopf unter „Über“ und richte sie hier ein.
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
        </Row>
      </Block>

      {native && (
        <Block ids={["lockImage"]}>
          <Row id="lockImage">
            <div className="row-between">
              <span className="label dim">{customImage ? "Eigenes Bild" : "Standardbild"}</span>
            </div>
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
            <p className="tiny">Wird auf 1600 px verkleinert und nur auf dem Gerät gespeichert.</p>
          </Row>
        </Block>
      )}
    </>
  );
}
