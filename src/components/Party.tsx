import { useEffect, useRef, useState } from "react";
import { createPortal } from "react-dom";
import {
  PARTY_DURATIONS,
  PARTY_WAIT_SECONDS,
  canStartParty,
  partiesThisWeek,
  partyDurationLabel,
  partyIsActive,
  partyRemainingMs,
} from "../lib/party";
import { dayKey, startParty, stopParty, useApp } from "../lib/store";
import { isNativeApp, startPartyMode, stopPartyMode } from "../lib/guard";
import { secondsLeft } from "../lib/safety";
import { useNow } from "../lib/useNow";
import { mmss } from "../lib/format";
import { tapFeedback } from "../lib/haptics";

/**
 * A small, quiet way into the party mode. Choosing a length starts a ten
 * second wait, then the guard covers nothing at all: no pause, no breath
 * break, no night lock. The minutes are credited back afterwards, so a party
 * never becomes debt and never breaks the streak.
 */
export function PartyCard({ openSignal = 0 }: { openSignal?: number }) {
  const state = useApp();
  const native = isNativeApp();
  const now = useNow(1000);
  const [open, setOpen] = useState(false);
  const [choice, setChoice] = useState<2 | 4 | 6>(2);
  const [until, setUntil] = useState(0);
  const [notice, setNotice] = useState("");
  const starting = useRef(false);
  const ended = useRef(false);

  const party = state.party;
  const active = partyIsActive(party, now);
  const remaining = party ? partyRemainingMs(party.endsAt, now) : 0;
  const usedThisWeek = partiesThisWeek(state.partyLog, dayKey());
  const max = state.settings.partyMaxPerWeek;
  const allowed = canStartParty(state.partyLog, dayKey(), max);

  // A tile on Home can ask for the sheet without being the sheet itself.
  useEffect(() => {
    if (openSignal <= 0) return;
    setOpen(true);
    setUntil(0);
    setNotice("");
  }, [openSignal]);

  useEffect(() => {
    if (!party) {
      ended.current = false;
      return;
    }
    if (now < party.endsAt || ended.current) return;
    ended.current = true;
    void stopPartyMode();
    stopParty(party.endsAt);
  }, [party, now]);

  useEffect(() => {
    if (!until || now < until || starting.current) return;
    starting.current = true;
    void (async () => {
      if (!allowed) {
        setNotice("Für diese Woche sind keine Partys mehr übrig.");
        setUntil(0);
        starting.current = false;
        return;
      }
      if (native) {
        const ok = await startPartyMode(choice);
        if (!ok) {
          setNotice("Die Party konnte nicht starten. Läuft der Wächter?");
          setUntil(0);
          starting.current = false;
          return;
        }
      }
      const result = startParty(choice);
      setUntil(0);
      setOpen(false);
      setNotice(result === "ok" ? "" : "Für diese Woche sind keine Partys mehr übrig.");
      tapFeedback([20, 60, 20]);
      starting.current = false;
    })();
  }, [until, now, allowed, native, choice]);

  if (active && party) {
    return (
      <section className="card party-card is-active" aria-live="polite">
        <div className="row-between">
          <span className="label">🎉 Party läuft</span>
          <b className="party-clock">{mmss(remaining)}</b>
        </div>
        <p className="note">
          {partyDurationLabel(party.minutes / 60)} ohne Pause, Sperre oder Nachtsperre. Die Zeit zählt nicht als
          Schulden.
        </p>
        <button
          className="btn ghost"
          onClick={() => {
            tapFeedback();
            void stopPartyMode();
            stopParty();
          }}
        >
          Party beenden
        </button>
      </section>
    );
  }

  const wait = until ? secondsLeft(until, now) : 0;

  const close = () => {
    setOpen(false);
    setUntil(0);
  };

  return (
    <div className="party-block">
      <button
        className="party-btn party-line-btn"
        aria-expanded={open}
        aria-haspopup="dialog"
        onClick={() => {
          tapFeedback();
          setOpen(true);
          setUntil(0);
          setNotice("");
        }}
      >
        🎉 Party starten …
      </button>

      {open &&
        createPortal(
          <div className="sheet-backdrop" role="presentation" onClick={close}>
            <section
              className="card party-sheet"
              role="dialog"
              aria-modal="true"
              aria-label="Party-Modus"
              onClick={(event) => event.stopPropagation()}
            >
              <span className="sheet-grab" aria-hidden="true" />
              <div className="row-between">
                <span className="label">Party-Modus</span>
                <span className="label dim">
                  {usedThisWeek} von {max} diese Woche
                </span>
              </div>
              <p className="note">
                Für eine feste Zeit gilt keine Sperre: kein Overlay, keine Pause, keine Nachtsperre. Danach ist alles
                wie vorher.
              </p>

              <div className="chips">
                {PARTY_DURATIONS.map((hours) => (
                  <button
                    key={hours}
                    className={`chip ${choice === hours ? "active" : ""}`}
                    disabled={!allowed || wait > 0}
                    onClick={() => {
                      tapFeedback(8);
                      setChoice(hours);
                      setNotice("");
                      setUntil(Date.now() + PARTY_WAIT_SECONDS * 1000);
                    }}
                  >
                    {hours} Std.
                  </button>
                ))}
              </div>

              {wait > 0 ? (
                <>
                  <p className="party-wait" aria-live="polite">
                    Startet in {wait} Sekunden …
                  </p>
                  <button className="btn ghost" onClick={() => setUntil(0)}>
                    Abbrechen
                  </button>
                </>
              ) : (
                <p className="tiny">
                  {allowed
                    ? `${PARTY_WAIT_SECONDS} Sekunden Wartezeit, dann startet die Party.`
                    : "Für diese Woche sind keine Partys mehr übrig. Die Regel steht in den Einstellungen."}
                </p>
              )}
              {notice && <p className="gate-error">{notice}</p>}
              <button className="btn ghost party-sheet-cancel" onClick={close}>
                Schließen
              </button>
            </section>
          </div>,
          document.body,
        )}
    </div>
  );
}
