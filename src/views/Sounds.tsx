import { useEffect, useRef, useState, type CSSProperties } from "react";
import { DangerAction } from "../components/Safety";
import { SoundMiniPlayer } from "../components/SoundMiniPlayer";
import { CollectionsCard } from "./SoundCollections";
import {
  downloadTikTokSound,
  isNativeApp,
  nativeSoundNotificationPermission,
  requestNativeSoundNotificationPermission,
  saveSoundToPhone,
  shareSoundToPhone,
  sharedFileUrl,
  takeSharedMedia,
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
  shareBlobInBrowser,
  sharedName,
  soundFileName,
  soundName,
  soundType,
  tiktokLink,
  type RepeatMode,
  type StoredCollection,
  type StoredSound,
} from "../lib/sounds";
import {
  playQueue,
  setRepeatOption,
  setShuffleOption,
  setSleepOption,
  stopPlayback,
  togglePlayback,
} from "../lib/soundPlayer";
import { useSoundPlayer } from "../lib/useSoundPlayer";
import { updateSettings, useApp } from "../lib/store";

/**
 * The sound area: short clips from the phone, played, looped and trimmed.
 * Everything stays on the device; nothing is uploaded. Only own recordings
 * or free sounds belong here.
 */
export function SoundsView({ onBack }: { onBack: () => void }) {
  const native = isNativeApp();
  const state = useApp();
  const settings = state.settings;
  const snap = useSoundPlayer();
  const [sounds, setSounds] = useState<StoredSound[] | null>(null);
  const soundsRef = useRef<StoredSound[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [busyImport, setBusyImport] = useState(false);
  /** What the share side says right now, e.g. while a TikTok sound loads. */
  const [note, setNote] = useState("");
  const [cutting, setCutting] = useState("");
  const [saving, setSaving] = useState("");
  const [sharing, setSharing] = useState("");
  const [error, setError] = useState("");
  /** After saving: "Gespeichert in Downloads" with a "Teilen" action. */
  const [saved, setSaved] = useState<{ soundId: string; name: string } | null>(null);
  const notifAsked = useRef(false);

  const playing = snap.active ? snap.id : "";

  const setList = (next: StoredSound[]) => {
    soundsRef.current = next;
    setSounds(next);
  };

  useEffect(() => {
    let alive = true;
    void listSounds()
      .then((list) => {
        if (!alive) return;
        // A shared clip may have landed while the list was loading.
        const current = soundsRef.current ?? [];
        const seen = new Set(current.map((item) => item.id));
        setList(
          [...current, ...list.filter((item) => !seen.has(item.id))].sort((a, b) => b.addedAt - a.addedAt),
        );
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

  /**
   * Android 13+: ask once at the first play, with one calm line first.
   * Without the permission the sound still plays, only without notification.
   */
  const ensureNotificationPermission = async () => {
    if (!native || notifAsked.current) return;
    notifAsked.current = true;
    try {
      if (await nativeSoundNotificationPermission()) return;
      setNote(
        "Für die Steuerung in der Benachrichtigung fragt Android jetzt nach der Erlaubnis. Du kannst sie ablehnen – der Sound läuft trotzdem.",
      );
      await new Promise((resolve) => window.setTimeout(resolve, 700));
      await requestNativeSoundNotificationPermission();
    } finally {
      setNote("");
    }
  };

  const startPlayback = async (list: StoredSound[], startId: string, queueLabel: string) => {
    setError("");
    await ensureNotificationPermission();
    const ok = await playQueue(list, startId, queueLabel);
    if (!ok) setError("Diese Datei lässt sich nicht abspielen.");
  };

  const toggleSound = (sound: StoredSound) => {
    setError("");
    if (snap.active && snap.id === sound.id) {
      void togglePlayback();
      return;
    }
    void startPlayback([sound], sound.id, "Sounds");
  };

  /** Plays a collection from its first sound; a second tap stops it. */
  const playCollection = (collection: StoredCollection) => {
    setError("");
    const label = collectionLabel(collection.name);
    if (snap.active && snap.label === label) {
      void stopPlayback();
      return;
    }
    const known = new Set((soundsRef.current ?? []).map((item) => item.id));
    const ids = collection.soundIds.filter((id) => known.has(id));
    const list = ids
      .map((id) => soundsRef.current?.find((item) => item.id === id))
      .filter((item): item is StoredSound => Boolean(item));
    if (list.length === 0) {
      setError("Diese Sammlung hat noch keine Sounds.");
      return;
    }
    void startPlayback(list, list[0].id, label);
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
    setSaved(null);
    const type = soundType(sound.blob.type, sound.name);
    const name = soundFileName(sound.name, type);
    const done = await saveSoundToPhone(name, type, sound.blob);
    setSaving("");
    if (done.ok) {
      setSaved({ soundId: sound.id, name });
    } else {
      setError(done.message || "Speichern hat nicht geklappt.");
    }
  };

  const shareSound = async (sound: StoredSound) => {
    if (sharing) return;
    setSharing(sound.id);
    setError("");
    setNote("");
    const type = soundType(sound.blob.type, sound.name);
    const name = soundFileName(sound.name, type);
    if (isNativeApp()) {
      const done = await shareSoundToPhone(name, type, sound.blob);
      if (!done.ok) setError(done.message || "Teilen hat nicht geklappt.");
    } else {
      const outcome = await shareBlobInBrowser(name, type, sound.blob);
      if (outcome === "downloaded") setNote(`„${name}“ wurde heruntergeladen.`);
      else if (outcome === "failed") setError("Teilen hat nicht geklappt.");
    }
    setSharing("");
  };

  const shareSaved = async () => {
    if (!saved) return;
    const sound = (soundsRef.current ?? []).find((item) => item.id === saved.soundId);
    if (!sound) {
      setError("Der Sound ist nicht mehr da. Speichere ihn noch einmal.");
      return;
    }
    await shareSound(sound);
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
    if (playing === id) void stopPlayback();
    try {
      await removeSound(id);
    } catch {
      setError("Löschen hat nicht geklappt.");
      return;
    }
    setList((soundsRef.current ?? []).filter((item) => item.id !== id));
    if (openId === id) setOpenId("");
    if (saved?.soundId === id) setSaved(null);
  };

  const queueLabel = snap.active ? snap.label : "";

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
        {saved && (
          <p className="tiny saved-note" role="status">
            {isNativeApp() ? "Gespeichert in Downloads" : "Gespeichert"}{" "}
            <button type="button" className="link-btn saved-share" onClick={() => void shareSaved()}>
              Teilen
            </button>
          </p>
        )}

        {sounds === null && <p className="tiny">Wird geladen …</p>}

        {sounds !== null && sounds.length === 0 && (
          <div className="empty-state">
            <b>Noch keine Sounds</b>
            <small>
              Tippe auf „Sounds hinzufügen“ und wähle eine Ton-Datei vom Handy, oder teile ein Video (z. B. aus TikTok)
              an die App.
            </small>
          </div>
        )}

        {sounds !== null && sounds.length > 0 && (
          <ul className="sound-list">
            {sounds.map((sound) => {
              const open = openId === sound.id;
              const current = playing === sound.id;
              const startMax = Math.max(0, sound.end - MIN_CLIP_SECONDS);
              const endMin = Math.min(sound.duration, sound.start + MIN_CLIP_SECONDS);
              return (
                <li key={sound.id} className={`sound-row${open ? " open" : ""}`}>
                  <div className="sound-head">
                    <button
                      type="button"
                      className={`sound-play${current && snap.playing ? " on" : ""}`}
                      aria-label={
                        current && snap.playing ? `${sound.name} anhalten` : `${sound.name} abspielen`
                      }
                      onClick={() => toggleSound(sound)}
                    >
                      {current && snap.playing ? "⏸" : "▶"}
                    </button>
                    <button
                      type="button"
                      className="sound-main"
                      aria-expanded={open}
                      onClick={() => setOpenId(open ? "" : sound.id)}
                    >
                      <b>{sound.name}</b>
                      <small>
                        {current
                          ? `${formatClock(snap.positionMs / 1000)} / ${formatClock(sound.end)}`
                          : `${formatClock(sound.start)} – ${formatClock(sound.end)}`}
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

                      <div className="row-gap sound-save-row">
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={saving === sound.id}
                          onClick={() => void saveToPhone(sound)}
                        >
                          {saving === sound.id ? "Wird gespeichert …" : "⬇ Als Datei speichern"}
                        </button>
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={sharing === sound.id}
                          onClick={() => void shareSound(sound)}
                        >
                          {sharing === sound.id ? "Wird geteilt …" : "Teilen"}
                        </button>
                      </div>
                      <p className="tiny sound-share-help">
                        Für SoundCloud: in der SoundCloud-App auf Hochladen tippen, die Datei aus Downloads wählen und
                        „Privat“ einstellen.
                      </p>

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

      <section className="card sound-options" aria-label="Wiedergabe">
        <span className="label">Wiedergabe</span>
        <div className="sound-opt-row">
          <span>Wiederholen</span>
          <div className="sound-chip-row">
            {(["off", "one", "all"] as RepeatMode[]).map((mode) => (
              <button
                key={mode}
                type="button"
                className={`sound-chip${snap.repeat === mode ? " on" : ""}`}
                aria-pressed={snap.repeat === mode}
                onClick={() => void setRepeatOption(mode)}
              >
                {mode === "off" ? "Aus" : mode === "one" ? "Einer" : "Alle"}
              </button>
            ))}
          </div>
        </div>
        <div className="sound-opt-row">
          <span>Zufall (Shuffle)</span>
          <button
            type="button"
            className={`sound-chip${snap.shuffle ? " on" : ""}`}
            aria-pressed={snap.shuffle}
            onClick={() => void setShuffleOption(!snap.shuffle)}
          >
            {snap.shuffle ? "An" : "Aus"}
          </button>
        </div>
        <div className="sound-opt-row">
          <span>Sleep-Timer</span>
          <div className="sound-chip-row">
            {[0, 15, 30, 60].map((minutes) => (
              <button
                key={minutes}
                type="button"
                className={`sound-chip${snap.sleepMinutes === minutes ? " on" : ""}`}
                aria-pressed={snap.sleepMinutes === minutes}
                onClick={() => setSleepOption(minutes)}
              >
                {minutes === 0 ? "Aus" : `${minutes} Min`}
              </button>
            ))}
          </div>
        </div>
        <p className="tiny">
          {snap.sleepEndsAt > 0 && snap.sleepLeftMs > 0
            ? `Sleep-Timer endet in ${Math.max(1, Math.ceil(snap.sleepLeftMs / 60000))} Min.`
            : snap.sleepMinutes > 0
              ? `Sleep-Timer: ${snap.sleepMinutes} Min beim nächsten Abspielen.`
              : "Sleep-Timer ist aus."}
        </p>
        <label className="toggle-row">
          <span>Im Hintergrund weiterspielen</span>
          <input
            type="checkbox"
            checked={settings.soundsBackground !== false}
            onChange={(event) => updateSettings({ soundsBackground: event.target.checked })}
          />
        </label>
        <p className="tiny">
          An: Ein Sound läuft weiter, wenn du die App verlässt oder der Bildschirm aus geht. In der Benachrichtigung
          kannst du pausieren, weiterblättern oder mit „Stopp“ beenden. Aus: Der Sound stoppt, sobald die App in den
          Hintergrund geht.
        </p>
      </section>

      <CollectionsCard sounds={sounds} playingLabel={queueLabel} onPlay={playCollection} />

      <section className="card quiet">
        <span className="label">Gut zu wissen</span>
        <p className="tiny">
          Nimm nur eigene Aufnahmen oder freie Geräusche. Clips aus fremden Videos oder Songs gehören anderen.
        </p>
        <p className="tiny">
          Beim Hinzufügen wird Stille am Ende gleich abgeschnitten. Mit „Start“ und „Ende“ stellst du den Ausschnitt
          ein. In der Wiedergabe wählst du Wiederholen (Einer oder Alle) und Zufall. Der Sleep-Timer stoppt den Sound
          nach 15, 30 oder 60 Minuten.
        </p>
        <p className="tiny">
          Teilst du ein Video oder einen TikTok-Link an die App, wird der Sound daraus auf dem Handy gespeichert. Bei
          einem TikTok-Link nimmt die App die Version ohne TikTok-Zeichen und behält nur den Ton. Dafür geht der Link an
          den Dienst tikwm.com. Danach geht der Sound auch ohne Internet.
        </p>
        <p className="tiny">
          Mit „Als Datei speichern“ kommt ein Sound als Datei in den Ordner „Download“ auf dem Handy. Mit „Teilen“
          öffnet sich das Teilen-Menü von Android. Danach steht dort „Gespeichert in Downloads“ mit einem
          „Teilen“-Knopf.
        </p>
        <p className="tiny">
          Beim Abspielen kannst du auch über den Sperrbildschirm und Bluetooth-Kopfhörer pausieren und weiterblättern.
        </p>
      </section>

      <SoundMiniPlayer />
    </div>
  );
}
