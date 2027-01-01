import { GuardDebugCard } from "../../components/GuardDebug";
import { isNativeApp } from "../../lib/guard";
import { Block, Row, useSettingsCtx } from "./parts";

const APK_FALLBACK = "https://metaara20.github.io/social-media-killer2/social-media-killer.apk";

/** Version, APK download and the guard diagnosis. */
export function UeberSection({ onInstall }: { onInstall?: () => void }) {
  const native = isNativeApp();
  const { matches } = useSettingsCtx();
  const apkUrl = native ? APK_FALLBACK : new URL("social-media-killer.apk", document.baseURI).href;

  return (
    <>
      <Block ids={["apk"]}>
        <Row id="apk">
          <p className="tiny">
            App-Stand:{" "}
            {typeof __APP_BUILD__ === "string" ? new Date(__APP_BUILD__).toLocaleString("de-DE") : "unbekannt"}
          </p>
          <a className="btn primary download-apk" href={apkUrl} download="social-media-killer.apk">
            ⬇ APK herunterladen
          </a>
          {onInstall && (
            <button className="btn ghost" onClick={onInstall}>
              Zum Startbildschirm hinzufügen
            </button>
          )}
        </Row>
      </Block>

      <Block ids={["debug"]} bare>
        {matches("debug") && native && (
          <div data-setting-id="debug">
            <GuardDebugCard />
          </div>
        )}
      </Block>

      <p className="tiny settings-foot">
        Social Media Killer · Alles bleibt auf diesem Gerät. Nichts wird hochgeladen.
      </p>
    </>
  );
}
