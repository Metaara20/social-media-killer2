import { useState } from "react";
import { ReadyCheck } from "../components/ReadyCheck";
import { isNativeApp } from "../lib/guard";

const BUILD =
  typeof __APP_BUILD__ === "string" ? new Date(__APP_BUILD__).toLocaleString("de-DE") : "unbekannt";

/**
 * "Mehr": everything that is not needed every day, in one quiet list.
 * Statistik, Sounds, To-Do, Einstellungen, Hilfe/Start-Check and About.
 */
export function MoreView({
  onStats,
  onSounds,
  onTasks,
  onSettings,
}: {
  onStats: () => void;
  onSounds: () => void;
  onTasks: () => void;
  onSettings: () => void;
}) {
  const [help, setHelp] = useState(false);
  const [about, setAbout] = useState(false);

  return (
    <div className="view more-view">
      <header className="page-head">
        <h1 className="page-title">Mehr</h1>
        <p className="page-sub">Alles, was du nicht jeden Tag brauchst.</p>
      </header>

      <nav className="settings-menu" aria-label="Mehr">
        <button className="menu-row" type="button" onClick={onStats}>
          <span className="menu-ico" aria-hidden="true">
            📊
          </span>
          <span className="menu-text">
            <b>Statistik</b>
            <small>Woche, Tage, Apps und Serie</small>
          </span>
          <span className="menu-go" aria-hidden="true">
            ›
          </span>
        </button>

        <button className="menu-row" type="button" onClick={onSounds}>
          <span className="menu-ico" aria-hidden="true">
            🎵
          </span>
          <span className="menu-text">
            <b>Sounds</b>
            <small>Eigene Töne, Sammlungen, Teilen aus anderen Apps</small>
          </span>
          <span className="menu-go" aria-hidden="true">
            ›
          </span>
        </button>

        <button className="menu-row" type="button" onClick={onTasks}>
          <span className="menu-ico" aria-hidden="true">
            ✅
          </span>
          <span className="menu-text">
            <b>To-Do</b>
            <small>Alle Aufgaben aus dem Daily Plan</small>
          </span>
          <span className="menu-go" aria-hidden="true">
            ›
          </span>
        </button>

        <button className="menu-row" type="button" onClick={onSettings}>
          <span className="menu-ico" aria-hidden="true">
            ⚙️
          </span>
          <span className="menu-text">
            <b>Einstellungen</b>
            <small>Limits, Pausen, Lernen, Startseite</small>
          </span>
          <span className="menu-go" aria-hidden="true">
            ›
          </span>
        </button>

        <button
          className="menu-row"
          type="button"
          aria-expanded={help}
          onClick={() => setHelp((value) => !value)}
        >
          <span className="menu-ico" aria-hidden="true">
            🩺
          </span>
          <span className="menu-text">
            <b>Hilfe / Start-Check</b>
            <small>Ist der Wächter vollständig aktiv?</small>
          </span>
          <span className="menu-go" aria-hidden="true">
            {help ? "–" : "›"}
          </span>
        </button>

        <button
          className="menu-row"
          type="button"
          aria-expanded={about}
          onClick={() => setAbout((value) => !value)}
        >
          <span className="menu-ico" aria-hidden="true">
            ℹ️
          </span>
          <span className="menu-text">
            <b>Über / Version</b>
            <small>Social Media Killer{isNativeApp() ? " · Android-App" : " · Website"}</small>
          </span>
          <span className="menu-go" aria-hidden="true">
            {about ? "–" : "›"}
          </span>
        </button>
      </nav>

      {help && (
        <div className="more-panel">
          <ReadyCheck variant="page" />
        </div>
      )}

      {about && (
        <div className="more-panel">
          <section className="card" aria-label="Über diese App">
            <span className="label">Über</span>
            <p className="note">
              Social Media Killer zählt deine Zeit in ausgewählten Apps. Du bezahlst sie mit Training, Lernen oder
              Aufgaben.
            </p>
            <p className="tiny">Version 1.0.0</p>
            <p className="tiny">Stand: {BUILD}</p>
            <p className="tiny">Alles bleibt auf diesem Gerät. Nichts wird hochgeladen.</p>
          </section>
        </div>
      )}
    </div>
  );
}
