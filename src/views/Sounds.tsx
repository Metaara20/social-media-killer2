import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DangerAction } from "../components/Safety";
import {
  MIN_CLIP_SECONDS,
  analyzeClip,
  clampTrim,
  formatClock,
  listSounds,
  newSoundId,
  putSound,
  removeSound,
  round10,
  soundName,
  type StoredSound,
} from "../lib/sounds";

/**
 * The sound area: short clips from the phone, played, looped and trimmed.
 * Everything stays on the device; nothing is uploaded. Only own recordings
 * or free sounds belong here.
 */
export function SoundsView({ onBack }: { onBack: () => void }) {
  const [sounds, setSounds] = useState<StoredSound[] | null>(null);
  const soundsRef = useRef<StoredSound[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [playing, setPlaying] = useState("");
  const [position, setPosition] = useState(0);
  const [busyImport, setBusyImport] = useState(false);
  const [cutting, setCutting] = useState("");
  const [error, setError] = useState("");
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const urlRef = useRef("");
  const tokenRef = useRef(0);

  const setList = (next: StoredSound[]) => {
    soundsRef.current = next;
    setSounds(next);
  };

  useEffect(() => {
    let alive = true;
    void listSounds()
      .then((list) => {
        if (alive) setList(list);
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

  // Leaving the screen stops the sound and frees the file link.
  useEffect(() => {
    audioRef.current = new Audio();
    return () => {
      tokenRef.current += 1;
      audioRef.current?.pause();
      audioRef.current = null;
      if (urlRef.current) URL.revokeObjectURL(urlRef.current);
      urlRef.current = "";
    };
  }, []);

  // While a clip plays: show the position and stop (or loop) at the trim end.
  useEffect(() => {
    if (!playing) return;
    const sound = soundsRef.current?.find((item) => item.id === playing);
    if (!sound) return;
    const id = window.setInterval(() => {
      const audio = audioRef.current;
      if (!audio) return;
      setPosition(audio.currentTime);
      if (audio.currentTime >= sound.end - 0.02) {
        if (sound.loop) {
          audio.currentTime = sound.start;
        } else {
          audio.pause();
          audio.currentTime = sound.start;
          setPosition(sound.start);
          setPlaying("");
        }
      }
    }, 50);
    return () => window.clearInterval(id);
  }, [playing]);

  const stopPlayback = () => {
    tokenRef.current += 1;
    const audio = audioRef.current;
    if (audio) audio.pause();
    setPlaying("");
  };

  const togglePlay = async (sound: StoredSound) => {
    const audio = audioRef.current;
    if (!audio) return;
    setError("");
    if (playing === sound.id) {
      stopPlayback();
      return;
    }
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
      setPlaying(sound.id);
    } catch (failure) {
      if (token !== tokenRef.current) return;
      setPlaying("");
      setError(failure instanceof Error ? failure.message : "Diese Datei lässt sich nicht abspielen.");
    }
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
        {error && <p className="tiny neg">{error}</p>}

        {sounds === null && <p className="tiny">Wird geladen …</p>}

        {sounds !== null && sounds.length === 0 && (
          <div className="empty-state">
            <b>Noch keine Sounds</b>
            <small>Tippe auf „Sounds hinzufügen“ und wähle eine Ton-Datei vom Handy.</small>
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

      <section className="card quiet">
        <span className="label">Gut zu wissen</span>
        <p className="tiny">
          Nimm nur eigene Aufnahmen oder freie Geräusche. Clips aus fremden Videos oder Songs gehören anderen.
        </p>
        <p className="tiny">
          Beim Hinzufügen wird Stille am Ende gleich abgeschnitten. Mit „Start“ und „Ende“ stellst du den Ausschnitt
          ein. „Wiederholen“ spielt den Ausschnitt so lange, bis du auf Pause tippst.
        </p>
      </section>
    </div>
  );
}
