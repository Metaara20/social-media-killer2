import { GuardApps } from "../../components/GuardApps";
import { Range } from "../../components/Range";
import { isNativeApp } from "../../lib/guard";
import { useApp } from "../../lib/store";
import { Block, Row, useSettingsCtx } from "./parts";

/** Watched apps, their groups and (in the browser) the daily budget. */
export function AppsSection() {
  const { settings } = useApp();
  const { change, protect } = useSettingsCtx();
  const native = isNativeApp();

  return (
    <>
      <Block ids={["groups"]} bare>
        <Row id="groups">
          <GuardApps onProtected={(run) => protect(run)} />
        </Row>
      </Block>
      {!native && (
        <Block ids={["budget"]}>
          <Row id="budget">
            <Range
              label=""
              value={settings.budget}
              min={10}
              max={240}
              step={5}
              suffix="Min"
              onChange={(budget) => change({ budget })}
            />
            <p className="tiny">Gilt für die Website. In der Android-App zählen nur die Gruppenlimits.</p>
          </Row>
        </Block>
      )}
    </>
  );
}
