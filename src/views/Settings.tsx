import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { PinGate } from "../components/Safety";
import { LIMIT_WAIT_SECONDS } from "../lib/safety";
import { useDelayedAction } from "../lib/useDelayed";
import { updateSettings, useApp, type SettingsPatch } from "../lib/store";
import {
  SETTINGS_GROUPS,
  defaultsForGroup,
  entriesOfGroup,
  searchSettings,
  type SettingsGroupId,
} from "../lib/settingsCatalog";
import type { ActivityId } from "../lib/types";
import { SettingsCtx, type SettingsCtxValue } from "./settings/parts";
import { WichtigSection } from "./settings/Wichtig";
import { AppsSection } from "./settings/Apps";
import { TrainingSection } from "./settings/Training";
import { LernenSection } from "./settings/Lernen";
import { NotionGoogleSection } from "./settings/NotionGoogle";
import { SicherheitSection } from "./settings/Sicherheit";
import { PartySection } from "./settings/Party";
import { AussehenSection } from "./settings/Aussehen";
import { DatenSection } from "./settings/Daten";
import { UeberSection } from "./settings/Ueber";
import { tapFeedback } from "../lib/haptics";

const OPEN_KEY = "smk.settingsOpen.v1";

function loadOpen(): SettingsGroupId[] {
  try {
    const raw = JSON.parse(localStorage.getItem(OPEN_KEY) ?? "null");
    if (Array.isArray(raw)) {
      return raw.filter((id): id is SettingsGroupId => SETTINGS_GROUPS.some((group) => group.id === id));
    }
  } catch {
    // private mode: start with the first group open
  }
  return ["wichtig"];
}

function saveOpen(ids: SettingsGroupId[]): void {
  try {
    localStorage.setItem(OPEN_KEY, JSON.stringify(ids));
  } catch {
    // private mode: the open state simply is not remembered
  }
}

function GroupBody({ id, onInstall }: { id: SettingsGroupId; onInstall?: () => void }) {
  switch (id) {
    case "wichtig":
      return <WichtigSection />;
    case "apps":
      return <AppsSection />;
    case "training":
      return <TrainingSection />;
    case "lernen":
      return <LernenSection />;
    case "notion":
      return <NotionGoogleSection />;
    case "sicherheit":
      return <SicherheitSection />;
    case "party":
      return <PartySection />;
    case "aussehen":
      return <AussehenSection />;
    case "daten":
      return <DatenSection />;
    case "ueber":
      return <UeberSection onInstall={onInstall} />;
  }
}

/**
 * The settings page: a search field on top, then ten groups that open and
 * close. Every option is one row with a short explanation; a dot marks
 * values that differ from the default, and "Auf Standard" resets one group.
 * All rules stay exactly as they were: waits, PIN and danger questions.
 */
export function SettingsView({
  onInstall,
  onBack,
  focus,
}: {
  onInstall?: () => void;
  onBack?: () => void;
  focus?: { id: string; at: number } | null;
}) {
  const { settings } = useApp();
  const [query, setQuery] = useState("");
  const [openGroups, setOpenGroups] = useState<SettingsGroupId[]>(loadOpen);
  const [gate, setGate] = useState<{ title: string; run: () => void } | null>(null);
  const [saved, setSaved] = useState(false);
  const savedTimer = useRef(0);
  const highlightTimer = useRef(0);
  const debtLimit = useDelayedAction(LIMIT_WAIT_SECONDS);
  const trainingLimit = useDelayedAction(LIMIT_WAIT_SECONDS);

  // The local filter: empty query shows everything.
  const visible = useMemo(() => {
    if (!query.trim()) return null;
    const entries = searchSettings(query);
    return {
      ids: new Set(entries.map((entry) => entry.id)),
      groups: new Set(entries.map((entry) => entry.group)),
    };
  }, [query]);

  const matches = useCallback((id: string) => visible === null || visible.ids.has(id), [visible]);

  const notifySaved = useCallback(() => {
    setSaved(true);
    window.clearTimeout(savedTimer.current);
    savedTimer.current = window.setTimeout(() => setSaved(false), 1800);
  }, []);

  const change = useCallback(
    (patch: SettingsPatch) => {
      updateSettings(patch);
      notifySaved();
    },
    [notifySaved],
  );

  const protect = useCallback(
    (run: () => void, title = "PIN eingeben") => {
      if (!settings.pin) {
        run();
        return;
      }
      setGate({ title, run });
    },
    [settings.pin],
  );

  const setMaxDebt = useCallback(
    (maxDebt: number) => {
      if (maxDebt <= settings.maxDebt) {
        change({ maxDebt });
        return;
      }
      protect(() => debtLimit.schedule(`Schuldenlimit ${maxDebt} Min`, () => change({ maxDebt })));
    },
    [change, debtLimit, protect, settings.maxDebt],
  );

  const setRate = useCallback(
    (activityId: ActivityId, rate: number) => {
      if (rate <= settings.perRep[activityId]) {
        change({ perRep: { [activityId]: rate } });
        return;
      }
      protect(() =>
        trainingLimit.schedule(`${rate} Min pro Wiederholung`, () =>
          change({ perRep: { [activityId]: rate } }),
        ),
      );
    },
    [change, protect, settings.perRep, trainingLimit],
  );

  useEffect(
    () => () => {
      window.clearTimeout(savedTimer.current);
      window.clearTimeout(highlightTimer.current);
    },
    [],
  );

  // A global search result jumps here: open its group, scroll to it and
  // highlight the row for two seconds.
  useEffect(() => {
    if (!focus) return;
    const entries = entriesOfGroupLookup(focus.id);
    if (!entries) return;
    setQuery("");
    setOpenGroups((current) => {
      if (current.includes(entries)) return current;
      const next = [...current, entries];
      saveOpen(next);
      return next;
    });
    // The group renders on the next commit; wait a moment until its row exists.
    const openTimer = window.setTimeout(() => {
      const rows = document.querySelectorAll<HTMLElement>("[data-setting-id]");
      const row = Array.from(rows).find((node) => node.dataset.settingId === focus.id);
      if (!row) return;
      row.scrollIntoView({ block: "center" });
      row.classList.add("setting-highlight");
      window.clearTimeout(highlightTimer.current);
      highlightTimer.current = window.setTimeout(() => row.classList.remove("setting-highlight"), 2000);
    }, 120);
    return () => window.clearTimeout(openTimer);
  }, [focus]);

  const toggleGroup = (id: SettingsGroupId) => {
    tapFeedback();
    setOpenGroups((current) => {
      const next = current.includes(id) ? current.filter((item) => item !== id) : [...current, id];
      saveOpen(next);
      return next;
    });
  };

  // "Auf Standard": plain keys reset at once; raising the debt limit or a
  // training rate keeps its PIN question and wait; the party limit keeps its PIN.
  const resetGroup = (id: SettingsGroupId) => {
    const defaults = defaultsForGroup(id, settings);
    const immediate: SettingsPatch = {};
    for (const [key, value] of Object.entries(defaults)) {
      if (key === "maxDebt" || key === "perRep" || key === "groups") continue;
      if (key === "partyMaxPerWeek") {
        if (value !== settings.partyMaxPerWeek) {
          protect(
            () => change({ partyMaxPerWeek: value as number }),
            "Party-Regel ändern",
          );
        }
        continue;
      }
      (immediate as Record<string, unknown>)[key] = value;
    }
    if (Object.keys(immediate).length > 0) change(immediate);

    if (typeof defaults.maxDebt === "number" && defaults.maxDebt !== settings.maxDebt) {
      if (defaults.maxDebt > settings.maxDebt) {
        protect(() =>
          debtLimit.schedule(`Schuldenlimit ${defaults.maxDebt} Min`, () => change({ maxDebt: defaults.maxDebt })),
        );
      } else {
        change({ maxDebt: defaults.maxDebt });
      }
    }

    if (id === "training" && defaults.perRep) {
      (Object.entries(defaults.perRep) as [ActivityId, number][]).forEach(([activityId, target]) => {
        const current = settings.perRep[activityId];
        if (target === current) return;
        if (target > current) {
          protect(() =>
            trainingLimit.schedule(`${target} Min pro Wiederholung`, () =>
              change({ perRep: { [activityId]: target } }),
            ),
          );
        } else {
          change({ perRep: { [activityId]: target } });
        }
      });
    }
  };

  const ctx = useMemo<SettingsCtxValue>(
    () => ({ change, protect, setMaxDebt, setRate, matches, debtLimit, trainingLimit }),
    [change, protect, setMaxDebt, setRate, matches, debtLimit, trainingLimit],
  );

  return (
    <div className="view settings-view">
      {onBack && (
        <button className="back-btn" onClick={onBack}>
          ← Mehr
        </button>
      )}
      <header className="page-head">
        <h1 className="page-title">Einstellungen</h1>
        <p className="page-sub">Einmal den Deal festlegen, dann leben.</p>
      </header>

      <label className="settings-search">
        <input
          className="settings-search-input"
          type="search"
          placeholder="Einstellung suchen"
          aria-label="Einstellungen durchsuchen"
          value={query}
          onChange={(event) => setQuery(event.target.value)}
        />
      </label>

      {saved && (
        <div className="settings-saved" role="status">
          Änderungen gespeichert
        </div>
      )}

      {visible !== null && visible.ids.size === 0 && <p className="note settings-empty">Nichts gefunden.</p>}

      <SettingsCtx.Provider value={ctx}>
        <div className="settings-groups">
          {SETTINGS_GROUPS.map((group) => {
            if (visible !== null && !visible.groups.has(group.id)) return null;
            const open = visible !== null ? true : openGroups.includes(group.id);
            const count =
              visible === null
                ? 0
                : entriesOfGroup(group.id).filter((entry) => visible.ids.has(entry.id)).length;
            return (
              <section className="settings-group" key={group.id}>
                <button
                  type="button"
                  className="settings-group-head"
                  aria-expanded={open}
                  onClick={() => toggleGroup(group.id)}
                >
                  <span className="settings-group-title">
                    {group.title}
                    {visible !== null && <span className="settings-group-count">{count}</span>}
                  </span>
                  <span className="settings-group-desc">{group.desc}</span>
                  <span className="settings-group-go" aria-hidden="true">
                    {open ? "–" : "+"}
                  </span>
                </button>
                {open && (
                  <div className="settings-group-body">
                    <GroupBody id={group.id} onInstall={onInstall} />
                    <div className="settings-group-actions">
                      <button
                        type="button"
                        className="btn ghost settings-group-reset"
                        onClick={() => resetGroup(group.id)}
                      >
                        Auf Standard
                      </button>
                    </div>
                  </div>
                )}
              </section>
            );
          })}
        </div>
      </SettingsCtx.Provider>

      <p className="tiny settings-foot">Alles bleibt auf diesem Gerät. Nichts wird hochgeladen.</p>

      {gate && (
        <PinGate
          title={gate.title}
          saved={settings.pin}
          onOk={() => {
            const run = gate.run;
            setGate(null);
            run();
          }}
          onCancel={() => setGate(null)}
        />
      )}
    </div>
  );
}

/** Which group a catalog entry belongs to, for the jump from the search. */
function entriesOfGroupLookup(id: string): SettingsGroupId | null {
  const entry = SETTINGS_GROUPS.find((group) =>
    entriesOfGroup(group.id).some((item) => item.id === id),
  );
  return entry ? entry.id : null;
}
