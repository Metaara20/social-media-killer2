import { useEffect, useRef, useState } from "react";
import { DangerAction } from "./Safety";
import { NumberPad } from "./NumberPad";
import { addManualEntry, removeManualEntry, todayOf, updateSettings, useApp } from "../lib/store";
import { manualMinutes, nextPresetId } from "../lib/manual";
import { timeShort } from "../lib/format";
import { tapFeedback } from "../lib/haptics";
import type { ManualPreset, ManualUnit } from "../lib/types";

/**
 * The manual training counter. Everything it books goes through the same
 * `day.earned` as the camera, so the guard's account stays the only one.
 */
export function ManualTrain() {
  const state = useApp();
  const day = todayOf(state);
  const presets = state.settings.manualPresets;
  const cap = state.settings.manualMaxMinutes;
  const entries = day.manual ?? [];
  const used = manualMinutes(entries, cap);
  const [presetId, setPresetId] = useState(() => presets[0]?.id ?? "");
  const [amount, setAmount] = useState("");
  const [flash, setFlash] = useState("");
  const [undo, setUndo] = useState<{ id: string; minutes: number } | null>(null);
  const [edit, setEdit] = useState(false);
  const timer = useRef<number | null>(null);

  const active = presets.find((preset) => preset.id === presetId) ?? presets[0] ?? null;

  useEffect(() => {
    if (active && active.id !== presetId) setPresetId(active.id);
  }, [active, presetId]);

  useEffect(
    () => () => {
      if (timer.current) window.clearTimeout(timer.current);
    },
    [],
  );

  const number = Math.max(0, Math.min(10000, Math.round(Number(amount) || 0)));

  const submit = () => {
    if (!active || number <= 0) return;
    const result = addManualEntry(active.id, number);
    if (!result) return;
    tapFeedback(12);
    setAmount("");
    setFlash(`+${result.minutes} Min`);
    window.setTimeout(() => setFlash(""), 1400);
    setUndo({ id: result.entry.id, minutes: result.minutes });
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(() => setUndo(null), 3000);
  };

  const undoNow = () => {
    if (!undo) return;
    removeManualEntry(undo.id);
    setUndo(null);
    setFlash("");
  };

  const removeLater = (id: string) => {
    const delta = removeManualEntry(id);
    if (delta > 0) setFlash(`−${delta} Min`);
  };

  const savePresets = (next: ManualPreset[]) => updateSettings({ manualPresets: next });

  const patchPreset = (id: string, patch: Partial<ManualPreset>) =>
    savePresets(presets.map((preset) => (preset.id === id ? { ...preset, ...patch } : preset)));

  return (
    <div className="manual-panel">
      <section className="card">
        <div className="row-between">
          <span className="label">Manuell eintragen</span>
          <span className="label dim">
            {used} / {cap} Min heute
          </span>
        </div>
        <div className="chips manual-chips">
          {presets.map((preset) => (
            <button
              key={preset.id}
              className={`chip ${active?.id === preset.id ? "active" : ""}`}
              onClick={() => setPresetId(preset.id)}
            >
              {preset.name}
            </button>
          ))}
        </div>
        {active ? (
          <>
            <div className="manual-amount" aria-live="polite" aria-label="Anzahl">
              {amount || "0"}
            </div>
            <NumberPad
              onKey={(digit) => setAmount((value) => `${value || ""}${digit}`.replace(/^0+(?=\d)/, "").slice(0, 5))}
              onBackspace={() => setAmount((value) => value.slice(0, -1))}
              onOk={submit}
              okDisabled={number <= 0}
            />
            <p className="tiny">
              {active.unit === "minutes" ? "Trainingsminuten" : "Wiederholungen"} · {active.rate} = 1
              Bildschirmminute
            </p>
            <button className="btn primary" disabled={number <= 0} onClick={submit}>
              Eintragen
            </button>
          </>
        ) : (
          <p className="note">Keine Übungen. Lege unten eine neue an.</p>
        )}
        {flash && (
          <p className="manual-flash" role="status">
            {flash}
          </p>
        )}
        {undo && (
          <button className="btn ghost manual-undo" onClick={undoNow}>
            Rückgängig · {undo.minutes} Min
          </button>
        )}
      </section>

      <section className="card">
        <div className="row-between">
          <span className="label">Heute manuell</span>
          <span className="label dim">{entries.length} Einträge</span>
        </div>
        {entries.length === 0 ? (
          <p className="note">Noch nichts eingetragen. Wähle oben eine Übung und trage deine Wiederholungen ein.</p>
        ) : (
          [...entries].reverse().map((entry) => (
            <div className="manual-row" key={entry.id}>
              <span className="manual-row-text">
                {entry.name} · {entry.amount} {entry.unit === "minutes" ? "Min" : "Wdh."} · +{entry.minutes} Min ·{" "}
                {timeShort(entry.at)}
              </span>
              <DangerAction
                label="Entfernen"
                question="Diesen Eintrag entfernen? Die Minuten werden vom Konto abgezogen."
                confirm="Entfernen"
                onConfirm={() => removeLater(entry.id)}
              />
            </div>
          ))
        )}
      </section>

      <section className="card">
        <div className="row-between">
          <span className="label">Meine Übungen</span>
          <button className="link-btn" onClick={() => setEdit((on) => !on)}>
            {edit ? "Fertig" : "Bearbeiten"}
          </button>
        </div>
        {edit && (
          <>
            {presets.map((preset) => (
              <div className="manual-preset" key={preset.id}>
                <input
                  className="manual-name"
                  value={preset.name}
                  maxLength={28}
                  aria-label="Name der Übung"
                  onChange={(event) => patchPreset(preset.id, { name: event.target.value })}
                />
                <select
                  value={preset.unit}
                  aria-label="Einheit"
                  onChange={(event) => patchPreset(preset.id, { unit: event.target.value as ManualUnit })}
                >
                  <option value="reps">Wiederholungen</option>
                  <option value="minutes">Minuten</option>
                </select>
                <input
                  className="manual-rate"
                  type="number"
                  inputMode="decimal"
                  min={0.1}
                  step={0.5}
                  value={preset.rate}
                  aria-label="Einheiten pro Bildschirmminute"
                  onChange={(event) => {
                    const rate = Number(event.target.value);
                    patchPreset(preset.id, { rate: Number.isFinite(rate) ? Math.min(100, Math.max(0.1, rate)) : 1 });
                  }}
                />
                <button
                  className="link-btn manual-delete"
                  onClick={() => savePresets(presets.filter((item) => item.id !== preset.id))}
                >
                  Löschen
                </button>
              </div>
            ))}
            <button
              className="btn ghost manual-add"
              onClick={() => {
                const preset: ManualPreset = {
                  id: nextPresetId(presets),
                  name: "Neue Übung",
                  unit: "reps",
                  rate: 5,
                };
                savePresets([...presets, preset]);
                setPresetId(preset.id);
              }}
            >
              Übung hinzufügen
            </button>
          </>
        )}
      </section>
    </div>
  );
}
