import { useEffect, useState } from "react";
import { CameraTrainer } from "../components/CameraTrainer";
import { ACTIVITIES, type ActivityId } from "../lib/types";
import { addReps, todayOf, updateSettings, useApp } from "../lib/store";
import { guardDebug, isNativeApp, openLastBlockedApp, refreshGuard } from "../lib/guard";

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

/**
 * Training is either the full-screen camera or a plain card. The camera takes
 * over the whole screen — no tabs, no header — because you are on the floor,
 * two metres away, and only the number matters.
 */
export function TrainView({ autoStart = 0, onDone }: { autoStart?: number; onDone?: () => void }) {
  const state = useApp();
  const [activityId, setActivityId] = useState<ActivityId>(readActivity);
  const [camera, setCamera] = useState(false);
  const [ended, setEnded] = useState(false);
  const [sessionReps, setSessionReps] = useState(0);
  const [lastBlocked, setLastBlocked] = useState("");
  const [liveLeft, setLiveLeft] = useState<number | null>(null);

  const activity = ACTIVITIES.find((item) => item.id === activityId) ?? ACTIVITIES[0];
  const rate = state.settings.perRep[activityId];
  const day = todayOf(state);
  const earned = sessionReps * rate;

  // "Trainieren" on the lock screen lands straight in the camera.
  useEffect(() => {
    if (autoStart > 0) {
      setEnded(false);
      setSessionReps(0);
      setCamera(true);
    }
  }, [autoStart]);

  useEffect(() => {
    if (!isNativeApp()) return;
    let alive = true;
    void guardDebug().then((data) => {
      if (!alive || !data) return;
      if (data.lastBlockedLabel) setLastBlocked(data.lastBlockedLabel);
      setLiveLeft(data.totalLeft);
    });
    return () => {
      alive = false;
    };
  }, [ended]);

  const pickActivity = (id: ActivityId) => {
    if (id === activityId) return;
    setActivityId(id);
    setSessionReps(0);
    try {
      localStorage.setItem(ACTIVITY_KEY, id);
    } catch {
      // private mode: the choice just won't survive a reload
    }
  };

  /** Show the new balance at once, without waiting for the next guard tick. */
  const syncGuard = async () => {
    await refreshGuard();
    const data = await guardDebug();
    if (data) setLiveLeft(data.totalLeft);
  };

  const award = (reps: number) => {
    if (reps <= 0) return;
    addReps(activityId, reps);
    setSessionReps((count) => count + reps);
    if (isNativeApp()) void syncGuard();
  };

  const undo = () => {
    if (sessionReps <= 0) return;
    addReps(activityId, -1);
    setSessionReps((count) => Math.max(0, count - 1));
  };

  if (camera) {
    return (
      <CameraTrainer
        activity={activity}
        rate={rate}
        depth={state.settings.pushupDepth}
        onDepth={(pushupDepth) => updateSettings({ pushupDepth })}
        onRep={award}
        leftNow={liveLeft}
        onPick={pickActivity}
        onEnd={() => {
          setCamera(false);
          setEnded(true);
        }}
      />
    );
  }

  if (ended) {
    return (
      <div className="train-full train-end">
        <div className="train-end-inner">
          <span className="train-end-kicker">
            {activity.emoji} {sessionReps} {sessionReps === 1 ? "Wiederholung" : "Wiederholungen"}
          </span>
          <div className="train-end-plus">+{earned} Min</div>
          <p className="train-end-sub">verdient</p>
          <div className="train-end-actions">
            {lastBlocked && (
              <button
                className="btn primary"
                onClick={() => {
                  void syncGuard();
                  void openLastBlockedApp();
                }}
              >
                Zurück zu {lastBlocked}
              </button>
            )}
            <button
              className={`btn ${lastBlocked ? "ghost" : "primary"}`}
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

      <section className="card">
        <p className="note">{activity.frameHint}</p>
        <button
          className="btn primary"
          onClick={() => {
            setSessionReps(0);
            setCamera(true);
          }}
        >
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
        <div className="row-gap">
          <button className="btn" onClick={() => award(1)}>
            +1 zählen
          </button>
            <button className="btn ghost" onClick={undo} disabled={sessionReps === 0}>
            Rückgängig
          </button>
        </div>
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
    </div>
  );
}
