import { useEffect, useMemo, useRef, useState } from "react";
import { createPortal } from "react-dom";
import { searchAll, type SearchSources } from "../lib/globalSearch";

/**
 * The one search field: local, instant, grouped. It looks through settings,
 * exercises, words, tasks and sounds. Picking a result leaves the search.
 */
export function GlobalSearch({
  open,
  onClose,
  sources,
  onSetting,
  onExercise,
  onWord,
  onTask,
  onSound,
}: {
  open: boolean;
  onClose: () => void;
  sources: SearchSources;
  onSetting: (id: string) => void;
  onExercise: (id: string) => void;
  onWord: (id: string) => void;
  onTask: (id: string) => void;
  onSound: (id: string) => void;
}) {
  const [query, setQuery] = useState("");
  const inputRef = useRef<HTMLInputElement | null>(null);

  const close = () => {
    setQuery("");
    onClose();
  };

  useEffect(() => {
    if (!open) return;
    const id = window.setTimeout(() => inputRef.current?.focus(), 30);
    const onKey = (event: KeyboardEvent) => {
      if (event.key === "Escape") close();
    };
    document.addEventListener("keydown", onKey);
    return () => {
      window.clearTimeout(id);
      document.removeEventListener("keydown", onKey);
    };
  }, [open, onClose]);

  const results = useMemo(() => searchAll(query, sources), [query, sources]);

  if (!open) return null;

  const pick = (id: string) => {
    setQuery("");
    const [kind, ...rest] = id.split(":");
    const value = rest.join(":");
    if (kind === "setting") onSetting(value);
    else if (kind === "exercise") onExercise(value);
    else if (kind === "word") onWord(value);
    else if (kind === "task") onTask(value);
    else if (kind === "sound") onSound(value);
  };

  return createPortal(
    <div className="search-backdrop" role="presentation" onClick={close}>
      <section
        className="search-panel"
        role="dialog"
        aria-modal="true"
        aria-label="Suche"
        onClick={(event) => event.stopPropagation()}
      >
        <div className="search-head">
          <input
            ref={inputRef}
            className="search-input"
            type="search"
            value={query}
            placeholder="Suchen: Einstellung, Übung, Wort, Aufgabe, Sound"
            aria-label="Suchen"
            autoComplete="off"
            onChange={(event) => setQuery(event.target.value)}
          />
          <button type="button" className="btn tertiary search-close" onClick={close}>
            Schließen
          </button>
        </div>

        {query.trim() === "" ? (
          <p className="tiny search-hint">
            Suche in Einstellungen, Übungen, Vokabeln, Aufgaben und Sounds. Alles bleibt auf dem Gerät.
          </p>
        ) : results.length === 0 ? (
          <p className="note search-empty">Nichts gefunden.</p>
        ) : (
          <div className="search-results">
            {results.map((group) => (
              <div className="search-group" key={group.id}>
                <span className="section-label">{group.label}</span>
                {group.items.map((item) => (
                  <button
                    key={item.id}
                    type="button"
                    className="search-row"
                    onClick={() => pick(item.id)}
                  >
                    <span className="search-row-text">
                      <b>{item.title}</b>
                      {item.sub && <small>{item.sub}</small>}
                    </span>
                    <span className="menu-go" aria-hidden="true">
                      ›
                    </span>
                  </button>
                ))}
              </div>
            ))}
          </div>
        )}
      </section>
    </div>,
    document.body,
  );
}
