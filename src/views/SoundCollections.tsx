import { useEffect, useRef, useState, type FormEvent } from "react";
import { DangerAction } from "../components/Safety";
import {
  cleanIds,
  collectionLabel,
  collectionName,
  listCollections,
  moveItem,
  newSoundId,
  putCollection,
  removeCollection,
  type StoredCollection,
  type StoredSound,
} from "../lib/sounds";

/**
 * Collections (playlists): sounds in a chosen order. The list lives next to
 * the sounds on the phone; nothing leaves it.
 */
export function CollectionsCard({
  sounds,
  playingLabel,
  onPlay,
}: {
  sounds: StoredSound[] | null;
  /** The label of what plays right now, so the right row shows Pause. */
  playingLabel: string;
  onPlay: (collection: StoredCollection) => void;
}) {
  const [collections, setCollections] = useState<StoredCollection[] | null>(null);
  const collectionsRef = useRef<StoredCollection[] | null>(null);
  const [openId, setOpenId] = useState("");
  const [creating, setCreating] = useState(false);
  const [name, setName] = useState("");
  const [pick, setPick] = useState<Record<string, string>>({});
  const [error, setError] = useState("");

  const setList = (next: StoredCollection[]) => {
    collectionsRef.current = next;
    setCollections(next);
  };

  useEffect(() => {
    let alive = true;
    void listCollections()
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

  const known = new Set((sounds ?? []).map((item) => item.id));
  const nameOf = (id: string) => sounds?.find((item) => item.id === id)?.name ?? "";
  const idsOf = (collection: StoredCollection) => cleanIds(collection.soundIds, known);

  const save = (collection: StoredCollection) => {
    const list = collectionsRef.current ?? [];
    const exists = list.some((item) => item.id === collection.id);
    setList(exists ? list.map((item) => (item.id === collection.id ? collection : item)) : [...list, collection]);
    void putCollection(collection).catch(() => setError("Speichern hat nicht geklappt."));
  };

  const create = (event: FormEvent) => {
    event.preventDefault();
    const clean = collectionName(name);
    if (!clean) {
      setError("Gib der Sammlung einen Namen.");
      return;
    }
    setError("");
    const collection: StoredCollection = { id: newSoundId(), name: clean, soundIds: [], addedAt: Date.now() };
    save(collection);
    setOpenId(collection.id);
    setName("");
    setCreating(false);
  };

  const addSound = (collection: StoredCollection, soundId: string) => {
    if (!soundId) return;
    const ids = idsOf(collection);
    if (ids.includes(soundId)) return;
    save({ ...collection, soundIds: [...ids, soundId] });
  };

  const takeOut = (collection: StoredCollection, soundId: string) => {
    save({ ...collection, soundIds: idsOf(collection).filter((id) => id !== soundId) });
  };

  const move = (collection: StoredCollection, index: number, delta: number) => {
    save({ ...collection, soundIds: moveItem(idsOf(collection), index, delta) });
  };

  const destroy = async (collection: StoredCollection) => {
    try {
      await removeCollection(collection.id);
    } catch {
      setError("Löschen hat nicht geklappt.");
      return;
    }
    setList((collectionsRef.current ?? []).filter((item) => item.id !== collection.id));
    if (openId === collection.id) setOpenId("");
  };

  return (
    <section className="card" aria-label="Sammlungen">
      <div className="row-between">
        <span className="label">Sammlungen</span>
        {!creating && (
          <button
            type="button"
            className="btn ghost sound-coll-new"
            onClick={() => {
              setCreating(true);
              setError("");
            }}
          >
            Neue Sammlung
          </button>
        )}
      </div>

      {creating && (
        <form className="sound-coll-form" onSubmit={create}>
          <input
            className="sound-coll-input"
            type="text"
            value={name}
            maxLength={40}
            placeholder="Name der Sammlung"
            aria-label="Name der Sammlung"
            autoFocus
            onChange={(event) => {
              setName(event.target.value);
              setError("");
            }}
          />
          <div className="row-gap">
            <button type="submit" className="btn primary" disabled={!collectionName(name)}>
              Anlegen
            </button>
            <button
              type="button"
              className="btn ghost"
              onClick={() => {
                setCreating(false);
                setName("");
                setError("");
              }}
            >
              Abbrechen
            </button>
          </div>
        </form>
      )}

      {error && <p className="tiny neg">{error}</p>}
      {collections === null && <p className="tiny">Wird geladen …</p>}

      {collections !== null && collections.length === 0 && !creating && (
        <p className="tiny">
          Noch keine Sammlung. Lege eine an und stelle mehrere Sounds hintereinander.
        </p>
      )}

      {collections !== null && collections.length > 0 && (
        <ul className="sound-list">
          {collections.map((collection) => {
            const ids = idsOf(collection);
            const open = openId === collection.id;
            const label = collectionLabel(collection.name);
            const isPlaying = playingLabel === label;
            const left = (sounds ?? []).filter((item) => !ids.includes(item.id));
            return (
              <li key={collection.id} className={`sound-row${open ? " open" : ""}`}>
                <div className="sound-head">
                  <button
                    type="button"
                    className={`sound-play${isPlaying ? " on" : ""}`}
                    aria-label={isPlaying ? `${collection.name} anhalten` : `${collection.name} abspielen`}
                    onClick={() => onPlay(collection)}
                  >
                    {isPlaying ? "⏸" : "▶"}
                  </button>
                  <button
                    type="button"
                    className="sound-main"
                    aria-expanded={open}
                    onClick={() => setOpenId(open ? "" : collection.id)}
                  >
                    <b>{collection.name}</b>
                    <small>
                      {ids.length === 1 ? "1 Sound" : `${ids.length} Sounds`}
                      {isPlaying ? " · läuft" : ""}
                    </small>
                  </button>
                  <span className="sound-go" aria-hidden="true">
                    {open ? "▴" : "▾"}
                  </span>
                </div>

                {open && (
                  <div className="sound-editor">
                    {ids.length === 0 && <p className="tiny">Noch keine Sounds in dieser Sammlung.</p>}

                    {ids.length > 0 && (
                      <ol className="sound-coll-tracks">
                        {ids.map((id, index) => (
                          <li key={id} className="sound-coll-track">
                            <span className="sound-coll-no">{index + 1}</span>
                            <b>{nameOf(id)}</b>
                            <button
                              type="button"
                              className="sound-coll-step"
                              aria-label={`${nameOf(id)} nach oben`}
                              disabled={index === 0}
                              onClick={() => move(collection, index, -1)}
                            >
                              ↑
                            </button>
                            <button
                              type="button"
                              className="sound-coll-step"
                              aria-label={`${nameOf(id)} nach unten`}
                              disabled={index === ids.length - 1}
                              onClick={() => move(collection, index, 1)}
                            >
                              ↓
                            </button>
                            <button
                              type="button"
                              className="sound-coll-step"
                              aria-label={`${nameOf(id)} herausnehmen`}
                              onClick={() => takeOut(collection, id)}
                            >
                              ×
                            </button>
                          </li>
                        ))}
                      </ol>
                    )}

                    {sounds !== null && left.length > 0 && (
                      <div className="sound-coll-add">
                        <select
                          className="sound-coll-select"
                          aria-label="Sound wählen"
                          value={pick[collection.id] ?? ""}
                          onChange={(event) => setPick({ ...pick, [collection.id]: event.target.value })}
                        >
                          <option value="">Sound wählen …</option>
                          {left.map((item) => (
                            <option key={item.id} value={item.id}>
                              {item.name}
                            </option>
                          ))}
                        </select>
                        <button
                          type="button"
                          className="btn ghost"
                          disabled={!pick[collection.id]}
                          onClick={() => {
                            addSound(collection, pick[collection.id] ?? "");
                            setPick({ ...pick, [collection.id]: "" });
                          }}
                        >
                          Hinzufügen
                        </button>
                      </div>
                    )}

                    {sounds !== null && left.length === 0 && ids.length === 0 && (
                      <p className="tiny">Lege zuerst oben unter „Sounds“ welche hinzu.</p>
                    )}
                    {sounds !== null && left.length === 0 && ids.length > 0 && (
                      <p className="tiny">Alle deine Sounds sind in dieser Sammlung.</p>
                    )}

                    <DangerAction
                      label="Sammlung löschen"
                      question={`„${collection.name}“ wirklich löschen? Die Sounds selbst bleiben auf dem Handy.`}
                      confirm="Ja, Sammlung löschen"
                      onConfirm={() => void destroy(collection)}
                    />
                  </div>
                )}
              </li>
            );
          })}
        </ul>
      )}
    </section>
  );
}
