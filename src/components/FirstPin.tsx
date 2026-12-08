import { useState } from "react";
import { createPortal } from "react-dom";
import { updateSettings } from "../lib/store";
import { hashPin, isValidPin, markPinPromptSeen, sanitizePin } from "../lib/safety";
import { tapFeedback } from "../lib/haptics";

/**
 * One friendly recommendation on the first start, never a gate: a PIN keeps
 * limits and the party out of the weak moments. "Später" is always enough.
 */
export function FirstPinPrompt({ onDone }: { onDone: () => void }) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  const finish = (save: boolean) => {
    if (save) {
      if (!isValidPin(value)) {
        setError("Bitte 4 bis 6 Ziffern.");
        return;
      }
      updateSettings({ pin: hashPin(value) });
      tapFeedback([15, 50, 15]);
    }
    markPinPromptSeen();
    onDone();
  };

  return createPortal(
    <div className="gate-backdrop" role="presentation" onClick={() => finish(false)}>
      <section
        className="gate"
        role="dialog"
        aria-modal="true"
        aria-label="PIN empfehlen"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="label">Ein kleiner Schutz</span>
        <h2>Ein PIN für schwache Momente</h2>
        <p className="note">
          Damit Limits und Party nicht in schwachen Momenten geändert werden. Du kannst ihn jederzeit wieder entfernen.
        </p>
        <input
          className="pin-input"
          type="password"
          inputMode="numeric"
          maxLength={6}
          value={value}
          placeholder="4–6 Ziffern"
          aria-label="PIN festlegen"
          onChange={(event) => {
            setValue(sanitizePin(event.target.value));
            setError("");
          }}
        />
        {error && <p className="gate-error">{error}</p>}
        <button className="btn primary" disabled={!isValidPin(value)} onClick={() => finish(true)}>
          PIN speichern
        </button>
        <button className="btn ghost" onClick={() => finish(false)}>
          Später
        </button>
        <p className="tiny">Der PIN bleibt auf diesem Gerät und schützt nur vor einem schnellen Tipp.</p>
      </section>
    </div>,
    document.body,
  );
}
