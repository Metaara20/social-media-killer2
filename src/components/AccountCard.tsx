import type { ReactNode } from "react";
import {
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
 * The one account, always the same card: the big number, one plain sentence,
 * a bar against the maximum, then the same rows in the same order. The card
 * never calculates a second account; every number comes from `AccountView`.
 */
export function AccountCard({ view }: { view: AccountView | null }) {
  if (!view) return null;
  const lines = accountLines(view);
  const debt = view.hasDebt;
  const tone = debtTone(view);
  const bar = debtBarFraction(view);

  return (
    <section
      className={`konto account-ring ${debt ? "is-debt" : "is-free"} tone-${tone}`}
      aria-label="Zeitkonto"
    >
      <header className="konto-head">
        <span className="konto-title">Konto</span>
        <span className="konto-state">{debt ? "Schulden offen" : "Zeit übrig"}</span>
      </header>

      <Ring frac={ringFraction(view)} tone={debt ? "red" : "lime"}>
        <span className="ring-num">
          <CountUp value={debt ? view.debt : view.free} />
          <small>Min</small>
        </span>
        <span className="ring-sub">{debt ? accountSubtitle(view) : "für TikTok & Co."}</span>
      </Ring>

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
    </section>
  );
}
