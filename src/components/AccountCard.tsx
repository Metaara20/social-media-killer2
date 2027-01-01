import { useState, type ReactNode } from "react";
import {
  accountLine,
  accountLines,
  accountSubtitle,
  debtBarFraction,
  debtSentence,
  debtTone,
  ringFraction,
  type AccountLine,
  type AccountView,
} from "../lib/accountView";
import { CountUp } from "./CountUp";

/** One row of the account. The sign is part of the number, not decoration. */
function Row({ line, index }: { line: AccountLine; index: number }) {
  // A row is a name and a number; only a deduction carries a sign.
  const sign = !line.info && line.value < 0 ? "−" : "";
  return (
    <div
      className={`account-row konto-row${line.info ? " info" : ""}`}
      style={{ animationDelay: `${index * 24}ms` }}
    >
      <span>{line.label}</span>
      <b className={line.info ? undefined : line.value < 0 ? "neg" : undefined}>
        {sign}
        {Math.abs(line.value)} Min
      </b>
    </div>
  );
}

function Ring({ frac, tone, children }: { frac: number; tone: "lime" | "red"; children: ReactNode }) {
  const radius = 88;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(1, Math.max(0, frac));
  return (
    <div className={`dial dial-${tone}`}>
      <svg viewBox="0 0 200 200" className="dial-svg" aria-hidden="true">
        <circle className="dial-track" cx="100" cy="100" r={radius} />
        <circle
          className={`dial-fill tone-${tone}`}
          cx="100"
          cy="100"
          r={radius}
          strokeDasharray={circumference}
          strokeDashoffset={circumference * (1 - clamped)}
        />
      </svg>
      <div className="dial-center">{children}</div>
    </div>
  );
}

/**
 * The one account, always the same card. At the top of Home it is quiet: the
 * ring and one short line ("Noch 42 Min · Schulden 10 Min"). Tapping that
 * line opens the full account: the same sentence, the bar, the same rows in
 * the same order. It never calculates a second account; every number comes
 * from `AccountView`.
 */
export function AccountCard({
  view,
  onStats,
  initiallyOpen = false,
}: {
  view: AccountView | null;
  /** Shortcut to the statistics. Shown as a small icon in the card header. */
  onStats?: () => void;
  initiallyOpen?: boolean;
}) {
  const [open, setOpen] = useState(initiallyOpen);
  if (!view) return null;
  const lines = accountLines(view);
  const debt = view.hasDebt;
  const tone = debtTone(view);
  const bar = debtBarFraction(view);

  return (
    <section
      className={`konto account-ring ${debt ? "is-debt" : "is-free"} tone-${tone}${open ? " is-open" : ""}`}
      aria-label="Zeitkonto"
    >
      <header className="konto-head">
        <span className="konto-title">Konto</span>
        <span className="konto-head-right">
          <span className="konto-state">{debt ? "Schulden offen" : "Zeit übrig"}</span>
          {onStats && (
            <button type="button" className="icon-btn konto-stats" aria-label="Statistik öffnen" onClick={onStats}>
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <path d="M5 19V10m7 9V5m7 14v-6" />
              </svg>
            </button>
          )}
        </span>
      </header>

      <Ring frac={ringFraction(view)} tone={debt ? "red" : "lime"}>
        <span className="ring-num">
          <CountUp value={debt ? view.debt : view.free} />
          <small>Min</small>
        </span>
        <span className="ring-sub">{debt ? accountSubtitle(view) : "für TikTok & Co."}</span>
      </Ring>

      <button
        type="button"
        className={`konto-line${debt ? " is-debt" : ""}`}
        aria-expanded={open}
        onClick={() => setOpen((value) => !value)}
      >
        <span>{accountLine(view)}</span>
        <span className="konto-line-go" aria-hidden="true">
          {open ? "Details schließen" : "Details"}
        </span>
      </button>

      {open && (
        <div className="konto-details">
          <p className={`konto-sentence${debt ? " is-debt" : ""}`}>{debtSentence(view)}</p>

          <div
            className={`konto-bar tone-${tone}`}
            role="progressbar"
            aria-label={debt ? "Schulden am Maximum" : "Tageslimit genutzt"}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(bar * 100)}
          >
            <span className="konto-bar-fill" style={{ width: `${Math.round(bar * 100)}%` }} />
          </div>
          <p className="konto-bar-label">
            {debt
              ? `${view.debt} von ${Math.max(view.maxDebt ?? 0, view.debt)} Min Schulden erlaubt`
              : `${view.used} von ${view.allowed} Min genutzt`}
          </p>

          <div className="konto-rows">
            {lines.map((line, index) => (
              <Row key={line.label} line={line} index={index} />
            ))}
          </div>

          <p className="tiny">
            Graue Zeilen zählen nicht mit – sie zeigen, was morgen abgeht. Nutzung bezahlt keine Schulden.
          </p>
        </div>
      )}
    </section>
  );
}
