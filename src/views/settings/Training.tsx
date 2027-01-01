import { DraftRange, Range } from "../../components/Range";
import { PendingBanner } from "../../components/Safety";
import { PUSHUP_DEPTHS } from "../../lib/counting";
import { isNativeApp } from "../../lib/guard";
import { ACTIVITIES, type PushupDepth } from "../../lib/types";
import { useApp } from "../../lib/store";
import { Block, Row, Toggle, useSettingsCtx } from "./parts";

/** What a repetition pays, manual training and the push-up depth. */
export function TrainingSection() {
  const { settings } = useApp();
  const { change, setRate, trainingLimit } = useSettingsCtx();
  const native = isNativeApp();

  return (
    <>
      <Block label="Minuten pro Wiederholung" ids={["perRepPushup", "perRepSquat", "perRepPullup"]}>
        {ACTIVITIES.map((activity) => (
          <Row key={activity.id} id={`perRep${activity.id[0].toUpperCase()}${activity.id.slice(1)}`}>
            <DraftRange
              label=""
              value={settings.perRep[activity.id]}
              min={1}
              max={15}
              step={1}
              suffix="Min"
              onCommit={(rate) => setRate(activity.id, rate)}
            />
          </Row>
        ))}
        <PendingBanner label={trainingLimit.pending?.label ?? ""} left={trainingLimit.left} onCancel={trainingLimit.cancel} />
        <p className="tiny">
          Höhere Kurse heißen weniger Scrollen für die gleiche Arbeit. Ein höherer Kurs wird erst nach 30 Sekunden
          wirksam.
        </p>
      </Block>

      <Block ids={["manualMaxMinutes"]}>
        <Row id="manualMaxMinutes">
          <Range
            label=""
            value={settings.manualMaxMinutes}
            min={0}
            max={120}
            step={5}
            suffix="Min"
            onChange={(manualMaxMinutes) => change({ manualMaxMinutes })}
          />
          <p className="tiny">
            Übungen und Kurse stehen im Tab Training unter „Manuell“. Die Grenze gilt nur für diese Einträge, nicht für
            die Kamera.
          </p>
        </Row>
      </Block>

      <Block ids={["pushupDepth"]}>
        <Row id="pushupDepth">
          <div className="chips">
            {(Object.keys(PUSHUP_DEPTHS) as PushupDepth[]).map((id) => (
              <button
                key={id}
                className={`chip ${settings.pushupDepth === id ? "active" : ""}`}
                onClick={() => change({ pushupDepth: id })}
              >
                {PUSHUP_DEPTHS[id].label}
              </button>
            ))}
          </div>
          <p className="tiny">
            {PUSHUP_DEPTHS[settings.pushupDepth].hint} Gilt für die Kamera; im Training lässt sich die Tiefe auch
            umschalten.
          </p>
        </Row>
      </Block>

      <Block label="Erweitert" ids={["manualCount"]}>
        <Row id="manualCount">
          {native ? (
            <>
              <Toggle
                label=""
                checked={settings.manualCount}
                onChange={(manualCount) => change({ manualCount })}
              />
              <p className="tiny">
                Standardmäßig aus. Dann zählt nur die Kamera. Wer den „+1“-Knopf wieder braucht, schaltet ihn hier frei.
              </p>
            </>
          ) : (
            <p className="tiny">Im Browser gibt es keine Kamera-Sperre; der Zähler bleibt sichtbar.</p>
          )}
        </Row>
      </Block>
    </>
  );
}
