import { useState } from "react";
import { DangerAction } from "../../components/Safety";
import { Range } from "../../components/Range";
import { makeBackup, readBackup } from "../../lib/backup";
import { dayKey, eraseEverything, replaceState, resetToday, useApp } from "../../lib/store";
import type { AppState } from "../../lib/types";
import { Block, Row, useSettingsCtx } from "./parts";

/** Backup, resets and the numbers behind the weekly review. */
export function DatenSection() {
  const state = useApp();
  const { settings } = state;
  const { change } = useSettingsCtx();
  const [backupNote, setBackupNote] = useState("");
  const [pendingBackup, setPendingBackup] = useState<AppState | null>(null);

  const exportBackup = () => {
    try {
      const blob = new Blob([makeBackup(state)], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const link = document.createElement("a");
      link.href = url;
      link.download = `social-media-killer-${dayKey()}.json`;
      link.click();
      URL.revokeObjectURL(url);
      setBackupNote("Sicherung gespeichert.");
    } catch {
      setBackupNote("Die Sicherung konnte nicht gespeichert werden.");
    }
  };

  const pickBackup = (file: File) => {
    void file
      .text()
      .then((text) => {
        const result = readBackup(text);
        if (!result.ok) {
          setPendingBackup(null);
          setBackupNote(result.error);
          return;
        }
        setPendingBackup(result.state);
        setBackupNote("Sicherung gelesen. Mit „Ersetzen“ übernehmen.");
      })
      .catch(() => setBackupNote("Die Datei konnte nicht gelesen werden."));
  };

  return (
    <>
      <Block label="Sicherung" ids={["backup"]}>
        <Row id="backup" hideTitle hideDesc={false}>
          <p className="tiny">Kein Google-Token, nichts vom Wächter-Konto. Alles liegt nur auf diesem Gerät.</p>
          <div className="backup-row">
            <button className="btn ghost" onClick={exportBackup}>
              Sicherung speichern
            </button>
            <label className="btn ghost backup-pick">
              Sicherung laden
              <input
                type="file"
                accept="application/json,.json"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) pickBackup(file);
                  event.target.value = "";
                }}
              />
            </label>
          </div>
          {backupNote && <p className="tiny">{backupNote}</p>}
          {pendingBackup && (
            <DangerAction
              label="Sicherung ersetzen"
              question="Alle Daten auf diesem Gerät werden durch die Sicherung ersetzt. Fortfahren?"
              confirm="Ja, ersetzen"
              onConfirm={() => {
                replaceState(pendingBackup);
                setPendingBackup(null);
                setBackupNote("Sicherung eingelesen.");
              }}
            />
          )}
        </Row>
      </Block>

      <Block label="Zurücksetzen" ids={["resetToday", "eraseAll"]} className="danger-card">
        <Row id="resetToday">
          <DangerAction
            label="Heute zurücksetzen"
            question="Willst du wirklich den heutigen Tag löschen?"
            confirm="Ja, heute löschen"
            onConfirm={resetToday}
          />
        </Row>
        <Row id="eraseAll">
          <DangerAction
            label="Alles löschen"
            question="Willst du wirklich alles löschen? Training und Statistik sind dann weg."
            confirm="Ja, alles löschen"
            onConfirm={eraseEverything}
          />
        </Row>
      </Block>

      <Block label="Wochenbilanz" ids={["baselineMinutes", "episodeMinutes"]}>
        <Row id="baselineMinutes">
          <Range
            label=""
            value={settings.baselineMinutes}
            min={60}
            max={360}
            step={1}
            suffix="Min/Tag"
            onChange={(baselineMinutes) => change({ baselineMinutes })}
          />
        </Row>
        <Row id="episodeMinutes">
          <Range
            label=""
            value={settings.episodeMinutes}
            min={15}
            max={90}
            step={5}
            suffix="Min"
            onChange={(episodeMinutes) => change({ episodeMinutes })}
          />
          <p className="tiny">
            Daraus wird „Diese Woche 6 Std. weniger als dein Schnitt“ und „= 4 Folgen deiner Serie“.
          </p>
        </Row>
      </Block>
    </>
  );
}
