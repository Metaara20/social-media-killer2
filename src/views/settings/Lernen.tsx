import { DangerAction } from "../../components/Safety";
import { Range } from "../../components/Range";
import { MicTest } from "../../components/MicTest";
import { resetLearnProgress, useApp } from "../../lib/store";
import { Block, HourSelect, Row, Toggle, useSettingsCtx } from "./parts";

/** The Vietnamese course: pace, reminders, voice and reset. */
export function LernenSection() {
  const { settings } = useApp();
  const { change } = useSettingsCtx();

  return (
    <>
      <Block ids={["learnEnabled", "learnNewPerDay"]}>
        <Row id="learnEnabled">
          <Toggle label="" checked={settings.learnEnabled} onChange={(learnEnabled) => change({ learnEnabled })} />
          <p className="tiny">
            Kurze Einheiten für den Alltag: Wörter und Sätze hören, lesen, wiederholen. Der Lernbereich ist ein eigener
            Tab und ändert nichts am Zeitkonto.
          </p>
        </Row>
        <Row id="learnNewPerDay">
          <Range
            label=""
            value={settings.learnNewPerDay}
            min={3}
            max={10}
            step={1}
            suffix="Wörter"
            onChange={(learnNewPerDay) => change({ learnNewPerDay })}
          />
          <p className="tiny">Dazu kommen bis zu zehn fällige Wiederholungen, höchstens 15 Aufgaben pro Tag.</p>
        </Row>
      </Block>

      <Block label="Erinnerung" ids={["learnReminderHour", "weeklySummary", "weeklySummaryHour"]}>
        <Row id="learnReminderHour">
          <HourSelect
            label="Täglich um"
            value={settings.learnReminderHour}
            onChange={(learnReminderHour) => change({ learnReminderHour })}
          />
          <p className="tiny">
            Leiser Kanal „Lernen“, ohne Ton. Android 13 fragt beim ersten Einschalten nach der Erlaubnis. Ist das
            Tagespensum schon geschafft, bleibt die heutige Erinnerung aus. Genau zur Minute muss sie nicht kommen.
          </p>
        </Row>
        <Row id="weeklySummary">
          <Toggle
            label=""
            checked={settings.weeklySummary}
            onChange={(weeklySummary) => change({ weeklySummary })}
          />
          <p className="tiny">
            Eine leise Nachricht auf dem Kanal „Woche“ mit der genutzten und verdienten Zeit der letzten sieben Tage.
            Nur auf dem Handy.
          </p>
        </Row>
        {settings.weeklySummary && (
          <Row id="weeklySummaryHour">
            <HourSelect
              label="Sonntags um"
              value={settings.weeklySummaryHour}
              onChange={(weeklySummaryHour) => change({ weeklySummaryHour })}
            />
          </Row>
        )}
      </Block>

      <Block label="Aussprache" ids={["learnTtsRate", "learnVocabAlt"]}>
        <Row id="learnTtsRate">
          <Range
            label=""
            value={settings.learnTtsRate}
            min={0.6}
            max={1}
            step={0.05}
            suffix="×"
            onChange={(learnTtsRate) => change({ learnTtsRate: Math.round(learnTtsRate * 100) / 100 })}
          />
          <p className="tiny">
            Gesprochen wird mit der vietnamesischen Stimme des Geräts. Fehlt sie, zeigt der Lernbereich, wo sich die
            Stimme in Android nachinstallieren lässt.
          </p>
        </Row>
        <Row id="learnVocabAlt">
          <Toggle
            label=""
            checked={settings.learnVocabAlt}
            onChange={(learnVocabAlt) => change({ learnVocabAlt })}
          />
          <p className="tiny">
            Statt der fünf freien Wörter zeigt die Alternative bei „Langeweile“ drei fällige Vietnamesisch-Wörter. Die
            Gutschrift bleibt die bestehende Alternative ({settings.altBonus} Min).
          </p>
        </Row>
        <Row id="learnMicTest">
          <MicTest />
          <p className="tiny">
            Sag ein beliebiges vietnamesisches Wort. Hier siehst du, was die Spracherkennung hört, den Mikrofon-Pegel
            und den genauen Fehlergrund.
          </p>
        </Row>
      </Block>

      <Block ids={["resetLearn"]} className="danger-card">
        <Row id="resetLearn">
          <DangerAction
            label="Lernfortschritt zurücksetzen"
            question="Willst du wirklich alle Lernboxen und die Serie löschen?"
            confirm="Ja, Fortschritt löschen"
            onConfirm={() => resetLearnProgress()}
          />
        </Row>
      </Block>
    </>
  );
}
