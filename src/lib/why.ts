/**
 * The why log: what made a person open a watched app.
 *
 * The guard keeps the list on the phone (`whyLog` in its store). This file is
 * the pure part: one entry is cleaned and cut, the list is capped, and the
 * statistics view asks for the last 20 reasons plus the chips of this week.
 *
 * The cap and the text limit are mirrored in `GuardService.java`
 * (`WHY_MAX` and `WHY_TEXT_MAX`); keep the two in step.
 */

export const WHY_MAX_ENTRIES = 200;
export const WHY_MAX_TEXT = 140;
export const WHY_RECENT = 20;

/** The chips of the question "Warum öffnest du …?". */
export const WHY_CHIPS = ["5 Min Pause", "Nachricht von Freund", "Etwas Bestimmtes", "Langeweile"] as const;

/** One entry without a chip is a free text reason. */
export const WHY_OWN_LABEL = "Eigener Grund";

export interface WhyEntry {
  /** When the app opened, in milliseconds. */
  at: number;
  /** Name of the app group, e.g. "Social". */
  group: string;
  /** The chip that was tapped; empty for a free text reason. */
  chip: string;
  /** The free text; empty for a chip. */
  text: string;
}

export interface WhyChipCount {
  label: string;
  count: number;
}

export interface WhySummary {
  /** The last 20 reasons, newest first. */
  recent: WhyEntry[];
  /** How often each chip was used this week, most frequent first. */
  week: WhyChipCount[];
  /** How many reasons this week holds. */
  total: number;
  /** The most frequent chip or "Eigener Grund"; empty without entries. */
  top: string;
}

/** One line, at most 140 characters. */
export function cleanReason(text: string): string {
  return `${text ?? ""}`.replace(/\s+/g, " ").trim().slice(0, WHY_MAX_TEXT);
}

/** Adds a reason and keeps only the last 200. */
export function appendReason(entries: WhyEntry[], entry: WhyEntry): WhyEntry[] {
  const next = [
    ...entries,
    {
      at: Number.isFinite(entry.at) ? Math.round(entry.at) : Date.now(),
      group: `${entry.group ?? ""}`.trim(),
      chip: `${entry.chip ?? ""}`.trim(),
      text: cleanReason(entry.text),
    },
  ];
  return next.slice(-WHY_MAX_ENTRIES);
}

/** Monday 00:00 of the week that holds `now`, in local time. */
export function weekStart(now: number): number {
  const date = new Date(now);
  date.setHours(0, 0, 0, 0);
  const weekday = date.getDay();
  const back = weekday === 0 ? 6 : weekday - 1;
  date.setDate(date.getDate() - back);
  return date.getTime();
}

/** A label for one entry: the chip, or "Eigener Grund". */
export function whyLabel(entry: WhyEntry): string {
  return entry.chip || WHY_OWN_LABEL;
}

/** The last 20 reasons and the chip counts of this calendar week. */
export function whySummary(entries: WhyEntry[], now: number): WhySummary {
  const valid = entries.filter(
    (entry) =>
      entry &&
      Number.isFinite(entry.at) &&
      entry.at > 0 &&
      `${entry.chip ?? ""}${entry.text ?? ""}`.trim().length > 0,
  );
  const recent = [...valid].sort((a, b) => b.at - a.at).slice(0, WHY_RECENT);
  const start = weekStart(now);
  const counts = new Map<string, number>();
  let total = 0;
  for (const entry of valid) {
    if (entry.at < start) continue;
    const label = whyLabel(entry);
    counts.set(label, (counts.get(label) ?? 0) + 1);
    total += 1;
  }
  const week = [...counts.entries()]
    .map(([label, count]) => ({ label, count }))
    .sort((a, b) => (a.count === b.count ? a.label.localeCompare(b.label, "de") : b.count - a.count));
  return { recent, week, total, top: week[0]?.label ?? "" };
}
