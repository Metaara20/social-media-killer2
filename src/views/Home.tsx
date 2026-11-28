import { useState, type ReactNode } from "react";
import {
  balanceOf,
  carryOf,
  clearSession,
  dayKey,
  debtOf,
  startSession,
  stopSession,
  todayOf,
  useApp,
} from "../lib/store";
import { useNow } from "../lib/useNow";
import { dateShort, mmss } from "../lib/format";
import { ACTIVITIES } from "../lib/types";

const PRESETS = [5, 15, 30, 60];
const NUDGE_KEY = "social-media-killer/install-nudge";

function isInstalled(): boolean {
  if (window.matchMedia("(display-mode: standalone)").matches) return true;
  return (navigator as Navigator & { standalone?: boolean }).standalone === true;
}

/** Browsers without an install prompt (iOS Safari) get the instructions here. */
function InstallNudge() {
  const [dismissed, setDismissed] = useState(() => {
    try {
      return localStorage.getItem(NUDGE_KEY) === "1";
    } catch {
      return false;
    }
  });
  if (dismissed || isInstalled()) return null;

  const hide = () => {
    setDismissed(true);
    try {
      localStorage.setItem(NUDGE_KEY, "1");
    } catch {
      /* private mode: it just shows again next time */
    }
  };

  return (
    <div className="banner nudge">
      <div className="nudge-text">
        <b>Make it an app</b>
        <span>
          iPhone: Share → <b>Add to Home Screen</b>. Android: browser menu → <b>Install app</b>. It then opens
          full-screen with the camera.
        </span>
      </div>
      <button className="nudge-close" onClick={hide} aria-label="Hide this hint">
        ×
      </button>
    </div>
  );
}

function Dial({ frac, tone, children }: { frac: number; tone: "lime" | "red" | "amber"; children: ReactNode }) {
  const radius = 84;
  const circumference = 2 * Math.PI * radius;
  const clamped = Math.min(1, Math.max(0, frac));
  return (
    <div className="dial">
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

export function HomeView({ onTrain }: { onTrain: () => void }) {
  const state = useApp();
  const now = useNow(500);
  const [notice, setNotice] = useState("");

  const day = todayOf(state);
  const balance = balanceOf(state);
  const carry = carryOf(state);
  const debt = debtOf(state);
  const peak = Math.max(1, day.budget + day.earned + Math.max(0, carry));
  const usage = day.used / peak;
  const session = state.session;

  if (session) {
    const left = session.endsAt - now;
    const over = left <= 0;
    const frac = left / (session.minutes * 60_000);
    const finish = () => {
      if (over) clearSession();
      else stopSession();
    };
    return (
      <div className="view">
        <section className="card session-card">
          <div className="row-between">
            <span className="label">Session</span>
            <span className="label dim">{session.minutes} min booked</span>
          </div>
          <Dial frac={over ? 0 : frac} tone={over ? "red" : "lime"}>
            {over ? (
              <>
                <span className="dial-text">Time&apos;s up</span>
                <span className="dial-unit">screens off</span>
              </>
            ) : (
              <>
                <span className="dial-num">{mmss(left)}</span>
                <span className="dial-unit">left</span>
              </>
            )}
          </Dial>
          <p className="note">
            {over
              ? "That was your scroll for now. If you want more, it comes out of your legs."
              : "Scrolling time is running. Stop early and the minutes you did not use go straight back."}
          </p>
          <button className="btn primary" onClick={finish}>
            {over ? "Done" : "Stop & keep the rest"}
          </button>
        </section>
        {over && (
          <button className="btn" onClick={onTrain}>
            Train for more time
          </button>
        )}
      </div>
    );
  }

  const presets = PRESETS.filter((minutes) => minutes <= balance);
  if (balance > 0 && presets.length === 0) presets.push(balance);
  const perPushup = state.settings.perRep.pushup;
  const room = Math.max(0, balance + state.settings.maxDebt);
  const borrowAmount = Math.min(15, room);

  const start = (minutes: number, borrow = false) => {
    const result = startSession(minutes, { borrow });
    if (result === "debt-limit") setNotice(`Debt limit reached (${state.settings.maxDebt} min). Train to clear it first.`);
    else if (result === "not-enough") setNotice("Not enough minutes left. Earn some first.");
    else setNotice("");
  };

  return (
    <div className="view">
      <InstallNudge />

      <section className="card hero">
        <div className="row-between">
          <span className="label">Screen time left</span>
          <span className="label dim">{dateShort(dayKey())}</span>
        </div>
        <Dial frac={usage} tone={balance > 0 ? "lime" : "red"}>
          <span className="dial-num">{balance}</span>
          <span className="dial-unit">minutes</span>
        </Dial>
        <div className="stat-row">
          <div>
            <b>+{day.earned}</b>
            <span>earned</span>
          </div>
          <div>
            <b>{day.used}</b>
            <span>used</span>
          </div>
          <div>
            <b className={carry < 0 ? "neg" : undefined}>{carry > 0 ? `+${carry}` : carry}</b>
            <span>from yesterday</span>
          </div>
        </div>
      </section>

      {debt > 0 && (
        <div className="banner danger">
          <b>You owe {debt} min.</b>
          <span>Work it off before you scroll again — that is the whole point.</span>
        </div>
      )}

      {balance > 0 ? (
        <section className="card">
          <div className="row-between">
            <span className="label">Start a session</span>
            <span className="label dim">Timer starts now</span>
          </div>
          <div className="preset-grid">
            {presets.map((minutes) => (
              <button key={minutes} className="preset" onClick={() => start(minutes)}>
                <span className="preset-num">{minutes}</span>
                <span className="preset-unit">min</span>
              </button>
            ))}
          </div>
          <p className="note">
            One push-up = {perPushup} min. Need {Math.ceil(15 / perPushup)} push-ups for a quarter of an hour.
          </p>
        </section>
      ) : (
        <section className="card locked">
          <span className="label">Locked</span>
          <h2 className="locked-title">Out of minutes.</h2>
          <p className="note">
            {Math.ceil(15 / perPushup)} push-ups unlock 15 minutes. Or {state.settings.perRep.squat} min for every squat.
          </p>
          <button className="btn primary" onClick={onTrain}>
            Train to unlock
          </button>
        </section>
      )}

      <section className="card borrow">
        <div className="row-between">
          <span className="label">Not at home?</span>
          <span className="label dim">Screens now, pay later</span>
        </div>
        <p className="note">
          Take {borrowAmount >= 5 ? `${borrowAmount} min` : "minutes"} now and owe them tomorrow. Tomorrow you train first, scroll second.
        </p>
        <button className="btn" disabled={borrowAmount < 5} onClick={() => start(borrowAmount, true)}>
          {borrowAmount >= 5 ? `Borrow ${borrowAmount} min` : `Debt limit reached (${state.settings.maxDebt} min)`}
        </button>
        <p className="tiny">Owed minutes are deducted before tomorrow&apos;s allowance.</p>
      </section>

      {notice && <div className="banner">{notice}</div>}

      <div className="rates">
        {ACTIVITIES.map((activity) => (
          <span key={activity.id}>
            {activity.emoji} 1 = {state.settings.perRep[activity.id]} min
          </span>
        ))}
      </div>
    </div>
  );
}
