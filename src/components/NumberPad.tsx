import { tapFeedback } from "../lib/haptics";

/**
 * The big 3×4 number pad for answers in the app. Same layout as the native
 * overlay pad (1–9, backspace, 0, OK), so numbers are entered without the
 * system keyboard. There is no minus key: answers are never negative.
 */
const ROWS: string[][] = [
  ["1", "2", "3"],
  ["4", "5", "6"],
  ["7", "8", "9"],
  ["⌫", "0", "OK"],
];

export function NumberPad({
  onKey,
  onBackspace,
  onOk,
  okDisabled = false,
}: {
  onKey: (digit: string) => void;
  onBackspace: () => void;
  onOk: () => void;
  okDisabled?: boolean;
}) {
  return (
    <div className="numpad" role="group" aria-label="Zahlentastatur">
      {ROWS.flat().map((key) => {
        const isOk = key === "OK";
        const isBack = key === "⌫";
        return (
          <button
            key={key}
            type="button"
            className={`numpad-key${isOk ? " ok" : ""}${isBack ? " back" : ""}`}
            disabled={isOk && okDisabled}
            aria-label={isOk ? "OK" : isBack ? "Löschen" : key}
            onClick={() => {
              tapFeedback(8);
              if (isOk) onOk();
              else if (isBack) onBackspace();
              else onKey(key);
            }}
          >
            {key}
          </button>
        );
      })}
    </div>
  );
}
