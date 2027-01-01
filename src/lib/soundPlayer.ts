import {
  blobToBase64,
  isNativeApp,
  nativeSoundNext,
  nativeSoundPause,
  nativeSoundPlay,
  nativeSoundPrevious,
  nativeSoundResume,
  nativeSoundSeek,
  nativeSoundSetRepeat,
  nativeSoundStatus,
  nativeSoundStop,
  type NativeSoundTrack,
} from "./guard";
import {
  loadSoundOptions,
  nextTrackIndex,
  normalizeSleepMinutes,
  playOrder,
  previousTrackIndex,
  saveSoundOptions,
  sleepMinutesLeft,
  sleepRemainingMs,
  sleepTimerMs,
  type RepeatMode,
  type SoundPlayerOptions,
  type StoredSound,
} from "./sounds";

const native = isNativeApp();

export interface PlayerSnapshot {
  /** A queue is loaded: playing or paused. */
  active: boolean;
  playing: boolean;
  paused: boolean;
  id: string;
  name: string;
  label: string;
  index: number;
  count: number;
  /** Position in the file, in milliseconds. */
  positionMs: number;
  /** Trim start and end of the running sound, in milliseconds. */
  startMs: number;
  endMs: number;
  repeat: RepeatMode;
  shuffle: boolean;
  sleepMinutes: number;
  sleepEndsAt: number;
  sleepLeftMs: number;
  backgroundEnabled: boolean;
}

let queue: StoredSound[] = [];
let index = 0;
let label = "Sounds";
let active = false;
let playing = false;
let paused = false;
let positionMs = 0;
let options: SoundPlayerOptions = loadSoundOptions();
let sleepEndsAt = 0;
let backgroundEnabled = true;
let audio: HTMLAudioElement | null = null;
let audioUrl = "";
let ticker = 0;
let statusBusy = false;
let playToken = 0;
const listeners = new Set<() => void>();

function snapshot(): PlayerSnapshot {
  const current = queue[index];
  return {
    active,
    playing,
    paused,
    id: current?.id ?? "",
    name: current?.name ?? "",
    label,
    index,
    count: queue.length,
    positionMs,
    startMs: current ? Math.round(current.start * 1000) : 0,
    endMs: current ? Math.round(current.end * 1000) : 0,
    repeat: options.repeat,
    shuffle: options.shuffle,
    sleepMinutes: options.sleepMinutes,
    sleepEndsAt,
    sleepLeftMs: sleepRemainingMs(sleepEndsAt),
    backgroundEnabled,
  };
}

export function getPlayerSnapshot(): PlayerSnapshot {
  return snapshot();
}

export function subscribePlayer(listener: () => void): () => void {
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
  };
}

function syncTicker(): void {
  if (typeof window === "undefined") return;
  if (active && !ticker) {
    ticker = window.setInterval(tick, 250);
  } else if (!active && ticker) {
    window.clearInterval(ticker);
    ticker = 0;
  }
}

function notify(): void {
  syncTicker();
  for (const listener of [...listeners]) {
    try {
      listener();
    } catch {
      // a broken listener must not stop the player
    }
  }
}

function tick(): void {
  if (!active) return;
  if (sleepEndsAt > 0 && Date.now() >= sleepEndsAt) {
    sleepEndsAt = 0;
    void stopPlayback();
    return;
  }
  if (native) {
    if (statusBusy) return;
    statusBusy = true;
    void nativeSoundStatus()
      .then((status) => {
        statusBusy = false;
        if (!active) return;
        if (!status || !status.active) {
          active = false;
          playing = false;
          paused = false;
          queue = [];
          index = 0;
          positionMs = 0;
          sleepEndsAt = 0;
          notify();
          return;
        }
        if (status.index >= 0 && status.index < queue.length) index = status.index;
        positionMs = status.positionMs;
        paused = status.paused;
        playing = !status.paused;
        notify();
      })
      .catch(() => {
        statusBusy = false;
      });
    return;
  }
  const current = queue[index];
  if (!audio || !current) return;
  positionMs = Math.round(audio.currentTime * 1000);
  if (positionMs >= current.end * 1000 - 30 && !audio.paused) {
    handleWebEnd();
    return;
  }
  notify();
}

function ensureAudio(): HTMLAudioElement {
  if (!audio) audio = new Audio();
  return audio;
}

async function startWeb(nextIndex: number): Promise<void> {
  const el = ensureAudio();
  const track = queue[nextIndex];
  if (!track) {
    await stopPlayback();
    return;
  }
  const token = ++playToken;
  try {
    el.pause();
    if (audioUrl) URL.revokeObjectURL(audioUrl);
    audioUrl = URL.createObjectURL(track.blob);
    el.src = audioUrl;
    el.load();
    await new Promise<void>((resolve, reject) => {
      const onReady = () => {
        el.removeEventListener("error", onError);
        resolve();
      };
      const onError = () => {
        el.removeEventListener("loadedmetadata", onReady);
        reject(new Error("Diese Datei lässt sich nicht abspielen."));
      };
      el.addEventListener("loadedmetadata", onReady);
      el.addEventListener("error", onError);
    });
    if (token !== playToken) return;
    el.currentTime = track.start;
    index = nextIndex;
    positionMs = Math.round(track.start * 1000);
    await el.play();
    if (token !== playToken) return;
    playing = true;
    paused = false;
    active = true;
    notify();
  } catch {
    if (token === playToken) await stopPlayback();
  }
}

function handleWebEnd(): void {
  const el = audio;
  const track = queue[index];
  if (!el || !track) return;
  if (options.repeat === "one") {
    try {
      el.currentTime = track.start;
      void el.play().catch(() => undefined);
    } catch {
      // the audio element is gone
    }
    positionMs = Math.round(track.start * 1000);
    notify();
    return;
  }
  const next = nextTrackIndex(index, queue.length, options.repeat);
  if (next < 0) {
    void stopPlayback();
    return;
  }
  if (next === index) {
    // Repeat all with a single sound: start the same track again.
    try {
      el.currentTime = track.start;
      void el.play().catch(() => undefined);
    } catch {
      // the audio element is gone
    }
    positionMs = Math.round(track.start * 1000);
    notify();
    return;
  }
  void startWeb(next);
}

/** Starts a sound or a collection; shuffle is applied to the order. */
export async function playQueue(sounds: StoredSound[], startId: string, queueLabel: string): Promise<boolean> {
  const valid = (sounds ?? []).filter((sound) => Boolean(sound && sound.blob));
  if (valid.length === 0) return false;
  const ids = valid.map((sound) => sound.id);
  const firstId = ids.includes(startId) ? startId : ids[0];
  const orderedIds = playOrder(ids, { shuffle: options.shuffle, firstId });
  const byId = new Map(valid.map((sound) => [sound.id, sound]));
  const nextQueue = orderedIds.map((id) => byId.get(id)).filter((sound): sound is StoredSound => Boolean(sound));
  if (nextQueue.length === 0) return false;
  const startIndex = Math.max(0, nextQueue.findIndex((sound) => sound.id === firstId));
  const token = ++playToken;

  queue = nextQueue;
  label = queueLabel || "Sounds";
  index = startIndex;
  active = true;
  playing = true;
  paused = false;
  positionMs = Math.round(nextQueue[startIndex].start * 1000);
  if (options.sleepMinutes > 0 && sleepEndsAt === 0) {
    sleepEndsAt = Date.now() + sleepTimerMs(options.sleepMinutes);
  }

  if (!native) {
    notify();
    await startWeb(startIndex);
    return active;
  }

  try {
    const tracks: NativeSoundTrack[] = [];
    for (const item of nextQueue) {
      const data = await blobToBase64(item.blob);
      if (token !== playToken) return false;
      tracks.push({
        id: item.id,
        name: item.name,
        type: item.blob.type || "audio/mpeg",
        data,
        startMs: Math.round(item.start * 1000),
        endMs: Math.round(item.end * 1000),
      });
    }
    const ok = await nativeSoundPlay(tracks, startIndex, options.repeat === "one", label, options.repeat);
    if (token !== playToken) return false;
    if (!ok) {
      active = false;
      playing = false;
      queue = [];
      index = 0;
      positionMs = 0;
      notify();
      return false;
    }
    notify();
    return true;
  } catch {
    if (token === playToken) {
      active = false;
      playing = false;
      queue = [];
      notify();
    }
    return false;
  }
}

export async function pausePlayback(): Promise<void> {
  if (!active || paused) return;
  if (native) await nativeSoundPause();
  else audio?.pause();
  paused = true;
  playing = false;
  notify();
}

export async function resumePlayback(): Promise<void> {
  if (!active || !paused) return;
  if (native) {
    await nativeSoundResume();
  } else if (audio) {
    try {
      await audio.play();
    } catch {
      return;
    }
  }
  paused = false;
  playing = true;
  notify();
}

export async function togglePlayback(): Promise<void> {
  if (!active) return;
  if (playing && !paused) await pausePlayback();
  else await resumePlayback();
}

export async function stopPlayback(): Promise<void> {
  playToken += 1;
  if (native) {
    await nativeSoundStop();
  } else {
    audio?.pause();
    if (audioUrl) {
      URL.revokeObjectURL(audioUrl);
      audioUrl = "";
    }
    if (audio) audio.removeAttribute("src");
  }
  active = false;
  playing = false;
  paused = false;
  queue = [];
  index = 0;
  positionMs = 0;
  sleepEndsAt = 0;
  label = "Sounds";
  notify();
}

export async function nextTrack(): Promise<void> {
  if (!active || queue.length === 0) return;
  if (native) {
    await nativeSoundNext();
    return;
  }
  const next = nextTrackIndex(index, queue.length, options.repeat === "one" ? "off" : options.repeat);
  if (next < 0) {
    await stopPlayback();
    return;
  }
  await startWeb(next);
}

export async function previousTrack(): Promise<void> {
  if (!active || queue.length === 0) return;
  if (native) {
    await nativeSoundPrevious();
    return;
  }
  const prev = previousTrackIndex(index, queue.length, options.repeat);
  if (prev === index) {
    const track = queue[index];
    if (audio && track) {
      try {
        audio.currentTime = track.start;
      } catch {
        // audio not ready
      }
    }
    positionMs = track ? Math.round(track.start * 1000) : 0;
    notify();
    return;
  }
  await startWeb(prev);
}

export async function seekTo(positionMsValue: number): Promise<void> {
  if (!active || queue.length === 0) return;
  const track = queue[index];
  if (!track) return;
  const min = Math.round(track.start * 1000);
  const max = Math.max(min, Math.round(track.end * 1000));
  const target = Math.min(Math.max(min, Math.round(positionMsValue)), max);
  positionMs = target;
  if (native) {
    await nativeSoundSeek(target);
  } else if (audio) {
    try {
      audio.currentTime = target / 1000;
    } catch {
      // audio not ready
    }
  }
  notify();
}

export async function setRepeatOption(mode: RepeatMode): Promise<void> {
  options = saveSoundOptions({ ...options, repeat: mode });
  if (native && active) await nativeSoundSetRepeat(mode);
  notify();
}

export async function setShuffleOption(on: boolean): Promise<void> {
  options = saveSoundOptions({ ...options, shuffle: on });
  if (active && queue.length > 1) {
    const current = queue[index];
    if (current) {
      const ids = queue.map((sound) => sound.id);
      const orderedIds = playOrder(ids, { shuffle: on, firstId: current.id });
      const byId = new Map(queue.map((sound) => [sound.id, sound]));
      const nextQueue = orderedIds
        .map((id) => byId.get(id))
        .filter((sound): sound is StoredSound => Boolean(sound));
      if (native) {
        const keepPosition = positionMs;
        const wasPlaying = playing && !paused;
        const ok = await playQueue(nextQueue, current.id, label);
        if (ok) {
          if (keepPosition > 0) {
            await nativeSoundSeek(keepPosition);
            positionMs = keepPosition;
          }
          if (!wasPlaying) await pausePlayback();
        }
      } else {
        queue = nextQueue;
        index = 0;
        notify();
      }
      return;
    }
  }
  notify();
}

export function setSleepOption(minutes: number): void {
  const clean = normalizeSleepMinutes(minutes);
  options = saveSoundOptions({ ...options, sleepMinutes: clean });
  sleepEndsAt = active && clean > 0 ? Date.now() + sleepTimerMs(clean) : 0;
  notify();
}

/** Minutes left on the running sleep timer, 0 when none runs. */
export function sleepLeftMinutes(): number {
  return sleepMinutesLeft(sleepEndsAt);
}

/** "Im Hintergrund weiterspielen": off stops playback when the app hides. */
export function setBackgroundEnabled(enabled: boolean): void {
  const next = enabled !== false;
  if (next === backgroundEnabled) return;
  backgroundEnabled = next;
  notify();
}

if (typeof document !== "undefined") {
  document.addEventListener("visibilitychange", () => {
    if (document.visibilityState === "hidden" && !backgroundEnabled && active) {
      void stopPlayback();
    }
  });
}
