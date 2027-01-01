import { createPortal } from "react-dom";

/**
 * "Zeit holen": one place that shows the ways to get a few minutes back.
 * It does not invent a new rule: Vietnamese opens the learning tab, the
 * Notion task opens the task list, borrowing uses the same borrow rule as
 * the rest of the app. Maths and mails exist on the lock screen of the
 * Android app only and are named as such.
 */
export function ZeitHolen({
  open,
  onClose,
  native,
  blocked,
  hasTasks,
  onLearn,
  onTasks,
  onBorrow,
  learnLine,
}: {
  open: boolean;
  onClose: () => void;
  native: boolean;
  blocked: boolean;
  hasTasks: boolean;
  onLearn: () => void;
  onTasks: () => void;
  onBorrow: () => void;
  learnLine: string;
}) {
  if (!open) return null;

  const run = (action: () => void) => {
    onClose();
    action();
  };

  return createPortal(
    <div className="sheet-backdrop" role="presentation" onClick={onClose}>
      <section
        className="card party-sheet zeit-sheet"
        role="dialog"
        aria-modal="true"
        aria-label="Zeit holen"
        onClick={(event) => event.stopPropagation()}
      >
        <span className="sheet-grab" aria-hidden="true" />
        <span className="label">Zeit holen</span>
        <p className="note">Wähle einen Weg. Alles, was du schon kannst, zählt sofort.</p>

        <div className="zeit-list">
          <button type="button" className="zeit-row" onClick={() => run(onLearn)}>
            <span className="zeit-row-text">
              <b>Vietnamesisch üben</b>
              <small>{learnLine}</small>
            </span>
            <span className="menu-go" aria-hidden="true">
              ›
            </span>
          </button>

          {hasTasks && (
            <button type="button" className="zeit-row" onClick={() => run(onTasks)}>
              <span className="zeit-row-text">
                <b>Notion-Aufgabe erledigen</b>
                <small>Öffnet deine To-Do-Liste.</small>
              </span>
              <span className="menu-go" aria-hidden="true">
                ›
              </span>
            </button>
          )}

          <button type="button" className="zeit-row" disabled={blocked} onClick={() => run(onBorrow)}>
            <span className="zeit-row-text">
              <b>15 Min borgen</b>
              <small>{blocked ? "Schuldenlimit erreicht." : "Kommt morgen vom Limit weg."}</small>
            </span>
            <span className="menu-go" aria-hidden="true">
              ›
            </span>
          </button>

          <button type="button" className="zeit-row" disabled>
            <span className="zeit-row-text">
              <b>Kopfrechnen</b>
              <small>{native ? "Läuft auf dem Sperrbild." : "Gibt es in der Android-App auf dem Sperrbild."}</small>
            </span>
          </button>

          <button type="button" className="zeit-row" disabled>
            <span className="zeit-row-text">
              <b>E-Mails aufräumen</b>
              <small>{native ? "Läuft auf dem Sperrbild." : "Gibt es in der Android-App auf dem Sperrbild."}</small>
            </span>
          </button>
        </div>

        <button type="button" className="btn ghost" onClick={onClose}>
          Schließen
        </button>
      </section>
    </div>,
    document.body,
  );
}
