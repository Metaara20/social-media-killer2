import { useEffect, useRef, useState, type CSSProperties } from "react";

export interface RangeProps {
  label: string;
  value: number;
  min: number;
  max: number;
  step: number;
  suffix: string;
  onChange: (value: number) => void;
  /** Called once when the finger leaves the slider (or the field loses focus). */
  onDone?: (value: number) => void;
}

export function Range({ label, value, min, max, step, suffix, onChange, onDone }: RangeProps) {
  const fill = max > min ? Math.round(((value - min) / (max - min)) * 100) : 0;
  return (
    <label className="range">
      <span className="range-head">
        <span>{label}</span>
        <b>
          {value} {suffix}
        </b>
      </span>
      <input
        type="range"
        min={min}
        max={max}
        step={step}
        value={value}
        style={{ "--fill": `${fill}%` } as CSSProperties}
        onChange={(event) => onChange(Number(event.target.value))}
        onPointerUp={(event) => onDone?.(Number(event.currentTarget.value))}
        onBlur={(event) => onDone?.(Number(event.currentTarget.value))}
      />
    </label>
  );
}

/**
 * A slider whose new value lands in the settings only when you let go. Used
 * where a change needs a PIN or a waiting period: dragging must not fire that
 * once per pixel. If the parent does not take the value, it springs back.
 */
export function DraftRange({
  onCommit,
  ...props
}: Omit<RangeProps, "onChange" | "onDone"> & { onCommit: (value: number) => void }) {
  const [draft, setDraft] = useState(props.value);
  const latest = useRef(props.value);
  latest.current = props.value;

  useEffect(() => {
    setDraft(props.value);
  }, [props.value]);

  const commit = (next: number) => {
    onCommit(next);
    window.setTimeout(() => {
      setDraft((current) => (current === next && latest.current !== next ? latest.current : current));
    }, 500);
  };

  return <Range {...props} value={draft} onChange={setDraft} onDone={commit} />;
}
