import { useEffect, useState } from "react";
import { CameraTrainer } from "../components/CameraTrainer";
import { addReps, todayOf, useApp } from "../lib/store";
import { ACTIVITIES, type ActivityId } from "../lib/types";

export function TrainView() {
  const state = useApp();
  const [activityId, setActivityId] = useState<ActivityId>("pushup");
  const [camera, setCamera] = useState(true);
  const [sessionReps, setSessionReps] = useState(0);
  const [flash, setFlash] = useState<{ id: number; text: string } | null>(null);

  const activity = ACTIVITIES.find((item) => item.id === activityId) ?? ACTIVITIES[0];
  const rate = state.settings.perRep[activityId];
  const day = todayOf(state);

  useEffect(() => {
    if (!flash) return;
    const id = setTimeout(() => setFlash(null), 1500);
    return () => clearTimeout(id);
  }, [flash]);

  const pickActivity = (id: ActivityId) => {
    setActivityId(id);
    setSessionReps(0);
  };

  const award = (reps: number) => {
    if (reps <= 0) return;
    addReps(activityId, reps);
    setSessionReps((count) => count + reps);
    setFlash({ id: Date.now(), text: `+${reps * rate} min` });
  };

  const undo = () => {
    if (sessionReps <= 0) return;
    addReps(activityId, -1);
    setSessionReps((count) => Math.max(0, count - 1));
    setFlash(null);
  };

  return (
    <div className="view">
      <header className="page-head">
        <h1 className="page-title">Train</h1>
        <p className="page-sub">Every rep is screen time. No rep, no scroll.</p>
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

      {camera ? (
        <CameraTrainer key={activityId} activity={activity} onRep={award} />
      ) : (
        <section className="card manual-card">
          <button className="tap-rep" onClick={() => award(1)}>
            <span className="tap-plus">+1</span>
            <span className="tap-label">{activity.label.replace(/s$/, "")}</span>
          </button>
          <div className="row-gap">
            <button className="btn" onClick={() => award(5)}>
              +5 reps
            </button>
            <button className="btn ghost" onClick={undo} disabled={sessionReps === 0}>
              Undo
            </button>
          </div>
        </section>
      )}

      <div className="camera-toggle">
        <button className="link-btn" onClick={() => setCamera((on) => !on)}>
          {camera ? "Camera trouble? Count by hand instead" : "Use the camera instead"}
        </button>
      </div>

      <section className="card session-sum">
        <div>
          <span className="label">This session</span>
          <div className="big-inline">
            {sessionReps}
            <span> {activity.plural}</span>
          </div>
        </div>
        <div className="earned-pill" key={flash?.id ?? "idle"}>
          {flash ? flash.text : `+${sessionReps * rate} min`}
        </div>
      </section>

      <section className="card">
        <div className="row-between">
          <span className="label">Today</span>
          <span className="label dim">+{day.earned} min earned</span>
        </div>
        {ACTIVITIES.map((item) => (
          <div className="rep-row" key={item.id}>
            <span>
              <span aria-hidden="true">{item.emoji}</span> {item.label}
            </span>
            <b>{day.reps[item.id]}</b>
          </div>
        ))}
        {sessionReps > 0 && (
          <button className="link-btn" onClick={() => setSessionReps(0)}>
            Reset session counter
          </button>
        )}
      </section>
    </div>
  );
}
