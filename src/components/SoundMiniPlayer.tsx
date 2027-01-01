import { formatClock } from "../lib/sounds";
import { nextTrack, previousTrack, seekTo, stopPlayback, togglePlayback } from "../lib/soundPlayer";
import { useSoundPlayer } from "../lib/useSoundPlayer";

/**
 * Small player for the running sound: title, previous / play-pause / next,
 * stop and a position bar. It shows on the Sounds page and on Home while
 * something is playing.
 */
export function SoundMiniPlayer() {
  const snap = useSoundPlayer();
  if (!snap.active) return null;
  const max = Math.max(snap.startMs + 500, snap.endMs);
  const value = Math.min(Math.max(snap.positionMs, snap.startMs), max);
  const sleepLeft = snap.sleepLeftMs > 0 ? Math.ceil(snap.sleepLeftMs / 60000) : 0;
  return (
    <div className="mini-player" role="region" aria-label="Sound-Player">
      <div className="mini-row">
        <div className="mini-title">
          <b>{snap.name || "Sound"}</b>
          <small>
            {snap.label}
            {snap.count > 1 ? ` · ${Math.min(snap.count, snap.index + 1)}/${snap.count}` : ""}
            {sleepLeft > 0 ? ` · Timer ${sleepLeft} Min` : ""}
          </small>
        </div>
        <div className="mini-controls">
          <button type="button" aria-label="Vorheriger Sound" onClick={() => void previousTrack()}>
            ⏮
          </button>
          <button
            type="button"
            className="mini-play"
            aria-label={snap.playing ? "Pause" : "Abspielen"}
            onClick={() => void togglePlayback()}
          >
            {snap.playing ? "⏸" : "▶"}
          </button>
          <button type="button" aria-label="Nächster Sound" onClick={() => void nextTrack()}>
            ⏭
          </button>
          <button type="button" aria-label="Stopp" onClick={() => void stopPlayback()}>
            ⏹
          </button>
        </div>
      </div>
      <input
        className="mini-seek"
        type="range"
        min={snap.startMs}
        max={max}
        step={250}
        value={value}
        aria-label="Position im Sound"
        onChange={(event) => void seekTo(Number(event.target.value))}
      />
      <div className="mini-times">
        <span>{formatClock(value / 1000)}</span>
        <span>{formatClock(max / 1000)}</span>
      </div>
    </div>
  );
}
