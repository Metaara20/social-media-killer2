import { useEffect, useRef, useState } from "react";
import { CameraTrainer } from "../components/CameraTrainer";
import { CountUp } from "../components/CountUp";
import { ACTIVITIES, type ActivityId } from "../lib/types";
import { addReps, getState, todayOf, updateSettings, useApp } from "../lib/store";
import {
  configureGuard,
  guardDebug,
  isNativeApp,
  openLastBlockedApp,
  refreshGuard,
  startGuard,
} from "../lib/guard";
import { creditNote, repsFor, splitLines, splitTraining } from "../lib/accountView";
import { ManualTrain } from "../components/ManualTrain";

const ACTIVITY_KEY = "smk.lastActivity";

function readActivity(): ActivityId {
  try {
    const saved = localStorage.getItem(ACTIVITY_KEY);
    if (saved === "squat" || saved === "pullup" || saved === "pushup") return saved;
  } catch {
    // private mode: start with push-ups
  }
  return "pushup";
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

interface GuardAccount {
  debt: number;
  debtStart: number;
  left: number;
  bonus: number;
  running: boolean;
}

/**
 * Training is either the full-screen camera or a plain card. The camera takes
 * over the whole screen — no tabs, no header — because you are on the floor,
 * two metres away, and only the number matters.
 */
export function TrainView({ autoStart = 0, onDone }: { autoStart?: number; onDone?: () => void }) {
  const state = useApp();
  const [activityId, setActivityId] = useState<ActivityId>(readActivity);
  const [mode, setMode] = useState<"camera" | "manual">("camera");
  const [camera, setCamera] = useState(false);
  const [ended, setEnded] = useState(false);
  const [sessionReps, setSessionReps] = useState(0);
  const [lastBlocked, setLastBlocked] = useState("");
  const [account, setAccount] = useState<GuardAccount | null>(null);
  const [debtAtStart, setDebtAtStart] = useState(0);
  const [guardError, setGuardError] = useState(false);
  const expected = useRef(0);

  const activity = ACTIVITIES.find((item) => item.id === activityId) ?? ACTIVITIES[0];
  const rate = state.settings.perRep[activityId];
  // In the Android app the camera counts; the hidden "+1" stays off unless it
  // was unlocked in the settings. In a browser there is no camera guard, so
  // the preview keeps its counter.
  const manual = !isNativeApp() || state.settings.manualCount;
  const day = todayOf(state);
  const earned = sessionReps * rate;
  const split = splitTraining(sessionReps, rate, debtAtStart);
  const free = split.debtLeft === 0 && (account?.left ?? 0) > 0;
  const repsToFree = account ? repsFor(account.debt, rate) : split.repsLeft;

  const readAccount = (data: Awaited<ReturnType<typeof guardDebug>>) => {
    if (!data) return null;
    const next: GuardAccount = {
      debt: data.debtLeft,
      debtStart: data.debtStart,
      left: data.totalLeft,
      bonus: data.bonus,
      running: data.running,
    };
    setAccount(next);
    if (data.lastBlockedLabel) setLastBlocked(data.lastBlockedLabel);
    return next;
  };

  useEffect(() => {
    if (!isNativeApp()) return;
    let alive = true;
    void guardDebug().then((data) => {
      if (!alive) return;
      const next = readAccount(data);
      if (next) setDebtAtStart((current) => (sessionReps === 0 ? next.debt : current));
    });
    return () => {
      alive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [ended]);

  // "Trainieren" on the lock screen lands straight in the camera.
  useEffect(() => {
    if (autoStart <= 0) return;
    void beginSession();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [autoStart]);

  const beginSession = async () => {
    let debt = account?.debt ?? 0;
    if (isNativeApp()) {
      const next = readAccount(await guardDebug());
      if (next) debt = next.debt;
    }
    setDebtAtStart(debt);
    setSessionReps(0);
    setEnded(false);
    setCamera(true);
  };

  const pickActivity = (id: ActivityId) => {
    if (id === activityId) return;
    setActivityId(id);
    setSessionReps(0);
    setDebtAtStart(account?.debt ?? 0);
    try {
      localStorage.setItem(ACTIVITY_KEY, id);
    } catch {
      // private mode: the choice just won't survive a reload
    }
  };

  /**
   * Push the new earned total to the guard and wait up to three seconds until
   * its status really reports it. If it never does, the guard is not reachable
   * and the screen says so instead of silently losing reps.
   */
  const pushGuard = async (expectedBonus: number) => {
    expected.current = expectedBonus;
    setGuardError(false);
    await configureGuard(state.settings, expectedBonus);
    await refreshGuard();
    const deadline = Date.now() + 3000;
    let data = await guardDebug();
    while (
      Date.now() < deadline &&
      (!data || !data.running || data.bonus < expectedBonus)
    ) {
      await sleep(300);
      data = await guardDebug();
    }
    if (!data || !data.running || data.bonus < expectedBonus) {
      setGuardError(true);
      return;
    }
    // A newer repetition is already on its way; its answer is the current one.
    if (expected.current !== expectedBonus) return;
    readAccount(data);
  };

  const award = (reps: number) => {
    if (reps <= 0) return;
    const before = todayOf(getState()).earned;
    addReps(activityId, reps);
    setSessionReps((count) => count + reps);
    if (isNativeApp()) void pushGuard(before + reps * rate);
  };

  const undo = () => {
    if (sessionReps <= 0) return;
    const before = todayOf(getState()).earned;
    addReps(activityId, -1);
    setSessionReps((count) => Math.max(0, count - 1));
    if (isNativeApp()) void pushGuard(Math.max(0, before - rate));
  };

  const restartGuard = async () => {
    await startGuard();
    await pushGuard(expected.current || todayOf(getState()).earned);
  };

  if (camera) {
    return (
      <CameraTrainer
        activity={activity}
        rate={rate}
        depth={state.settings.pushupDepth}
        onDepth={(pushupDepth) => updateSettings({ pushupDepth })}
        onRep={award}
        leftNow={account?.left ?? null}
        debtNow={account?.debt ?? null}
        debtStart={account?.debtStart ?? debtAtStart}
        repsToFree={repsToFree}
        guardError={guardError}
        onRestartGuard={() => void restartGuard()}
        onPick={pickActivity}
        onEnd={() => {
          setCamera(false);
          setEnded(true);
        }}
      />
    );
  }

  const restartButton = guardError ? (
    <div className="banner danger">
      <b>Guard nicht erreichbar – Dienst neu starten</b>
      <span>Die Wiederholungen liegen in der App, kommen aber nicht im Wächter an.</span>
      <button className="btn danger" onClick={() => void restartGuard()}>
        Dienst neu starten
      </button>
    </div>
  ) : null;

  if (ended) {
    return (
      <div className="train-full train-end">
        <div className="train-end-inner">
          <span className="train-end-kicker">Gut gemacht!</span>
          <div className="train-end-plus">
            +<CountUp value={split.earned} duration={900} from={0} /> Min
          </div>
          <p className="train-end-sub">
            {sessionReps} {sessionReps === 1 ? "Wiederholung" : "Wiederholungen"} = {split.earned} Min verdient
          </p>
          <p className="train-end-sub">{creditNote(split.earned, debtAtStart, split.debtLeft)}</p>

          <div className="train-split">
            {splitLines(split).map((line) => (
              <p className={split.debtLeft > 0 && line.startsWith("noch") ? "neg" : undefined} key={line}>
                {line.startsWith("noch") ? line : `– ${line}`}
              </p>
            ))}
          </div>

          {restartButton}

          <div className="train-end-actions">
            {free && lastBlocked && (
              <button
                className="btn primary"
                onClick={() => {
                  void refreshGuard();
                  void openLastBlockedApp();
                }}
              >
                Zurück zu {lastBlocked}
              </button>
            )}
            <button
              className={`btn ${free && lastBlocked ? "ghost" : "primary"}`}
              onClick={() => {
                setEnded(false);
                setSessionReps(0);
                onDone?.();
              }}
            >
              Fertig
            </button>
          </div>
        </div>
      </div>
    );
  }

  return (
    <div className="view">
      <header className="page-head">
        <h1 className="page-title">Training</h1>
        <p className="page-sub">Jede Wiederholung ist Bildschirmzeit.</p>
      </header>

      <div className="segment manual-segment" role="tablist" aria-label="Trainingsart">
        <button
          type="button"
          role="tab"
          aria-selected={mode === "camera"}
          className={`segment-btn ${mode === "camera" ? "active" : ""}`}
          onClick={() => setMode("camera")}
        >
          Kamera
        </button>
        <button
          type="button"
          role="tab"
          aria-selected={mode === "manual"}
          className={`segment-btn ${mode === "manual" ? "active" : ""}`}
          onClick={() => setMode("manual")}
        >
          Manuell
        </button>
      </div>

      {mode === "manual" ? (
        <ManualTrain />
      ) : (
        <>
      <div className="chips">
        {ACTIVITIES.map((item) => (
          <button
            key={item.id}
            className={`chip ${item.id === activityId ? "active" : ""}`}
            onClick={() => pickActivity(item.id)}
          >
            <span aria-hidden="true">{item.emoji}</span> {item.label}
          </button>
        ))}
      </div>

      {account && account.debt > 0 && (
        <section className="card locked">
          <span className="label">Schulden</span>
          <p className="locked-title">Noch {account.debt} Min</p>
          <p className="note">{repsToFree} Liegestütze bis du wieder frei bist.</p>
        </section>
      )}
      {account && account.debt === 0 && (
        <section className="card">
          <span className="label">Konto</span>
          <p className="locked-title">Noch {account.left} Min</p>
          <p className="note">Jede Wiederholung gibt dir {rate} Min dazu.</p>
        </section>
      )}

      {restartButton}

      <section className="card">
        <p className="note">{activity.frameHint}</p>
        <button className="btn primary" onClick={() => void beginSession()}>
          Kamera starten
        </button>
        <p className="tiny">Eine Wiederholung = {rate} Min. Bildschirm bleibt an.</p>
      </section>

      <section className="card">
        <div className="row-between">
          <span className="label">Diese Einheit</span>
          <span className="label dim">+{earned} Min</span>
        </div>
        <div className="big-inline">
          {sessionReps}
          <span> {activity.plural}</span>
        </div>
        {manual ? (
          <div className="row-gap">
            <button className="btn" onClick={() => award(1)}>
              +1 zählen
            </button>
            <button className="btn ghost" onClick={undo} disabled={sessionReps === 0}>
              Rückgängig
            </button>
          </div>
        ) : (
          <p className="tiny">
            Gezählt wird über die Kamera. Manuelles Zählen lässt sich in den Einstellungen unter Training
            freischalten.
          </p>
        )}
      </section>

      <section className="card">
        <div className="row-between">
          <span className="label">Heute</span>
          <span className="label dim">+{day.earned} Min</span>
        </div>
        {ACTIVITIES.map((item) => (
          <div className="rep-row" key={item.id}>
            <span>
              <span aria-hidden="true">{item.emoji}</span> {item.label}
            </span>
            <b>{day.reps[item.id]}</b>
          </div>
        ))}
      </section>
        </>
      )}
    </div>
  );
}
