import { createContext, useContext, useState, type ReactNode } from "react";
import { useApp, type SettingsPatch } from "../../lib/store";
import type { ActivityId } from "../../lib/types";
import { useDelayedAction } from "../../lib/useDelayed";
import { hashPin, isValidPin, markPinPromptSeen, sanitizePin } from "../../lib/safety";
import { entryById, isSettingChanged } from "../../lib/settingsCatalog";

/** What every settings section needs from the shell. */
export interface SettingsCtxValue {
  change: (patch: SettingsPatch) => void;
  protect: (run: () => void, title?: string) => void;
  setMaxDebt: (value: number) => void;
  setRate: (activityId: ActivityId, rate: number) => void;
  /** True when rows with this id pass the active search filter. */
  matches: (id: string) => boolean;
  debtLimit: ReturnType<typeof useDelayedAction>;
  trainingLimit: ReturnType<typeof useDelayedAction>;
}

export const SettingsCtx = createContext<SettingsCtxValue | null>(null);

export function useSettingsCtx(): SettingsCtxValue {
  const value = useContext(SettingsCtx);
  if (!value) throw new Error("SettingsCtx is missing");
  return value;
}

/** A card that only shows while one of its entries passes the filter. */
export function Block({
  ids,
  label,
  className,
  bare,
  children,
}: {
  ids: string[];
  label?: string;
  className?: string;
  bare?: boolean;
  children: ReactNode;
}) {
  const { matches } = useSettingsCtx();
  if (!ids.some((id) => matches(id))) return null;
  if (bare) return <div className={className}>{children}</div>;
  return (
    <section className={`card${className ? ` ${className}` : ""}`}>
      {label && <span className="label">{label}</span>}
      {children}
    </section>
  );
}

/**
 * One option: its label from the catalog, a one-line explanation, a dot when
 * the value differs from the default, and the control underneath.
 */
export function Row({
  id,
  children,
  label,
  hideTitle,
  hideDesc,
}: {
  id: string;
  children: ReactNode;
  label?: string;
  hideTitle?: boolean;
  hideDesc?: boolean;
}) {
  const { matches } = useSettingsCtx();
  const { settings } = useApp();
  const entry = entryById(id);
  if (!entry || !matches(id)) return null;
  const changed = isSettingChanged(settings, entry);
  return (
    <div className="setting-entry" data-setting-id={id}>
      {!hideTitle && (
        <div className="setting-head">
          <span className="setting-label">{label ?? entry.title}</span>
          {changed && (
            <span className="setting-changed" title="Vom Standard geändert" aria-label="Vom Standard geändert" />
          )}
        </div>
      )}
      {!hideDesc && <p className="setting-desc">{entry.desc}</p>}
      <div className="setting-control">{children}</div>
    </div>
  );
}

export function HourSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (hour: number) => void;
}) {
  return (
    <label className="hour-row">
      <span>{label}</span>
      <select className="hour-select" value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {Array.from({ length: 24 }, (_, hour) => (
          <option key={hour} value={hour}>
            {`${hour}`.padStart(2, "0")}:00
          </option>
        ))}
      </select>
    </label>
  );
}

/** Minutes for the quiet and school windows: 00, 15, 30 or 45. */
export function MinuteSelect({
  label,
  value,
  onChange,
}: {
  label: string;
  value: number;
  onChange: (minute: number) => void;
}) {
  return (
    <label className="hour-row">
      <span>{label}</span>
      <select className="hour-select" value={value} onChange={(event) => onChange(Number(event.target.value))}>
        {[0, 15, 30, 45].map((minute) => (
          <option key={minute} value={minute}>
            {`${minute}`.padStart(2, "0")}
          </option>
        ))}
      </select>
    </label>
  );
}

/** A plain on/off row. */
export function Toggle({
  label,
  checked,
  onChange,
}: {
  label: string;
  checked: boolean;
  onChange: (checked: boolean) => void;
}) {
  return (
    <label className="toggle-row">
      <span>{label}</span>
      <input type="checkbox" checked={checked} onChange={(event) => onChange(event.target.checked)} />
    </label>
  );
}

/** The optional PIN: set it, change it (with the old one), or turn it off. */
export function PinSection({
  saved,
  protect,
  onChange,
}: {
  saved: string;
  protect: (run: () => void, title?: string) => void;
  onChange: (pin: string) => void;
}) {
  const [changing, setChanging] = useState(false);
  const [value, setValue] = useState("");
  const [error, setError] = useState("");

  const save = () => {
    if (!isValidPin(value)) {
      setError("Bitte 4 bis 6 Ziffern.");
      return;
    }
    onChange(hashPin(value));
    markPinPromptSeen();
    setValue("");
    setChanging(false);
    setError("");
  };

  return (
    <div className="pin-block">
      <div className="row-between">
        <span className="tiny">Der PIN schützt das Erhöhen von Limits, das Entfernen von Apps und das Ausschalten der Sperre.</span>
        <span className="label dim">{saved ? "aktiv" : "aus"}</span>
      </div>

      {changing ? (
        <div className="pin-set">
          <input
            className="pin-input"
            type="password"
            inputMode="numeric"
            autoFocus
            maxLength={6}
            value={value}
            placeholder="4–6 Ziffern"
            aria-label="Neue PIN"
            onChange={(event) => {
              setValue(sanitizePin(event.target.value));
              setError("");
            }}
          />
          {error && <p className="gate-error">{error}</p>}
          <div className="row-gap">
            <button className="btn primary" disabled={!isValidPin(value)} onClick={save}>
              PIN speichern
            </button>
            <button
              className="btn ghost"
              onClick={() => {
                setChanging(false);
                setValue("");
                setError("");
              }}
            >
              Abbrechen
            </button>
          </div>
        </div>
      ) : saved ? (
        <div className="row-gap">
          <button className="btn" onClick={() => protect(() => setChanging(true), "Aktuelle PIN")}>
            PIN ändern
          </button>
          <button className="btn ghost" onClick={() => protect(() => onChange(""), "Aktuelle PIN")}>
            PIN entfernen
          </button>
        </div>
      ) : (
        <button className="btn" onClick={() => setChanging(true)}>
          PIN festlegen
        </button>
      )}
    </div>
  );
}

export type ChangeFn = (patch: SettingsPatch) => void;
