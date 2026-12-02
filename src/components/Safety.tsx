import { useEffect, useState, type FormEvent } from "react";
import { createPortal } from "react-dom";
import { isValidPin, pinMatches, RESET_WAIT_SECONDS, sanitizePin, secondsLeft } from "../lib/safety";

/** The PIN question, over everything, without leaving the view. */
export function PinGate({
  title = "PIN eingeben",
  hint,
  saved,
  onOk,
  onCancel,
}: {
  title?: string;
  hint?: string;
  saved: string;
  onOk: () => void;
  onCancel: () => void;
}) {
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  const submit = (event: FormEvent) => {
    event.preventDefault();
    if (!pinMatches(saved, value)) {
      setError("PIN stimmt nicht.");
      setValue("");
      return;
    }
    onOk();
  };

  return createPortal(
    <div className="gate-backdrop" role="presentation" onClick={onCancel}>
      <form
        className="gate"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(event) => event.stopPropagation()}
        onSubmit={submit}
      >
        <h2>{title}</h2>
        <p className="note">{hint ?? "Der PIN schützt deine Grenzen vor einem schnellen Tipp."}</p>
        <input
          className="pin-input"
          type="password"
          inputMode="numeric"
          autoFocus
          maxLength={6}
          value={value}
          placeholder="4–6 Ziffern"
          aria-label="PIN"
          onChange={(event) => {
            setValue(sanitizePin(event.target.value));
            setError("");
          }}
        />
        {error && <p className="gate-error">{error}</p>}
        <div className="row-gap">
          <button className="btn primary" type="submit" disabled={!isValidPin(value)}>
            Bestätigen
          </button>
          <button className="btn ghost" type="button" onClick={onCancel}>
            Abbrechen
          </button>
        </div>
      </form>
    </div>,
    document.body,
  );
}

/**
 * Delete only after a question and ten quiet seconds. The seconds cannot be
 * skipped by tapping again: the button stays disabled until they are gone.
 */
export function DangerAction({
  label,
  question,
  confirm,
  onConfirm,
}: {
  label: string;
  question: string;
  confirm: string;
  onConfirm: () => void;
}) {
  const [until, setUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());

  useEffect(() => {
    if (!until) return;
    const id = setInterval(() => setNow(Date.now()), 200);
    return () => clearInterval(id);
  }, [until]);

  const left = until ? secondsLeft(until, now) : 0;

  if (!until) {
    return (
      <button
        className="btn ghost"
        onClick={() => {
          setNow(Date.now());
          setUntil(Date.now() + RESET_WAIT_SECONDS * 1000);
        }}
      >
        {label}
      </button>
    );
  }

  return (
    <div className="danger-ask">
      <p className="danger-q">{question}</p>
      <div className="row-gap">
        <button
          className="btn danger"
          disabled={left > 0}
          aria-live="polite"
          onClick={() => {
            setUntil(0);
            onConfirm();
          }}
        >
          {left > 0 ? `Noch ${left} s warten` : confirm}
        </button>
        <button className="btn ghost" onClick={() => setUntil(0)}>
          Abbrechen
        </button>
      </div>
    </div>
  );
}

/** The wait before a raised limit or a removed app really happens. */
export function PendingBanner({
  label,
  left,
  onCancel,
}: {
  label: string;
  left: number;
  onCancel: () => void;
}) {
  if (!label) return null;
  return (
    <div className="banner pending" role="status">
      <b>{label}</b>
      <span>Wird in {left} s wirksam. Bis dahin gilt der alte Stand.</span>
      <button className="link-btn" onClick={onCancel}>
        Abbrechen
      </button>
    </div>
  );
}
