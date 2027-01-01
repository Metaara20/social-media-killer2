import { useState } from "react";
import { isNativePlatform, listenOnce } from "../lib/learnVoice";
import {
  micPermission,
  openAppSettings,
  requestMicPermission,
  type MicPermissionState,
} from "../lib/guard";

/**
 * "Mikrofon testen": one recognition of any Vietnamese words. Shows what was
 * heard, the live level and the real error reason, so the cause on the phone
 * is easy to find.
 */
export function MicTest() {
  const [listening, setListening] = useState(false);
  const [level, setLevel] = useState(0);
  const [partial, setPartial] = useState("");
  const [heard, setHeard] = useState("");
  const [error, setError] = useState("");
  const [note, setNote] = useState("");
  const [perm, setPerm] = useState<MicPermissionState | null>(null);

  const run = async () => {
    if (listening) return;
    setListening(true);
    setLevel(0);
    setPartial("");
    setHeard("");
    setError("");
    setNote("");
    if (isNativePlatform()) {
      let current = await micPermission();
      if (!current.granted) {
        if (!current.canAskAgain) {
          setPerm(current);
          setListening(false);
          setError("Mikrofon-Berechtigung fehlt");
          return;
        }
        setNote("Für den Mikrofon-Test braucht die App das Mikrofon. Android fragt jetzt nach der Erlaubnis.");
        await new Promise((resolve) => window.setTimeout(resolve, 650));
        current = await requestMicPermission();
        setNote("");
        if (!current.granted) {
          setPerm(current);
          setListening(false);
          setError("Mikrofon-Berechtigung fehlt");
          return;
        }
      }
      setPerm(current);
    }
    // An empty target only wants to see what the recognizer hears at all.
    const result = await listenOnce("", 8, {
      onLevel: (value) => setLevel(value),
      onPartial: (text) => setPartial(text),
    });
    setListening(false);
    setLevel(0);
    if (result.error) setError(result.error);
    else setHeard(result.heard);
  };

  return (
    <div className="mic-test">
      <button type="button" className="btn ghost" disabled={listening} onClick={() => void run()}>
        {listening ? "Hört zu … sprich ein Wort" : "🎙 Mikrofon testen"}
      </button>
      {note && <p className="tiny">{note}</p>}
      {(listening || level > 0) && (
        <div className="speak-level mic-test-level" aria-hidden="true">
          <span style={{ width: `${Math.round(level * 100)}%` }} />
        </div>
      )}
      {listening && <p className="tiny dim">{partial ? `Gehört bisher: „${partial}“` : "Ich höre zu …"}</p>}
      {heard && <p className="tiny">Gehört: „{heard}“</p>}
      {error && (
        <>
          <p className="tiny neg">{error}</p>
          {isNativePlatform() && perm?.canAskAgain === false && (
            <button type="button" className="btn ghost" onClick={() => void openAppSettings()}>
              Einstellungen öffnen
            </button>
          )}
        </>
      )}
    </div>
  );
}
