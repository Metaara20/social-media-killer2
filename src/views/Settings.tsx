import { useEffect, useState } from "react";
import { eraseEverything, resetToday, updateSettings, useApp } from "../lib/store";
import { ACTIVITIES, type ActivityId } from "../lib/types";
import {
  guardStatus,
  isNativeApp,
  openOverlaySettings,
  openUsageSettings,
  startGuard,
  stopGuard,
  type GuardStatus,
} from "../lib/guard";

function Range({
  label,
  value,
  min,
  max,
  step,
  suffix,
  onChange,
}: {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onChange: (value: number) => void;
}) {
  return (
    <label className="range">
      <span className="range-head">
        <span>{label}</span>
        <b>
          {value} {suffix}
        </b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        onChange={(event) => onChange(Number(event.target.value))}
      />
    </label>
  );
}

export function SettingsView({ onInstall }: { onInstall?: () => void }) {
  const state = useApp();
  const [confirmErase, setConfirmErase] = useState(false);
  const [guard, setGuard] = useState<GuardStatus | null>(null);
  const { settings } = state;

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void guardStatus().then((next) => {
        if (alive) setGuard(next);
      });
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  return (
    <div className="view">
      <header className="page-head">
        <h1 className="page-title">You</h1>
        <p className="page-sub">Set the deal, then live with it.</p>
      </header>

      <section className="card">
        <span className="label">Daily allowance</span>
        <Range
          label="Free screen time every day"
          value={settings.budget}
          min={10}
          max={240}
          step={5}
          suffix="min"
          onChange={(budget) => updateSettings({ budget })}
        />
        <p className="tiny">Changes apply to today as well.</p>
      </section>

      <section className="card">
        <span className="label">Exchange rate</span>
        {ACTIVITIES.map((activity) => (
          <Range
            key={activity.id}
            label={`Minutes per ${activity.label.toLowerCase().replace(/s$/, "")}`}
            value={settings.perRep[activity.id]}
            min={1}
            max={15}
            step={1}
            suffix="min"
            onChange={(value) =>
              updateSettings({ perRep: { [activity.id]: value } as Partial<Record<ActivityId, number>> })
            }
          />
        ))}
        <p className="tiny">Higher rates mean less scrolling for the same work. Change them any time, then leave them alone.</p>
      </section>

      <section className="card">
        <span className="label">Borrowing</span>
        <Range
          label="Maximum debt you may build up"
          value={settings.maxDebt}
          min={0}
          max={240}
          step={15}
          suffix="min"
          onChange={(maxDebt) => updateSettings({ maxDebt })}
        />
        <p className="tiny">Set it to 0 if you never want the &quot;do it later&quot; button to work.</p>
      </section>

      <section className="card">
        <span className="label">Install</span>
        {onInstall ? (
          <>
            <p className="note">Put it on your home screen so it opens full-screen like a real app.</p>
            <button className="btn primary" onClick={onInstall}>
              Add to home screen
            </button>
          </>
        ) : (
          <p className="note">
            On iPhone: open this page in Safari, tap Share, then <b>Add to Home Screen</b>. On Android: open the
            browser menu and tap <b>Install app</b>. It then launches full-screen with the camera.
          </p>
        )}
      </section>

      <section className="card">
        <span className="label">Android guard</span>
        {!isNativeApp() ? (
          <p className="note">
            Blocking TikTok, Instagram and YouTube only works in the installed Android app. No website can cover
            another app — install the APK from the <b>Build Android APK</b> run on GitHub, then set it up here.
          </p>
        ) : (
          <>
            <div className="rep-row">
              <span>Usage access (screen time)</span>
              <b>{guard?.usageAccess ? "allowed" : "missing"}</b>
            </div>
            <div className="rep-row">
              <span>Draw over other apps</span>
              <b>{guard?.overlay ? "allowed" : "missing"}</b>
            </div>
            <div className="rep-row">
              <span>Guard running</span>
              <b>{guard?.running ? "yes" : "no"}</b>
            </div>
            <div className="row-gap">
              <button className="btn" onClick={() => void openUsageSettings()}>
                Usage access
              </button>
              <button className="btn" onClick={() => void openOverlaySettings()}>
                Draw over apps
              </button>
            </div>
            {guard?.running ? (
              <button className="btn ghost" onClick={() => void stopGuard().then(() => setGuard(null))}>
                Stop guard
              </button>
            ) : (
              <button className="btn primary" onClick={() => void startGuard()}>
                Start guard
              </button>
            )}
            <p className="tiny">
              The guard watches TikTok, Instagram and YouTube, covers them when your minutes are gone, and pauses
              the screen every {settings.breakEvery || "—"} minutes. Both permissions above are required.
            </p>
          </>
        )}
      </section>

      <section className="card">
        <span className="label">Pauses</span>
        <Range
          label="Breathe reminder during a session"
          value={settings.breakEvery}
          min={0}
          max={60}
          step={5}
          suffix={settings.breakEvery === 0 ? "off" : "min"}
          onChange={(breakEvery) => updateSettings({ breakEvery })}
        />
        <p className="tiny">
          Every so often a breathing pause covers the screen for a few seconds. Set it to 0 to switch it off.
        </p>
      </section>

      <section className="card">
        <span className="label">Data</span>
        <p className="note">Everything is stored on this device only. Nothing is uploaded, ever.</p>
        <div className="row-gap">
          <button className="btn" onClick={resetToday}>
            Reset today
          </button>
          {confirmErase ? (
            <button
              className="btn danger"
              onClick={() => {
                eraseEverything();
                setConfirmErase(false);
              }}
            >
              Really erase?
            </button>
          ) : (
            <button className="btn ghost" onClick={() => setConfirmErase(true)}>
              Erase all
            </button>
          )}
        </div>
      </section>

      <section className="card quiet">
        <span className="label">Be honest about one thing</span>
        <p className="note">
          A website cannot block TikTok or Instagram for you, and neither can this app once you leave it. It counts
          your reps, keeps the ledger, and runs the timer — you close the app when the timer ends. That is why it
          works better than a blocker: you are the one enforcing it.
        </p>
      </section>
    </div>
  );
}
