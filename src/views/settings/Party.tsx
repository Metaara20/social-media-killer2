import { DraftRange } from "../../components/Range";
import { useApp } from "../../lib/store";
import { partySummary } from "../../lib/settingsMenu";
import { Block, Row, useSettingsCtx } from "./parts";

/** How many party sessions a week are allowed. PIN-protected as before. */
export function PartySection() {
  const { settings } = useApp();
  const { protect, change } = useSettingsCtx();

  return (
    <Block ids={["partyMaxPerWeek"]}>
      <div className="row-between">
        <span className="label">Party-Modus</span>
        <span className="label dim">{partySummary(settings)}</span>
      </div>
      <p className="note">
        Die Party-Regel lässt sich nur hier ändern – mit PIN, wenn einer gesetzt ist. Feste Längen: 2, 4 oder 6 Stunden.
      </p>
      <Row id="partyMaxPerWeek">
        <DraftRange
          label=""
          value={settings.partyMaxPerWeek}
          min={0}
          max={7}
          step={1}
          suffix="×"
          onCommit={(partyMaxPerWeek) =>
            protect(() => change({ partyMaxPerWeek }), "Party-Regel ändern")
          }
        />
        <p className="tiny">
          Die Party zählt nicht als Schulden und bricht die Serie nicht. Sie erscheint in der Statistik als Party-Zeit.
        </p>
      </Row>
    </Block>
  );
}
