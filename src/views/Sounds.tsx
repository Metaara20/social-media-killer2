import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DangerAction } from "../components/Safety";
import { CollectionsCard } from "./SoundCollections";
import {
  blobToBase64,
  downloadTikTokSound,
  isNativeApp,
  nativeSoundPlay,
  nativeSoundResume,
  nativeSoundStatus,
  nativeSoundStop,
  saveSoundToPhone,
  sharedFileUrl,
  takeSharedMedia,
  type NativeSoundTrack,
} from "../lib/guard";
import {
  MIN_CLIP_SECONDS,
  analyzeClip,
  clampTrim,
  collectionLabel,
  formatClock,
  listSounds,
  newSoundId,
  probeDuration,
  putSound,
  removeSound,
  round10,
  sharedName,
  soundFileName,
  soundName,
  soundType,
  tiktokLink,
  type StoredCollection,
  type StoredSound,
} from "../lib/sounds";

/** What plays right now: one sound, or a collection in its order. */
interface Queue {
  ids: string[];
  index: number;
  /** "Sounds" for a single sound, "Sammlung: Name" for a collection. */
  label: string;
}

/**
 * The sound area: short clips from the phone, played, looped and trimmed.
 * Everything stays on the device; nothing is uploaded. Only own recordings
 * or free sounds belong here.
 */
export function SoundsView({ onBack }: { onBack: () => void }) {
  const native = isNativeApp();
  const [sounds, setSounds] = useState<StoredSound[] | null>(null);
  const soundsRef = useRef<StoredSound[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [queue, setQueueState] = useState<Queue | null>(null);
  const queueRef = useRef<Queue | null>(null);
  /** What to play again when the lock screen says "Play" after a stop. */
  const lastRef = useRef<Queue | null>(null);
  const [position, setPosition] = useState(0);
  const [busyImport, setBusyImport] = useState(false);
  /** What the share side says right now, e.g. while a TikTok sound loads. */
  const [note, setNote] = useState("");
  const [cutting, setCutting] = useState("");
  const [saving, setSaving] = useState("");
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef("");
  const tokenRef = useRef(0);

  const playing = queue ? queue.ids[queue.index] ?? "" : "";

  const setList = (next: StoredSound[]) => {
    soundsRef.current = next;
    setSounds(next);
  };

  const setQueue = (next: Queue | null) => {
    queueRef.current = next;
    setQueueState(next);
  };

  useEffect(() => {
    let alive = true;
    void listSounds()
      .then((list) => {
        if (!alive) return;
        // A shared clip may have landed while the list was loading.
        const current = soundsRef.current ?? [];
        const seen = new Set(current.map((item) => item.id));
        setList([...current, ...list.filter((item) => !seen.has(item.id))].sort((a, b) => b.addedAt - a.addedAt));
      })
      .catch(() => {
        if (alive) {
          setList([]);
          setError("Der Speicher auf dem Handy ist nicht erreichbar.");
        }
      });
    return () => {
      alive = false;
    };
  }, []);

  // Leaving the screen stops the sound and frees the file link. In the
  // Android app the native player also runs while the screen is off; only
  // this screen's unmount stops it.
  useEffect(() => {
    if (!native) audioRef.current = new Audio();
    return () => {
      tokenRef.current += 1;
      if (native) void nativeSoundStop();
      audioRef.current?.pause();
      audioRef.current = null;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = "";
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const stopPlayback = () => {
    tokenRef.current += 1;
    if (native) void nativeSoundStop();
    const audio = audioRef.current;
    const current = queueRef.current;
    const sound = current ? soundsRef.current?.find((item) => item.id === current.ids[current.index]) : undefined;
    if (audio) {
      audio.pause();
      if (sound) audio.currentTime = sound.start;
    }
    setPosition(sound ? sound.start : 0);
    setQueue(null);
  };

  /** Loads the sound at startIndex (skipping missing ones) and plays it. */
  const playFrom = async (ids: string[], startIndex: number, label: string) => {
    let index = Math.max(0, startIndex);
    while (index < ids.length && !soundsRef.current?.some((item) => item.id === ids[index])) index += 1;
    if (index >= ids.length) {
      stopPlayback();
      return;
    }
    const sound = soundsRef.current?.find((item) => item.id === ids[index]);
    if (!sound) return;

    // Android app: hand the queue to the background player. It keeps playing
    // with the screen off and shows the lock screen line and notification.
    if (native) {
      const token = ++tokenRef.current;
      setError("");
      try {
        const queueSounds = ids
          .map((id) => soundsRef.current?.find((item) => item.id === id))
          .filter((item): item is StoredSound => Boolean(item));
        const nativeIndex = Math.max(0, queueSounds.findIndex((item) => item.id === sound.id));
        const tracks: NativeSoundTrack[] = [];
        for (const item of queueSounds) {
          tracks.push({
            id: item.id,
            name: item.name,
            type: item.blob.type || "audio/mpeg",
            data: await blobToBase64(item.blob),
            startMs: Math.round(item.start * 1000),
            endMs: Math.round(item.end * 1000),
          });
          if (token !== tokenRef.current) return;
        }
        const ok = await nativeSoundPlay(
          tracks,
          nativeIndex,
          sound.loop && queueSounds.length === 1,
          label || "Sounds",
        );
        if (token !== tokenRef.current) return;
        if (!ok) throw new Error("Diese Datei lässt sich nicht abspielen.");
        const next: Queue = { ids: queueSounds.map((item) => item.id), index: nativeIndex, label };
        lastRef.current = next;
        setQueue(next);
        setPosition(sound.start);
      } catch (failure) {
        if (token !== tokenRef.current) return;
        queueRef.current = null;
        setQueueState(null);
        setError(failure instanceof Error ? failure.message : "Diese Datei lässt sich nicht abspielen.");
      }
      return;
    }

    const audio = audioRef.current;
    if (!audio) return;
    const token = ++tokenRef.current;
    try {
      audio.pause();
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = URL.createObjectURL(sound.blob);
      audio.src = urlRef.current;
      audio.load();
      await new Promise<void>((resolve, reject) => {
        const onReady = () => {
          audio.removeEventListener("error", onError);
          resolve();
        };
        const onError = () => {
          audio.removeEventListener("loadedmetadata", onReady);
          reject(new Error("Diese Datei lässt sich nicht abspielen."));
        };
        audio.addEventListener("loadedmetadata", onReady);
        audio.addEventListener("error", onError);
      });
      if (token !== tokenRef.current) return;
      audio.currentTime = sound.start;
      setPosition(sound.start);
      await audio.play();
      if (token !== tokenRef.current) return;
      const next: Queue = { ids, index, label };
      lastRef.current = next;
      setQueue(next);
    } catch (failure) {
      if (token !== tokenRef.current) return;
      queueRef.current = null;
      setQueueState(null);
      setError(failure instanceof Error ? failure.message : "Diese Datei lässt sich nicht abspielen.");
    }
  };

  const togglePlay = (sound: StoredSound) => {
    setError("");
    if (playing === sound.id) {
      stopPlayback();
      return;
    }
    void playFrom([sound.id], 0, "Sounds");
  };

  /** One step forward or back inside the running collection. */
  const skip = (delta: number) => {
    const current = queueRef.current;
    if (!current) return;
    const target = current.index + delta;
    if (target < 0) return;
    if (target >= current.ids.length) {
      stopPlayback();
      return;
    }
    void playFrom(current.ids, target, current.label);
  };

  const resume = () => {
    if (native) {
      if (queueRef.current) void nativeSoundResume();
      else {
        const last = lastRef.current;
        if (last) void playFrom(last.ids, last.index, last.label);
      }
      return;
    }
    const audio = audioRef.current;
    if (!audio) return;
    if (queueRef.current) {
      void audio.play().catch(() => undefined);
      return;
    }
    const last = lastRef.current;
    if (last) void playFrom(last.ids, last.index, last.label);
  };

  // The lock screen and Bluetooth buttons call these; a ref keeps them current.
  const actionsRef = useRef({ resume: () => {}, stop: () => {}, next: () => {}, prev: () => {} });
  actionsRef.current = { resume, stop: stopPlayback, next: () => skip(1), prev: () => skip(-1) };

  // Play, pause, next and previous from the lock screen, the shade and Bluetooth.
  // In the Android app the native background player owns the lock screen line.
  useEffect(() => {
    if (native) return;
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const set = (action: MediaSessionAction, handler: MediaSessionActionHandler | null) => {
      try {
        session.setActionHandler(action, handler);
      } catch {
        // this device does not know that button; playing still works
      }
    };
    set("play", () => actionsRef.current.resume());
    set("pause", () => actionsRef.current.stop());
    set("stop", () => {
      actionsRef.current.stop();
      lastRef.current = null;
    });
    set("nexttrack", () => actionsRef.current.next());
    set("previoustrack", () => actionsRef.current.prev());
    return () => {
      for (const action of ["play", "pause", "stop", "nexttrack", "previoustrack"] as MediaSessionAction[]) {
        set(action, null);
      }
    };
  }, []);

  const queueLabel = queue?.label ?? "";

  // The line the lock screen shows for the sound that plays right now.
  useEffect(() => {
    if (native) return;
    if (!("mediaSession" in navigator)) return;
    const session = navigator.mediaSession;
    const sound = playing ? soundsRef.current?.find((item) => item.id === playing) : undefined;
    try {
      if (sound) {
        session.metadata = new MediaMetadata({
          title: sound.name,
          artist: queueLabel || "Sounds",
          album: "Social Media Killer",
        });
        session.playbackState = "playing";
      } else {
        session.metadata = null;
        session.playbackState = "none";
      }
    } catch {
      // the lock screen line is a bonus; playing works without it
    }
  }, [playing, queueLabel]);

  // While a clip plays: show the position and stop (or loop/continue) at the end.
  // Browser only; the Android app asks its background player instead.
  useEffect(() => {
    if (native || !playing) return;
    const id = window.setInterval(() => {
      const audio = audioRef.current;
      const current = queueRef.current;
      if (!audio || !current) return;
      const sound = soundsRef.current?.find((item) => item.id === current.ids[current.index]);
      if (!sound) return;
      setPosition(audio.currentTime);
      if (audio.currentTime < sound.end - 0.02) return;
      if (current.ids.length === 1) {
        // A single sound repeats when "Wiederholen" is on, otherwise it ends.
        if (sound.loop) {
          audio.currentTime = sound.start;
        } else {
          stopPlayback();
        }
      } else if (current.index + 1 < current.ids.length) {
        void playFrom(current.ids, current.index + 1, current.label);
      } else {
        stopPlayback();
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [playing]);

  // Android app: the native player chooses the next sound on its own. Poll
  // it for the position and the current track so the list stays in step.
  useEffect(() => {
    if (!native || !playing) return;
    let alive = true;
    let busy = false;
    const id = window.setInterval(() => {
      if (busy) return;
      busy = true;
      void nativeSoundStatus()
        .then((status) => {
          if (!alive) return;
          const current = queueRef.current;
          if (!current) return;
          if (!status || !status.active) {
            queueRef.current = null;
            setQueueState(null);
            setPosition(0);
            return;
          }
          const nextIndex = Math.min(Math.max(0, status.index), current.ids.length - 1);
          if (nextIndex !== current.index) setQueue({ ...current, index: nextIndex });
          const sound = soundsRef.current?.find((item) => item.id === current.ids[nextIndex]);
          if (sound) setPosition(Math.min(sound.end, Math.max(sound.start, status.positionMs / 1000)));
        })
        .catch(() => undefined)
        .finally(() => {
          busy = false;
        });
    }, 250);
    return () => {
      alive = false;
      window.clearInterval(id);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [native, playing]);

  /** Plays a collection from its first sound; a second tap stops it. */
  const playCollection = (collection: StoredCollection) => {
    setError("");
    const label = collectionLabel(collection.name);
    if (queueRef.current?.label === label) {
      stopPlayback();
      return;
    }
    const known = new Set((soundsRef.current ?? []).map((item) => item.id));
    const ids = collection.soundIds.filter((id) => known.has(id));
    if (ids.length === 0) {
      setError("Diese Sammlung hat noch keine Sounds.");
      return;
    }
    void playFrom(ids, 0, label);
  };

  const patchSound = (id: string, patch: Partial<StoredSound>) => {
    const list = soundsRef.current;
    const sound = list?.find((item) => item.id === id);
    if (!list || !sound) return;
    const next = { ...sound, ...patch };
    setList(list.map((item) => (item.id === id ? next : item)));
    void putSound(next).catch(() => setError("Speichern hat nicht geklappt."));
  };

  const trim = (sound: StoredSound, start: number, end: number) => {
    const safe = clampTrim(start, end, sound.duration);
    patchSound(sound.id, safe);
    const audio = audioRef.current;
    if (audio && playing === sound.id && audio.currentTime > safe.end) audio.currentTime = safe.start;
  };

  const importFiles = async (files: FileList | null) => {
    if (!files || files.length === 0) return;
    setBusyImport(true);
    setError("");
    const failed: string[] = [];
    const added: StoredSound[] = [];
    for (const file of Array.from(files)) {
      try {
        const { duration, end } = await analyzeClip(file);
        const sound: StoredSound = {
          id: newSoundId(),
          name: soundName(file.name),
          blob: file,
          duration,
          start: 0,
          end,
          loop: false,
          addedAt: Date.now(),
        };
        await putSound(sound);
        added.push(sound);
      } catch {
        failed.push(file.name);
      }
    }
    const next = [...added, ...(soundsRef.current ?? [])].sort((a, b) => b.addedAt - a.addedAt);
    setList(next);
    if (failed.length > 0) {
      setError(`Nicht gelesen: ${failed.join(", ")}. Es gehen Ton-Dateien wie MP3, WAV oder M4A.`);
    }
    setBusyImport(false);
  };

  /** Turns a video or sound shared from another app (e.g. TikTok) into a sound. */
  const addShared = async (path: string, fileName: string, text: string) => {
    setBusyImport(true);
    setError("");
    try {
      const response = await fetch(sharedFileUrl(path));
      if (!response.ok) throw new Error("read");
      const blob = await response.blob();
      const type = soundType(blob.type, fileName);
      const file = new File([blob], fileName || "geteilt", { type: type || "application/octet-stream" });
      let duration = 0;
      let end = 0;
      try {
        const clip = await analyzeClip(file);
        duration = clip.duration;
        end = clip.end;
      } catch {
        // A video's audio may not decode here, but the player still knows its length.
        duration = await probeDuration(file);
        end = duration;
      }
      const sound: StoredSound = {
        id: newSoundId(),
        name: sharedName(text, fileName),
        blob: file,
        duration,
        start: 0,
        end,
        loop: false,
        addedAt: Date.now(),
      };
      await putSound(sound);
      setList([sound, ...(soundsRef.current ?? [])].sort((a, b) => b.addedAt - a.addedAt));
      setOpenId(sound.id);
    } catch {
      setError("Der geteilte Clip ließ sich nicht lesen. Es gehen Videos mit Ton (z. B. MP4) und Ton-Dateien.");
    }
    setBusyImport(false);
    setNote("");
  };

  // A clip shared from another app (e.g. TikTok) becomes a sound and shows up here.
  useEffect(() => {
    if (!isNativeApp()) return;
    let alive = true;
    const check = async () => {
      const shared = await takeSharedMedia();
      if (!alive || !shared.kind || shared.kind === "none") return;
      if (shared.kind === "link") {
        const text = (shared.text ?? "").trim();
        if (!tiktokLink(text)) {
          setError("Geteilt wurde nur ein Link. Es gehen TikTok-Links oder Videos und Ton-Dateien.");
          return;
        }
        setNote("Der TikTok-Sound wird geladen …");
        setError("");
        const got = await downloadTikTokSound(text);
        if (!alive) return;
        if (got.kind !== "file" || !got.path) {
          setNote("");
          setError(got.message || "Der TikTok-Sound ließ sich nicht laden.");
          return;
        }
        await addShared(got.path, got.name ?? "", got.text ?? "");
        return;
      }
      if (shared.kind !== "file" || !shared.path) {
        setError(shared.message || "Die geteilte Datei ließ sich nicht lesen.");
        return;
      }
      await addShared(shared.path, shared.name ?? "", shared.text ?? "");
    };
    void check();
    const onVisible = () => {
      if (document.visibilityState === "visible") void check();
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  /** Saves a sound as a file on the phone, e.g. to use it in another app. */
  const saveToPhone = async (sound: StoredSound) => {
    if (saving) return;
    setSaving(sound.id);
    setError("");
    setNote("");
    const type = soundType(sound.blob.type, sound.name);
    const name = soundFileName(sound.name, type);
    const done = await saveSoundToPhone(name, type, sound.blob);
    setSaving("");
    if (done.ok) {
      setNote(isNativeApp() ? `„${name}“ ist jetzt im Ordner „Download/Social Media Killer“.` : `„${name}“ wurde heruntergeladen.`);
    } else {
      setError(done.message || "Speichern hat nicht geklappt.");
    }
  };

  const cutSilence = async (sound: StoredSound) => {
    if (cutting) return;
    setCutting(sound.id);
    setError("");
    try {
      const { end } = await analyzeClip(sound.blob);
      trim(sound, sound.start, end);
    } catch {
      setError("Die Datei ließ sich nicht prüfen.");
    }
    setCutting("");
  };

  const remove = async (id: string) => {
    if (playing === id) stopPlayback();
    try {
      await removeSound(id);
    } catch {
      setError("Löschen hat nicht geklappt.");
      return;
    }
    setList((soundsRef.current ?? []).filter((item) => item.id !== id));
    if (openId === id) setOpenId("");
  };

  return (
    <div className="view sounds-view">
      <button className="back-btn" onClick={onBack}>
        ← Zurück
      </button>
      <header className="page-head">
        <h1 className="page-title">Sounds</h1>
        <p className="page-sub">Kurze Geräusche und Aufnahmen. Alles bleibt auf dem Handy.</p>
      </header>

      <section className="card" aria-label="Sounds">
        <label className={`btn primary sound-add${busyImport ? " busy" : ""}`}>
          {busyImport ? "Wird gelesen …" : "Sounds hinzufügen"}
          <input
            className="sound-file"
            type="file"
            accept="audio/*"
            multiple
            disabled={busyImport}
            onChange={(event) => {
              const files = event.target.files;
              event.target.value = "";
              void importFiles(files);
            }}
          />
        </label>
        {note && <p className="tiny">{note}</p>}
        {error && <p className="tiny neg">{error}</p>}

        {sounds === null && <p className="tiny">Wird geladen …</p>}

        {sounds !== null && sounds.length === 0 && (
          <div className="empty-state">
            <b>Noch keine Sounds</b>
            <small>Tippe auf „Sounds hinzufügen“ und wähle eine Ton-Datei vom Handy, oder teile ein Video (z. B. aus TikTok) an die App.</small>
          </div>
        )}

        {sounds !== null && sounds.length > 0 && (
          <ul className="sound-list">
            {sounds.map((sound) => {
              const open = openId === sound.id;
              const isPlaying = playing === sound.id;
              const startMax = Math.max(0, sound.end - MIN_CLIP_SECONDS);
              const endMin = Math.min(sound.duration, sound.start + MIN_CLIP_SECONDS);
              return (
                <li key={sound.id} className={`sound-row${open ? " open" : ""}`}>
                  <div className="sound-head">
                    <button
                      type="button"
                      className={`sound-play${isPlaying ? " on" : ""}`}
                      aria-label={isPlaying ? `${sound.name} anhalten` : `${sound.name} abspielen`}
                      onClick={() => void togglePlay(sound)}
                    >
                      {isPlaying ? "⏸" : "▶"}
                    </button>
                    <button
                      type="button"
                      className="sound-main"
                      aria-expanded={open}
                      onClick={() => setOpenId(open ? "" : sound.id)}
                    >
                      <b>{sound.name}</b>
                      <small>
                        {isPlaying
                          ? `${formatClock(position)} / ${formatClock(sound.end)}`
                          : `${formatClock(sound.start)} – ${formatClock(sound.end)}`}
                        {sound.loop ? " · Wiederholen" : ""}
                      </small>
                    </button>
                    <span className="sound-go" aria-hidden="true">
                      {open ? "▴" : "▾"}
                    </span>
                  </div>

                  {open && (
                    <div className="sound-editor">
                      <label className="sound-trim">
                        <span className="range-head">
                          <span>Start</span>
                          <b>{formatClock(sound.start)}</b>
                        </span>
                        <input
                          type="range"
                          min={0}
                          max={round10(startMax)}
                          step={0.1}
                          value={sound.start}
                          style={{ "--fill": `${sound.duration > 0 ? (sound.start / sound.duration) * 100 : 0}%` } as CSSProperties}
                          onChange={(event) => trim(sound, Number(event.target.value), sound.end)}
                        />
                      </label>
                      <label className="sound-trim">
                        <span className="range-head">
                          <span>Ende</span>
                          <b>{formatClock(sound.end)}</b>
                        </span>
                        <input
                          type="range"
                          min={round10(endMin)}
                          max={sound.duration}
                          step={0.1}
                          value={sound.end}
                          style={{ "--fill": `${sound.duration > 0 ? (sound.end / sound.duration) * 100 : 0}%` } as CSSProperties}
                          onChange={(event) => trim(sound, sound.start, Number(event.target.value))}
                        />
                      </label>

                      <p className="tiny">
                        Ganze Datei: {formatClock(sound.duration)} · gewählter Ausschnitt:{" "}
                        {formatClock(Math.max(0, sound.end - sound.start))}
                      </p>

                      <label className="toggle-row">
                        <span>Wiederholen (Loop)</span>
                        <input
                          type="checkbox"
                          checked={sound.loop}
                          onChange={(event) => patchSound(sound.id, { loop: event.target.checked })}
                        />
                      </label>

                      <div className="row-gap">
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={cutting === sound.id}
                          onClick={() => void cutSilence(sound)}
                        >
                          {cutting === sound.id ? "Wird geprüft …" : "Stille am Ende abschneiden"}
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          onClick={() => trim(sound, 0, sound.duration)}
                        >
                          Ganzen Clip nehmen
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={saving === sound.id}
                          onClick={() => void saveToPhone(sound)}
                        >
                          {saving === sound.id ? "Wird gespeichert …" : "⬇ Herunterladen"}
                        </button>
                      </div>

                      <DangerAction
                        label="Sound löschen"
                        question={`„${sound.name}“ wirklich löschen? Die Datei ist dann nur noch auf dem Handy weg, wenn du sie dort auch löschst.`}
                        confirm="Ja, Sound löschen"
                        onConfirm={() => void remove(sound.id)}
                      />
                    </div>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      <CollectionsCard sounds={sounds} playingLabel={queueLabel} onPlay={playCollection} />

      <section className="card quiet">
        <span className="label">Gut zu wissen</span>
        <p className="tiny">
          Nimm nur eigene Aufnahmen oder freie Geräusche. Clips aus fremden Videos oder Songs gehören anderen.
        </p>
        <p className="tiny">
          Beim Hinzufügen wird Stille am Ende gleich abgeschnitten. Mit „Start“ und „Ende“ stellst du den Ausschnitt
          ein. „Wiederholen“ spielt einen einzelnen Sound so lange, bis du auf Pause tippst. In einer Sammlung läuft
          jeder Sound einmal, einer nach dem anderen.
        </p>
        <p className="tiny">
          Teilst du ein Video oder einen TikTok-Link an die App, wird der Sound daraus auf dem Handy gespeichert. Bei einem
          TikTok-Link nimmt die App die Version ohne TikTok-Zeichen und behält nur den Ton. Dafür geht der Link an den
          Dienst tikwm.com. Danach geht der Sound auch ohne Internet.
        </p>
        <p className="tiny">
          Mit „Herunterladen“ kommt ein Sound als Datei in den Ordner „Download“ auf dem Handy. Dort kannst du ihn auch
          in anderen Apps nutzen.
        </p>
        <p className="tiny">
          Beim Abspielen kannst du auch über den Sperrbildschirm und Bluetooth-Kopfhörer pausieren und weiterblättern.
        </p>
        <p className="tiny">
          In der Android-App läuft ein Sound weiter, wenn der Bildschirm aus ist oder du eine andere App öffnest. In der
          Benachrichtigung kannst du pausieren, weiterblättern oder stoppen. Tippst du in der App auf „Zurück“, endet
          der Sound.
        </p>
      </section>
    </div>
  );
}
