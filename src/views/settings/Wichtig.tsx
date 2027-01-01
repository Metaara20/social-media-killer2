import { DraftRange, Range } from "../../components/Range";
import { PendingBanner } from "../../components/Safety";
import { toggleWay } from "../../lib/gateWays";
import { MATH_DIFFICULTY_LABEL, MATH_KINDS, MATH_SECONDS, type MathDifficulty } from "../../lib/math";
import { useApp } from "../../lib/store";
import { Block, HourSelect, MinuteSelect, Row, Toggle, useSettingsCtx } from "./parts";

/** The most important limits: borrowing, the gate, its ways, night lock, maths. */
export function WichtigSection() {
  const { settings } = useApp();
  const { change, setMaxDebt, debtLimit } = useSettingsCtx();

  return (
    <>
      <Block label="Borgen" ids={["maxDebt"]}>
        <Row id="maxDebt">
          <DraftRange
            label=""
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
            Bei 0 funktioniert „15 Min borgen“ nie. Geborgte Minuten fehlen am nächsten Tag — genau einmal. Ein höheres
            Limit wird erst nach 30 Sekunden wirksam.
          </p>
        </Row>
      </Block>

      <Block label="Ein Ablauf: das Tor" ids={["openPause", "sessionMinutes", "pauseSkipMinutes", "whyEnabled"]}>
        <p className="note">
          Jede überwachte App zeigt zuerst dasselbe Tor: tief atmen, 5 Rechenaufgaben, 3 Vokabeln oder „Doch nicht“.
          Danach kommt die Frage „Warum?“ und dann „Weiter zur App“.
        </p>
        <Row id="openPause">
          <Toggle
            label=""
            checked={settings.openPause !== "off"}
            onChange={(on) => change({ openPause: on ? "breath" : "off" })}
          />
        </Row>
        <Row id="sessionMinutes">
          <Range
            label=""
            value={settings.sessionMinutes}
            min={1}
            max={60}
            step={1}
            suffix="Min"
            onChange={(sessionMinutes) => change({ sessionMinutes })}
          />
          <p className="tiny">
            So lange darf eine Sitzung laufen, bevor das Tor wiederkommt. Ein laufender Schritt wird nie unterbrochen.
          </p>
        </Row>
        <Row id="pauseSkipMinutes">
          <Range
            label=""
            value={settings.pauseSkipMinutes}
            min={0}
            max={15}
            step={1}
            suffix={settings.pauseSkipMinutes === 0 ? "aus" : "Min"}
            onChange={(pauseSkipMinutes) => change({ pauseSkipMinutes })}
          />
          <p className="tiny">Bei 0 erscheint das Tor bei jedem Öffnen.</p>
        </Row>
        <Row id="whyEnabled">
          <Toggle label="" checked={settings.whyEnabled} onChange={(whyEnabled) => change({ whyEnabled })} />
          <p className="tiny">
            Die Antwort landet im Protokoll in der Statistik. Ausschalten entfernt nur die Frage, nicht den Weg.
          </p>
        </Row>
      </Block>

      <Block label="Wege am Tor" ids={["gateWayBreath", "gateWayMath", "gateWayVocab", "gateWayMail"]}>
        <p className="note">
          Welche Wege am Tor erscheinen. Mindestens einer bleibt an. „Vietnamesisch“ ist grau, wenn heute keine Wörter
          fällig sind.
        </p>
        <Row id="gateWayBreath">
          <Toggle
            label=""
            checked={settings.gateWays.breath}
            onChange={(on) => change({ gateWays: toggleWay(settings.gateWays, "breath", on) })}
          />
        </Row>
        <Row id="gateWayMath">
          <Toggle
            label=""
            checked={settings.gateWays.math}
            onChange={(on) => change({ gateWays: toggleWay(settings.gateWays, "math", on) })}
          />
        </Row>
        <Row id="gateWayVocab">
          <Toggle
            label=""
            checked={settings.gateWays.vocab}
            onChange={(on) => change({ gateWays: toggleWay(settings.gateWays, "vocab", on) })}
          />
        </Row>
        <Row id="gateWayMail">
          <Toggle
            label=""
            checked={settings.gateWays.mail}
            onChange={(on) => change({ gateWays: toggleWay(settings.gateWays, "mail", on) })}
          />
        </Row>
      </Block>

      <Block
        label="Kopfrechnen"
        ids={[
          "mathKinds",
          "mathDifficulty",
          "mathSeconds",
          "mathPerCorrect",
          "mathMaxMinutes",
          "mathRepeatWrong",
        ]}
      >
        <Row id="mathKinds">
          <p className="note">Jede eingeschaltete Art kann in einer Runde vorkommen. Mindestens eine bleibt an.</p>
          <div className="chips">
            {MATH_KINDS.map((kind) => (
              <button
                key={kind.id}
                className={`chip ${settings.mathKinds.includes(kind.id) ? "active" : ""}`}
                onClick={() => {
                  const on = settings.mathKinds.includes(kind.id);
                  const next = on
                    ? settings.mathKinds.filter((entry) => entry !== kind.id)
                    : [...settings.mathKinds, kind.id];
                  if (next.length > 0) change({ mathKinds: next });
                }}
              >
                {kind.label}
              </button>
            ))}
          </div>
        </Row>
        <Row id="mathDifficulty">
          <div className="chips">
            {(Object.keys(MATH_DIFFICULTY_LABEL) as MathDifficulty[]).map((level) => (
              <button
                key={level}
                className={`chip ${settings.mathDifficulty === level ? "active" : ""}`}
                onClick={() => change({ mathDifficulty: level })}
              >
                {MATH_DIFFICULTY_LABEL[level]}
              </button>
            ))}
          </div>
          <p className="tiny">
            Leicht: Plus und Minus bis 50, Mal bis 10×10. Normal: bis 100, Mal bis 12×12. Schwer: größere Zahlen. Geteilt
            geht immer ganzzahlig auf, nie durch null.
          </p>
        </Row>
        <Row id="mathSeconds">
          <div className="chips">
            {MATH_SECONDS.map((seconds) => (
              <button
                key={seconds}
                className={`chip ${settings.mathSeconds === seconds ? "active" : ""}`}
                onClick={() => change({ mathSeconds: seconds })}
              >
                {seconds / 60} Min
              </button>
            ))}
          </div>
        </Row>
        <Row id="mathPerCorrect">
          <Range
            label=""
            value={settings.mathPerCorrect}
            min={1}
            max={20}
            step={1}
            suffix="richtig"
            onChange={(mathPerCorrect) => change({ mathPerCorrect })}
          />
        </Row>
        <Row id="mathMaxMinutes">
          <Range
            label=""
            value={settings.mathMaxMinutes}
            min={0}
            max={30}
            step={1}
            suffix={settings.mathMaxMinutes === 0 ? "aus" : "Min"}
            onChange={(mathMaxMinutes) => change({ mathMaxMinutes })}
          />
          <p className="tiny">
            Jede richtige Antwort zählt sofort. Nach dem Ende steht die Zahl der richtigen Aufgaben und die Gutschrift
            da. Ist die Obergrenze erreicht, übt das Spiel weiter, ohne Minuten zu geben.
          </p>
        </Row>
        <Row id="mathRepeatWrong">
          <Toggle
            label=""
            checked={settings.mathRepeatWrong}
            onChange={(mathRepeatWrong) => change({ mathRepeatWrong })}
          />
          <p className="tiny">
            An: dieselbe Aufgabe bleibt nach einem Fehler stehen. Aus (Standard): die nächste Aufgabe kommt.
          </p>
        </Row>
      </Block>

      <Block label="Nachtsperre und Schulzeit" ids={["quietEnabled", "nightWindow", "schoolEnabled", "schoolWindow"]}>
        <Row id="quietEnabled">
          <Toggle
            label=""
            checked={settings.quietEnabled}
            onChange={(quietEnabled) => change({ quietEnabled })}
          />
        </Row>
        <Row id="nightWindow">
          <div className="hour-pair">
            <HourSelect label="von" value={settings.quietStart} onChange={(quietStart) => change({ quietStart })} />
            <MinuteSelect
              label="Minute"
              value={settings.quietStartMinute}
              onChange={(quietStartMinute) => change({ quietStartMinute })}
            />
          </div>
          <div className="hour-pair">
            <HourSelect label="bis" value={settings.quietEnd} onChange={(quietEnd) => change({ quietEnd })} />
            <MinuteSelect
              label="Minute"
              value={settings.quietEndMinute}
              onChange={(quietEndMinute) => change({ quietEndMinute })}
            />
          </div>
        </Row>
        <Row id="schoolEnabled">
          <Toggle
            label=""
            checked={settings.schoolEnabled}
            onChange={(schoolEnabled) => change({ schoolEnabled })}
          />
        </Row>
        <Row id="schoolWindow">
          <div className="hour-pair">
            <HourSelect label="von" value={settings.schoolStart} onChange={(schoolStart) => change({ schoolStart })} />
            <MinuteSelect
              label="Minute"
              value={settings.schoolStartMinute}
              onChange={(schoolStartMinute) => change({ schoolStartMinute })}
            />
          </div>
          <div className="hour-pair">
            <HourSelect label="bis" value={settings.schoolEnd} onChange={(schoolEnd) => change({ schoolEnd })} />
            <MinuteSelect
              label="Minute"
              value={settings.schoolEndMinute}
              onChange={(schoolEndMinute) => change({ schoolEndMinute })}
            />
          </div>
          <p className="tiny">
            Standard ist 23:00–07:00, Minuten zählen mit. In diesen Fenstern hilft auch Borgen nicht, und Training
            schaltet nichts frei – nur Atmen und Schließen. Das Fenster gilt auch mitten in der Nutzung und beginnt ohne
            dein Zutun. Der Party-Modus pausiert die Nachtsperre für seine Zeit.
          </p>
        </Row>
      </Block>
    </>
  );
}
