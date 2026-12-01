import { useState } from "react";
import {
  accountProgressLabel,
  accountSubtitle,
  accountTitle,
  type AccountView,
} from "../lib/accountView";

/** One +/- line of the account. */
function Row({ label, value, unit = "Min" }: { label: string; value: number; unit?: string }) {
  const sign = value > 0 ? "+" : value < 0 ? "−" : "";
  return (
    <div className="account-row">
      <span>{label}</span>
      <b className={value < 0 ? "neg" : undefined}>
        {sign}
        {Math.abs(value)} {unit}
      </b>
    </div>
  );
}

/**
 * The account as one big, readable number. Everything comes from the guard's
 * snapshot; this card only formats it.
 */
export function AccountCard({ view }: { view: AccountView | null }) {
  const [open, setOpen] = useState(false);
  if (!view) return null;

  return (
    <section className={`account-card ${view.hasDebt ? "is-debt" : "is-free"}`}>
      <span className="account-kicker">{view.hasDebt ? "Schulden" : "Heute frei"}</span>
      <p className="account-big">
        <b>{view.hasDebt ? view.debt : view.free}</b> Min
      </p>
      <p className="account-sub">{accountTitle(view)}</p>
      <p className="account-sub dim">{accountSubtitle(view)}</p>

      {view.hasDebt ? (
        <div className="account-progress">
          <span className="account-progress-fill" style={{ width: `${Math.round(view.progress * 100)}%` }} />
        </div>
      ) : null}
      <p className="account-progress-label">{accountProgressLabel(view)}</p>

      <button className="account-toggle" onClick={() => setOpen((value) => !value)} aria-expanded={open}>
        {open ? "Zuklappen" : "So setzt sich das zusammen"}
      </button>

      {open && (
        <div className="account-breakdown">
          <Row label="Tageslimit" value={view.limit} />
          <Row label="Rest von gestern" value={view.carry} />
          <Row label="verdient heute" value={view.earned} />
          <Row label="geborgt heute" value={view.borrowed} />
          <Row label="Schulden von gestern" value={-view.debtStart} />
          <Row label="schon genutzt" value={-view.used} />
          <div className="account-row total">
            <span>verfügbar</span>
            <b>
              {view.free} Min
            </b>
          </div>
          <p className="tiny">
            Erst wenn die Schulden weg sind, zählt neu verdiente Zeit wieder für TikTok &amp; Co. Nutzung bezahlt keine
            Schulden.
          </p>
        </div>
      )}
    </section>
  );
}
