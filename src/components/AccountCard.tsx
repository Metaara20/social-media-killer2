import { useState, type ReactNode } from "react";
import {
  accountBreakdown,
  accountProgressLabel,
  accountSubtitle,
  ringFraction,
  type AccountLine,
  type AccountView,
} from "../lib/accountView";
import { CountUp } from "./CountUp";

/** One +/- line of the account. */
function Row({ line, index }: { line: AccountLine; index: number }) {
  const sign = line.info ? "" : line.value > 0 ? "+" : line.value < 0 ? "−" : "";
  return (
    <div
      className={`account-row${line.info ? " info" : ""}`}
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
 * The one big number, once. Without debt the green ring is the time that is
 * left and drains as the day is used; with debt the red ring fills while the
 * debt is paid off. The arithmetic hides behind a small link.
 */
export function AccountCard({ view }: { view: AccountView | null }) {
  const [open, setOpen] = useState(false);
  if (!view) return null;
  const lines = accountBreakdown(view);
  const debt = view.hasDebt;

  return (
    <section className={`account-ring ${debt ? "is-debt" : "is-free"}`} aria-label="Zeitkonto">
      <Ring frac={ringFraction(view)} tone={debt ? "red" : "lime"}>
        <span className="ring-num">
          <CountUp value={debt ? view.debt : view.free} />
          <small>Min</small>
        </span>
        <span className="ring-sub">{debt ? accountSubtitle(view) : "für TikTok & Co."}</span>
      </Ring>

      {debt && <p className="ring-foot">{accountProgressLabel(view)}</p>}

      <button className="account-toggle" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? "Zuklappen" : "So setzt sich das zusammen"}
      </button>

      {open && (
        <div className="account-breakdown">
          {lines.map((line, index) => (
            <Row key={line.label} line={line} index={index} />
          ))}
          <div className="account-row total">
            <span>verfügbar</span>
            <b>{view.free} Min</b>
          </div>
          <p className="tiny">
            Erst wenn die Schulden weg sind, zählt neu verdiente Zeit wieder für TikTok &amp; Co. Nutzung bezahlt keine
            Schulden.
            {lines.some((line) => line.info)
              ? " Graue Zeilen zählen nicht mit – sie zeigen nur, was dein Limit heute nicht mehr hergibt."
              : ""}
          </p>
        </div>
      )}
    </section>
  );
}
