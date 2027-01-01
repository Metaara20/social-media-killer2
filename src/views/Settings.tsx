import { useEffect, useState } from "react";
import {
  dayKey,
  eraseEverything,
  markAccountReset,
  replaceState,
  resetAccount,
  resetLearnProgress,
  resetToday,
  updateSettings,
  useApp,
} from "../lib/store";
import { makeBackup, readBackup } from "../lib/backup";
import {
  NOTION_DB_ID,
  clearNotionToken,
  listNotionDatabases,
  markNotionAuto,
  notionConfigured,
  notionToken,
  saveNotionToken,
  syncNotion,
  testNotionConnection,
} from "../lib/notion";
import { clearPlanCache, openPlanItems, readPlanCache, refreshDailyPlan } from "../lib/dailyPlan";
import { ACTIVITIES, type ActivityId, type AppState, type PushupDepth } from "../lib/types";
import { toggleWay } from "../lib/gateWays";
import {
  MATH_DIFFICULTY_LABEL,
  MATH_KINDS,
  MATH_SECONDS,
  type MathDifficulty,
} from "../lib/math";
import { PUSHUP_DEPTHS } from "../lib/counting";
import {
  clearLockImage,
  clearReasonImage,
  gmailConfigured,
  gmailDiagnose,
  gmailError,
  gmailSignIn,
  gmailSignOut,
  gmailStatus,
  guardDebug,
  guardStatus,
  hasCustomLockImage,
  hasReasonImage,
  isNativeApp,
  openOverlaySettings,
  openUsageSettings,
  pickLockImage,
  pickReasonImage,
  resetGuardAccount,
  startGuard,
  stopGuard,
  syncPlanToGuard,
  type GmailDiagnosis,
  type GmailStatus,
  type GuardStatus,
} from "../lib/guard";
import { GuardApps } from "../components/GuardApps";
import { GuardDebugCard } from "../components/GuardDebug";
import { DraftRange, Range } from "../components/Range";
import { DangerAction, PendingBanner, PinGate } from "../components/Safety";
import {
  hashPin,
  isValidPin,
  LIMIT_WAIT_SECONDS,
  markPinPromptSeen,
  sanitizePin,
} from "../lib/safety";
import { useDelayedAction } from "../lib/useDelayed";
import {
  accountSummary,
  goalsSummary,
  groupsSummary,
  learnSummary,
  limitsSummary,
  mathSummary,
  partySummary,
  pauseSummary,
  trainingSummary,
} from "../lib/settingsMenu";
import { INTENT_CHOICES } from "../lib/pauses";
import { tapFeedback } from "../lib/haptics";

const APK_FALLBACK = "https://metaara20.github.io/social-media-killer2/social-media-killer.apk";

type SectionId = "apps" | "pauses" | "training" | "limits" | "goals" | "learn" | "math" | "account" | "notion";

function HourSelect({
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
function MinuteSelect({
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

/** A plain on/off row, used by the quiet-hours cards. */
function Toggle({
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
function PinSection({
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
    <section className="card">
      <div className="row-between">
        <span className="label">PIN</span>
        <span className="label dim">{saved ? "aktiv" : "aus"}</span>
      </div>
      <p className="note">
        Der PIN schützt das Erhöhen von Limits, das Entfernen von Apps und das Ausschalten der Sperre. Er liegt nur auf
        diesem Gerät.
      </p>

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
    </section>
  );
}

/** Gmail is left out for now: the Google card and its mail controls stay hidden. */
const SHOW_GOOGLE_CARD = false;

export function SettingsView({ onInstall }: { onInstall?: () => void }) {
  const state = useApp();
  const [section, setSection] = useState<SectionId | null>(null);
  const [gate, setGate] = useState<{ title: string; run: () => void } | null>(null);
  const [guard, setGuard] = useState<GuardStatus | null>(null);
  const [customImage, setCustomImage] = useState(false);
  const [reasonImage, setReasonImage] = useState(false);
  const [google, setGoogle] = useState<GmailStatus | null>(null);
  const [googleBusy, setGoogleBusy] = useState(false);
  const [googleNote, setGoogleNote] = useState("");
  const [googleDiag, setGoogleDiag] = useState<GmailDiagnosis | null>(null);
  const [googleDiagBusy, setGoogleDiagBusy] = useState(false);
  const [backupNote, setBackupNote] = useState("");
  const [pendingBackup, setPendingBackup] = useState<AppState | null>(null);
  const [notionValue, setNotionValue] = useState(() => notionToken());
  const [notionSaved, setNotionSaved] = useState(() => notionConfigured());
  const [notionBusy, setNotionBusy] = useState(false);
  const [notionNote, setNotionNote] = useState("");
  const [notionList, setNotionList] = useState<{ id: string; title: string }[] | null>(null);
  const [planSource, setPlanSource] = useState(() => state.settings.notionPlan);
  const [planDone, setPlanDone] = useState(() => state.settings.notionPlanDoneProp);
  const [planDate, setPlanDate] = useState(() => state.settings.notionPlanDateProp);
  const [planBusy, setPlanBusy] = useState(false);
  const [planNote, setPlanNote] = useState("");
  const [guardPlan, setGuardPlan] = useState("");
  const { settings } = state;
  const native = isNativeApp();
  const apkUrl = native ? APK_FALLBACK : new URL("social-media-killer.apk", document.baseURI).href;
  const debtLimit = useDelayedAction(LIMIT_WAIT_SECONDS);
  const trainingLimit = useDelayedAction(LIMIT_WAIT_SECONDS);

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

  const saveNotion = () => {
    const clean = saveNotionToken(notionValue);
    setNotionValue(clean);
    setNotionSaved(clean.length > 0);
    setNotionNote(clean ? "Token gespeichert." : "Token gelöscht.");
  };

  const testNotion = () => {
    if (!notionValue.trim()) return;
    setNotionBusy(true);
    setNotionNote("Notion wird gefragt …");
    void testNotionConnection(notionValue)
      .then((result) => {
        setNotionNote(result.ok ? `Verbunden mit „${result.title || "Datenbank"}“.` : result.error ?? "Keine Verbindung.");
      })
      .finally(() => setNotionBusy(false));
  };

  const showNotionDatabases = () => {
    if (!notionValue.trim()) return;
    setNotionBusy(true);
    setNotionNote("Notion wird gefragt …");
    void listNotionDatabases(notionValue)
      .then((result) => {
        if (!result.ok) {
          setNotionList(null);
          setNotionNote(result.error ?? "Keine Verbindung.");
          return;
        }
        const list = result.databases ?? [];
        setNotionList(list);
        setNotionNote(
          list.length === 0
            ? "Der Token sieht keine Datenbank. Teile die Datenbank in Notion mit der Integration."
            : `${list.length} ${list.length === 1 ? "Datenbank" : "Datenbanken"} gefunden.`,
        );
      })
      .finally(() => setNotionBusy(false));
  };

  const syncNotionNow = () => {
    setNotionBusy(true);
    setNotionNote("Synchronisiere …");
    void syncNotion(state)
      .then((result) => {
        if (result.ok) markNotionAuto(dayKey());
        setNotionNote(result.ok ? result.message ?? "Synchronisiert." : result.error ?? "Sync fehlgeschlagen.");
      })
      .finally(() => setNotionBusy(false));
  };

  const removeNotion = () => {
    clearNotionToken();
    setNotionValue("");
    setNotionSaved(false);
    setNotionNote("Token gelöscht.");
  };

  const savePlan = () => {
    const nextSource = planSource.trim();
    const nextDone = planDone.trim() === "Erledigt" ? "" : planDone.trim();
    const nextDate = planDate.trim();
    setPlanDone(nextDone);
    updateSettings({ notionPlan: nextSource, notionPlanDoneProp: nextDone, notionPlanDateProp: nextDate });
    if (!nextSource) {
      clearPlanCache();
      setPlanNote("Daily Plan entfernt.");
      return;
    }
    setPlanBusy(true);
    setPlanNote("Daily Plan wird geladen …");
    void refreshDailyPlan({ source: nextSource, doneProp: nextDone, dateProp: nextDate, force: true })
      .then((result) => {
        if (result.ok) {
          const all = result.cache?.items ?? [];
          const open = openPlanItems(all).length;
          const kind = result.cache?.mode === "database" ? "Datenbank" : "Seite";
          const diag = result.cache?.diag ? ` ${result.cache.diag}` : "";
          setPlanNote(`${open} offene Aufgaben geladen (${all.length} Einträge, gelesen als ${kind}).${diag}`);
          // The guard list for "Zeit zurückholen" must follow right away.
          void syncPlanToGuard(settings).then(readGuardPlan);
        } else {
          setPlanNote(result.error ?? "Keine Verbindung.");
        }
      })
      .finally(() => setPlanBusy(false));
  };

  const dropPlanCache = () => {
    clearPlanCache();
    setPlanNote("Lokaler Plan-Cache gelöscht.");
  };

  // What the background guard holds for "Zeit zurückholen" (diagnosis line).
  const readGuardPlan = () => {
    void guardDebug().then((dbg) => {
      if (!dbg) return;
      setGuardPlan(
        `${dbg.planTasks} Aufgaben, Token ${dbg.planHasToken ? "da" : "fehlt"}, Dienst ${dbg.running ? "läuft" : "aus"}`,
      );
    });
  };

  useEffect(() => {
    readGuardPlan();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  const runGoogleDiagnose = () => {
    setGoogleDiagBusy(true);
    void gmailDiagnose()
      .then((result) => setGoogleDiag(result))
      .finally(() => setGoogleDiagBusy(false));
  };

  const protect = (run: () => void, title = "PIN eingeben") => {
    if (!settings.pin) {
      run();
      return;
    }
    setGate({ title, run });
  };

  useEffect(() => {
    let alive = true;
    const refresh = () => {
      void guardStatus().then((next) => {
        if (alive) setGuard(next);
      });
      void hasCustomLockImage().then((custom) => {
        if (alive) setCustomImage(custom);
      });
      void hasReasonImage().then((custom) => {
        if (alive) setReasonImage(custom);
      });
      void gmailStatus().then((next) => {
        if (alive) setGoogle(next);
      });
    };
    refresh();
    document.addEventListener("visibilitychange", refresh);
    return () => {
      alive = false;
      document.removeEventListener("visibilitychange", refresh);
    };
  }, []);

  const setMaxDebt = (maxDebt: number) => {
    if (maxDebt <= settings.maxDebt) {
      updateSettings({ maxDebt });
      return;
    }
    protect(() => debtLimit.schedule(`Schuldenlimit ${maxDebt} Min`, () => updateSettings({ maxDebt })));
  };

  const setRate = (activityId: ActivityId, rate: number) => {
    if (rate <= settings.perRep[activityId]) {
      updateSettings({ perRep: { [activityId]: rate } });
      return;
    }
    protect(() =>
      trainingLimit.schedule(`${rate} Min pro Wiederholung`, () =>
        updateSettings({ perRep: { [activityId]: rate } }),
      ),
    );
  };

  const open = (id: SectionId) => {
    tapFeedback();
    setSection(id);
  };

  const sections: { id: SectionId; label: string; emoji: string; summary: string }[] = [
    { id: "apps", label: "Apps & Limits", emoji: "📱", summary: groupsSummary(settings.groups) },
    { id: "pauses", label: "Pausen", emoji: "🌙", summary: pauseSummary(settings) },
    { id: "training", label: "Training", emoji: "💪", summary: trainingSummary(settings) },
    { id: "limits", label: "Borgen & Nachtsperre", emoji: "⏳", summary: limitsSummary(settings) },
    { id: "goals", label: "Ziele & Warum", emoji: "🎯", summary: goalsSummary(settings) },
    { id: "learn", label: "Lernen", emoji: "🇻🇳", summary: learnSummary(settings) },
    { id: "math", label: "Kopfrechnen", emoji: "🧮", summary: mathSummary(settings) },
    { id: "account", label: "Konto & Geräte", emoji: "🔐", summary: accountSummary(settings, guard, native) },
    { id: "notion", label: "Notion", emoji: "🗒️", summary: notionSaved ? "Sync an" : "Token fehlt" },
  ];
  const current = sections.find((item) => item.id === section);

  return (
    <div className="view settings-view">
      {!section ? (
        <>
          <header className="page-head">
            <h1 className="page-title">Einstellungen</h1>
            <p className="page-sub">Einmal den Deal festlegen, dann leben.</p>
          </header>

          <nav className="settings-menu" aria-label="Einstellungen">
            {sections.map((item) => (
              <button key={item.id} className="menu-row" onClick={() => open(item.id)}>
                <span className="menu-ico" aria-hidden="true">
                  {item.emoji}
                </span>
                <span className="menu-text">
                  <b>{item.label}</b>
                  <small>{item.summary}</small>
                </span>
                <span className="menu-go" aria-hidden="true">
                  ›
                </span>
              </button>
            ))}
          </nav>
          <p className="tiny settings-foot">Alles bleibt auf diesem Gerät. Nichts wird hochgeladen.</p>
        </>
      ) : (
        <>
          <button className="back-btn" onClick={() => setSection(null)}>
            ← Alle Einstellungen
          </button>
          <header className="page-head">
            <h1 className="page-title">{current?.label}</h1>
            <p className="page-sub">{current?.summary}</p>
          </header>

          {section === "apps" && (
            <>
              <GuardApps onProtected={(run) => protect(run)} />
              {!native && (
                <section className="card">
                  <span className="label">Tagesbudget</span>
                  <Range
                    label="Freie Bildschirmzeit pro Tag"
                    value={settings.budget}
                    min={10}
                    max={240}
                    step={5}
                    suffix="Min"
                    onChange={(budget) => updateSettings({ budget })}
                  />
                  <p className="tiny">Gilt für die Website. In der Android-App zählen nur die Gruppenlimits.</p>
                </section>
              )}
            </>
          )}

          {section === "pauses" && (
            <>
              <section className="card">
                <span className="label">Ein Ablauf: das Tor</span>
                <p className="note">
                  Jede überwachte App zeigt zuerst dasselbe Tor: tief atmen, 5 Rechenaufgaben, 3 Vokabeln oder
                  „Doch nicht“. Danach kommt die Frage „Warum?“ und dann „Weiter zur App“.
                </p>
                <Toggle
                  label="Tor beim Öffnen zeigen"
                  checked={settings.openPause !== "off"}
                  onChange={(on) => updateSettings({ openPause: on ? "breath" : "off" })}
                />
                <Range
                  label="Tor erneut nach"
                  value={settings.sessionMinutes}
                  min={1}
                  max={60}
                  step={1}
                  suffix="Min"
                  onChange={(sessionMinutes) => updateSettings({ sessionMinutes })}
                />
                <p className="tiny">
                  So lange darf eine Sitzung laufen, bevor das Tor wiederkommt. Ein laufender Schritt wird nie
                  unterbrochen.
                </p>
                <Range
                  label="Nicht erneut zeigen, wenn du innerhalb von"
                  value={settings.pauseSkipMinutes}
                  min={0}
                  max={15}
                  step={1}
                  suffix={settings.pauseSkipMinutes === 0 ? "aus" : "Min"}
                  onChange={(pauseSkipMinutes) => updateSettings({ pauseSkipMinutes })}
                />
                <p className="tiny">Bei 0 erscheint das Tor bei jedem Öffnen.</p>
              </section>

              <section className="card">
                <span className="label">Wege am Tor</span>
                <p className="note">
                  Welche Wege am Tor erscheinen. Mindestens einer bleibt an. „Vietnamesisch“ ist grau, wenn heute keine
                  Wörter fällig sind.
                </p>
                <Toggle
                  label="Tief atmen"
                  checked={settings.gateWays.breath}
                  onChange={(on) => updateSettings({ gateWays: toggleWay(settings.gateWays, "breath", on) })}
                />
                <Toggle
                  label="5 Rechenaufgaben"
                  checked={settings.gateWays.math}
                  onChange={(on) => updateSettings({ gateWays: toggleWay(settings.gateWays, "math", on) })}
                />
                <Toggle
                  label="Vietnamesisch (3 Wörter)"
                  checked={settings.gateWays.vocab}
                  onChange={(on) => updateSettings({ gateWays: toggleWay(settings.gateWays, "vocab", on) })}
                />
                <Toggle
                  label="E-Mails aufräumen (mit Google)"
                  checked={settings.gateWays.mail}
                  onChange={(on) => updateSettings({ gateWays: toggleWay(settings.gateWays, "mail", on) })}
                />
              </section>

              <section className="card">
                <Toggle
                  label="Frage nach dem Warum"
                  checked={settings.whyEnabled}
                  onChange={(whyEnabled) => updateSettings({ whyEnabled })}
                />
                <p className="note">
                  Nach einem geschafften Weg fragt die App „Warum öffnest du …?“. Die Antwort landet im Protokoll in der
                  Statistik. Ausschalten entfernt nur die Frage, nicht den Weg.
                </p>
                <Range
                  label="Atmen beginnt bei"
                  value={settings.pauseOpenSeconds}
                  min={3}
                  max={15}
                  step={1}
                  suffix="Sek"
                  onChange={(pauseOpenSeconds) => updateSettings({ pauseOpenSeconds })}
                />
                <p className="tiny">
                  Nur „Weiter“ nach dem Atmen verlängert die nächste Pause um {settings.pauseStepSeconds} s. „Doch
                  nicht“ nicht.
                </p>
              </section>

              <section className="card">
                <Toggle
                  label="Absichtsfrage & Mini-Limit"
                  checked={settings.intentLimit}
                  onChange={(intentLimit) => updateSettings({ intentLimit })}
                />
                <p className="note">
                  Die Frage kommt bei jedem Öffnen einer überwachten App – unabhängig davon, welche Pause oben gewählt
                  ist. Die Antwort setzt ein kleines Limit für diesen Besuch, auch wenn dein Tageslimit noch Zeit hätte.
                  Danach kommt das Sperrbild.
                </p>
                <div className="chips">
                  {INTENT_CHOICES.map((choice) => (
                    <span className="chip static" key={choice.id}>
                      {choice.label}
                    </span>
                  ))}
                </div>
                <p className="tiny">
                  „Langeweile“ zeigt stattdessen die Alternativen – nicht „Weiter“. Ausschalten hier entfernt die Frage
                  ganz.
                </p>
              </section>

              <section className="card">
                <span className="label">Atempause beim Nutzen</span>
                <p className="note">
                  Nach dieser Zeit ununterbrochener Nutzung kommt die Atempause: erst einatmen, dann ausatmen. Sie
                  beginnt bei {settings.pauseBaseSeconds} s.
                </p>
                <div className="chips">
                  {[0, 5, 10, 15, 20].map((minutes) => (
                    <button
                      key={minutes}
                      className={`chip ${settings.breakEvery === minutes ? "active" : ""}`}
                      onClick={() => updateSettings({ breakEvery: minutes })}
                    >
                      {minutes === 0 ? "Aus" : `${minutes} Min`}
                    </button>
                  ))}
                </div>
                <Range
                  label="Erste Atempause"
                  value={settings.pauseBaseSeconds}
                  min={5}
                  max={60}
                  step={5}
                  suffix="Sek"
                  onChange={(pauseBaseSeconds) => updateSettings({ pauseBaseSeconds })}
                />
                <p className="tiny">
                  Vier Sekunden ein, sechs Sekunden aus. „Weiterschauen“ macht die nächste Pause um{" "}
                  {settings.pauseStepSeconds} s länger, „Doch nicht“ nicht.
                </p>
                <Range
                  label="Obergrenze"
                  value={settings.pauseMaxSeconds}
                  min={15}
                  max={90}
                  step={5}
                  suffix="Sek"
                  onChange={(pauseMaxSeconds) => updateSettings({ pauseMaxSeconds })}
                />
                <Range
                  label="Schritt pro Stufe"
                  value={settings.pauseStepSeconds}
                  min={0}
                  max={15}
                  step={5}
                  suffix={settings.pauseStepSeconds === 0 ? "fest" : "Sek"}
                  onChange={(pauseStepSeconds) => updateSettings({ pauseStepSeconds })}
                />
                <p className="tiny">
                  Die Stufe gilt für beide Pausen zusammen. Nach einer Pause ohne überwachte App bleibt sie erhalten,
                  auch wenn du nach fünf Minuten zurückkommst. Erst nach dieser Zeit beginnt sie wieder bei der Basis:
                </p>
                <div className="chips">
                  {[30, 60, 90, 120].map((minutes) => (
                    <button
                      key={minutes}
                      className={`chip ${settings.pauseResetMinutes === minutes ? "active" : ""}`}
                      onClick={() => updateSettings({ pauseResetMinutes: minutes })}
                    >
                      {minutes} Min
                    </button>
                  ))}
                </div>
                <p className="tiny">
                  Um Mitternacht beginnt die Stufe immer wieder bei der Basis. Bei 5 und 1 Minute Restzeit kommt
                  zusätzlich ein dezenter Hinweis.
                </p>
              </section>
            </>
          )}

          {section === "training" && (
            <>
              <section className="card">
                <span className="label">Minuten pro Wiederholung</span>
                {ACTIVITIES.map((activity) => (
                  <DraftRange
                    key={activity.id}
                    label={`${activity.emoji} ${activity.label}`}
                    value={settings.perRep[activity.id]}
                    min={1}
                    max={15}
                    step={1}
                    suffix="Min"
                    onCommit={(rate) => setRate(activity.id, rate)}
                  />
                ))}
                <PendingBanner
                  label={trainingLimit.pending?.label ?? ""}
                  left={trainingLimit.left}
                  onCancel={trainingLimit.cancel}
                />
                <p className="tiny">
                  Höhere Kurse heißen weniger Scrollen für die gleiche Arbeit. Ein höherer Kurs wird erst nach 30
                  Sekunden wirksam.
                </p>
              </section>

              <section className="card">
                <span className="label">Manuelles Training</span>
                <Range
                  label="Tagesgrenze für manuell eingetragene Minuten"
                  value={settings.manualMaxMinutes}
                  min={0}
                  max={120}
                  step={5}
                  suffix="Min"
                  onChange={(manualMaxMinutes) => updateSettings({ manualMaxMinutes })}
                />
                <p className="tiny">
                  Übungen und Kurse stehen im Tab Training unter „Manuell“. Die Grenze gilt nur für diese Einträge,
                  nicht für die Kamera.
                </p>
              </section>

              <section className="card">
                <span className="label">Liegestütz-Tiefe</span>
                <div className="chips">
                  {(Object.keys(PUSHUP_DEPTHS) as PushupDepth[]).map((id) => (
                    <button
                      key={id}
                      className={`chip ${settings.pushupDepth === id ? "active" : ""}`}
                      onClick={() => updateSettings({ pushupDepth: id })}
                    >
                      {PUSHUP_DEPTHS[id].label}
                    </button>
                  ))}
                </div>
                <p className="tiny">
                  {PUSHUP_DEPTHS[settings.pushupDepth].hint} Gilt für die Kamera; im Training lässt sich die Tiefe auch
                  umschalten.
                </p>
              </section>

              <details className="card advanced">
                <summary>Erweitert</summary>
                {native ? (
                  <>
                    <Toggle
                      label="Manuelles Zählen erlauben"
                      checked={settings.manualCount}
                      onChange={(manualCount) => updateSettings({ manualCount })}
                    />
                    <p className="tiny">
                      Standardmäßig aus. Dann zählt nur die Kamera. Wer den „+1“-Knopf wieder braucht, schaltet ihn hier
                      frei.
                    </p>
                  </>
                ) : (
                  <p className="tiny">Im Browser gibt es keine Kamera-Sperre; der Zähler bleibt sichtbar.</p>
                )}
              </details>
            </>
          )}

          {section === "limits" && (
            <>
              <section className="card">
                <span className="label">Borgen</span>
                <DraftRange
                  label="Maximale Schulden"
                  value={settings.maxDebt}
                  min={0}
                  max={240}
                  step={15}
                  suffix="Min"
                  onCommit={setMaxDebt}
                />
                <PendingBanner
                  label={debtLimit.pending?.label ?? ""}
                  left={debtLimit.left}
                  onCancel={debtLimit.cancel}
                />
                <p className="tiny">
                  Bei 0 funktioniert „15 Min borgen“ nie. Geborgte Minuten fehlen am nächsten Tag — genau einmal. Ein
                  höheres Limit wird erst nach 30 Sekunden wirksam.
                </p>
              </section>

              <section className="card">
                <span className="label">Nachtsperre</span>
                <Toggle
                  label="Nachts gesperrt"
                  checked={settings.quietEnabled}
                  onChange={(quietEnabled) => updateSettings({ quietEnabled })}
                />
                <div className="hour-pair">
                  <HourSelect
                    label="von"
                    value={settings.quietStart}
                    onChange={(quietStart) => updateSettings({ quietStart })}
                  />
                  <MinuteSelect
                    label="Minute"
                    value={settings.quietStartMinute}
                    onChange={(quietStartMinute) => updateSettings({ quietStartMinute })}
                  />
                </div>
                <div className="hour-pair">
                  <HourSelect
                    label="bis"
                    value={settings.quietEnd}
                    onChange={(quietEnd) => updateSettings({ quietEnd })}
                  />
                  <MinuteSelect
                    label="Minute"
                    value={settings.quietEndMinute}
                    onChange={(quietEndMinute) => updateSettings({ quietEndMinute })}
                  />
                </div>
                <Toggle
                  label="Schulzeit komplett gesperrt"
                  checked={settings.schoolEnabled}
                  onChange={(schoolEnabled) => updateSettings({ schoolEnabled })}
                />
                <div className="hour-pair">
                  <HourSelect
                    label="von"
                    value={settings.schoolStart}
                    onChange={(schoolStart) => updateSettings({ schoolStart })}
                  />
                  <MinuteSelect
                    label="Minute"
                    value={settings.schoolStartMinute}
                    onChange={(schoolStartMinute) => updateSettings({ schoolStartMinute })}
                  />
                </div>
                <div className="hour-pair">
                  <HourSelect
                    label="bis"
                    value={settings.schoolEnd}
                    onChange={(schoolEnd) => updateSettings({ schoolEnd })}
                  />
                  <MinuteSelect
                    label="Minute"
                    value={settings.schoolEndMinute}
                    onChange={(schoolEndMinute) => updateSettings({ schoolEndMinute })}
                  />
                </div>
                <p className="tiny">
                  Standard ist 23:00–07:00, Minuten zählen mit. In diesen Fenstern hilft auch Borgen nicht, und
                  Training schaltet nichts frei – nur Atmen und Schließen. Das Fenster gilt auch mitten in der Nutzung
                  und beginnt ohne dein Zutun. Der Party-Modus pausiert die Nachtsperre für seine Zeit.
                </p>
              </section>
            </>
          )}

          {section === "goals" && (
            <>
              <section className="card">
                <span className="label">Dein Satz</span>
                <p className="note">
                  Er steht auf dem Sperrbild, in der Pause beim Öffnen und in der Nachtsperre – groß und ruhig.
                </p>
                <textarea
                  className="reason-input"
                  maxLength={120}
                  rows={3}
                  value={settings.reason}
                  placeholder="Ich will mehr Zeit für …"
                  aria-label="Dein Warum-Satz"
                  onChange={(event) => updateSettings({ reason: event.target.value })}
                />
                {native && (
                  <div className="row-gap">
                    <button
                      className="btn"
                      onClick={() =>
                        void pickReasonImage().then((custom) => {
                          if (custom) setReasonImage(true);
                        })
                      }
                    >
                      Warum-Bild wählen
                    </button>
                    <button
                      className="btn ghost"
                      disabled={!reasonImage}
                      onClick={() => void clearReasonImage().then(() => setReasonImage(false))}
                    >
                      Ohne Bild
                    </button>
                  </div>
                )}
                <p className="tiny">
                  Das Bild wird verkleinert und bleibt auf diesem Gerät. Ohne eigenes Bild gilt dein Sperrbild.
                </p>
              </section>

              <section className="card">
                <span className="label">Serie &amp; Tagesziel</span>
                <Toggle
                  label="Serie auf dem Home-Screen zeigen"
                  checked={settings.goalEnabled}
                  onChange={(goalEnabled) => updateSettings({ goalEnabled })}
                />
                <p className="tiny">
                  Das Ziel ist jeden Tag dasselbe: unter deinem eigenen Limit bleiben. Die beste Serie wird gespeichert.
                </p>
                <Toggle
                  label="Joker-Tag: ein verpasster Tag pro Woche"
                  checked={settings.jokerEnabled}
                  onChange={(jokerEnabled) => updateSettings({ jokerEnabled })}
                />
                <p className="tiny">
                  Der erste Tag über dem Limit in einer Woche (Montag bis Sonntag) bricht die Serie nicht. Er zählt
                  nicht als Tag dazu, und ein zweiter verpasster Tag in derselben Woche beendet die Serie. Im Kalender
                  ist er markiert.
                </p>
              </section>

              <section className="card">
                <span className="label">Wochenbilanz</span>
                <Range
                  label="Dein Schnitt vor der App"
                  value={settings.baselineMinutes}
                  min={60}
                  max={360}
                  step={1}
                  suffix="Min/Tag"
                  onChange={(baselineMinutes) => updateSettings({ baselineMinutes })}
                />
                <Range
                  label="Eine Folge deiner Serie"
                  value={settings.episodeMinutes}
                  min={15}
                  max={90}
                  step={5}
                  suffix="Min"
                  onChange={(episodeMinutes) => updateSettings({ episodeMinutes })}
                />
                <p className="tiny">
                  Daraus wird „Diese Woche 6 Std. weniger als dein Schnitt“ und „= 4 Folgen deiner Serie“.
                </p>
              </section>

              <section className="card">
                <span className="label">Alternativen</span>
                <p className="note">
                  Fünf Wörter, die auf dem Sperrbild und bei „Langeweile“ zum Lernen angeboten werden – eine pro Zeile.
                </p>
                <textarea
                  className="reason-input vocab-input"
                  rows={5}
                  value={settings.vocab.join("\n")}
                  placeholder="danke\nbitte\nheute"
                  aria-label="Vokabeln"
                  onChange={(event) =>
                    updateSettings({
                      vocab: event.target.value
                        .split("\n")
                        .map((word) => word.trim())
                        .filter(Boolean)
                        .slice(0, 5),
                    })
                  }
                />
                <Range
                  label="Gutschrift pro Alternative"
                  value={settings.altBonus}
                  min={0}
                  max={5}
                  step={1}
                  suffix="Min"
                  onChange={(altBonus) => updateSettings({ altBonus })}
                />
                <p className="tiny">
                  Atmen gibt immer 0 Min. Die Gutschrift ist frei und wird nie zu Schulden; Training zahlt wie immer.
                </p>
              </section>
            </>
          )}

          {section === "learn" && (
            <>
              <section className="card">
                <Toggle
                  label="Vietnamesisch-Kurs"
                  checked={settings.learnEnabled}
                  onChange={(learnEnabled) => updateSettings({ learnEnabled })}
                />
                <p className="note">
                  Kurze Einheiten für den Alltag: Wörter und Sätze hören, lesen, wiederholen. Der Lernbereich liegt auf
                  der Startseite und ändert nichts am Zeitkonto.
                </p>
                <Range
                  label="Neue Wörter pro Tag"
                  value={settings.learnNewPerDay}
                  min={3}
                  max={10}
                  step={1}
                  suffix="Wörter"
                  onChange={(learnNewPerDay) => updateSettings({ learnNewPerDay })}
                />
                <p className="tiny">
                  Dazu kommen bis zu zehn fällige Wiederholungen, höchstens 15 Aufgaben pro Tag.
                </p>
              </section>

              <section className="card">
                <span className="label">Erinnerung</span>
                <HourSelect
                  label="Täglich um"
                  value={settings.learnReminderHour}
                  onChange={(learnReminderHour) => updateSettings({ learnReminderHour })}
                />
                <p className="tiny">
                  Leiser Kanal „Lernen“, ohne Ton. Android 13 fragt beim ersten Einschalten nach der Erlaubnis. Ist das
                  Tagespensum schon geschafft, bleibt die heutige Erinnerung aus. Genau zur Minute muss sie nicht
                  kommen.
                </p>
                <Toggle
                  label="Wochenrückblick am Sonntag"
                  checked={settings.weeklySummary}
                  onChange={(weeklySummary) => updateSettings({ weeklySummary })}
                />
                {settings.weeklySummary && (
                  <HourSelect
                    label="Sonntags um"
                    value={settings.weeklySummaryHour}
                    onChange={(weeklySummaryHour) => updateSettings({ weeklySummaryHour })}
                  />
                )}
                <p className="tiny">
                  Eine leise Nachricht auf dem Kanal „Woche“ mit der genutzten und verdienten Zeit der letzten sieben
                  Tage. Nur auf dem Handy.
                </p>
              </section>

              <section className="card">
                <span className="label">Aussprache</span>
                <Range
                  label="Sprechtempo"
                  value={settings.learnTtsRate}
                  min={0.6}
                  max={1}
                  step={0.05}
                  suffix="×"
                  onChange={(learnTtsRate) =>
                    updateSettings({ learnTtsRate: Math.round(learnTtsRate * 100) / 100 })
                  }
                />
                <p className="tiny">
                  Gesprochen wird mit der vietnamesischen Stimme des Geräts. Fehlt sie, zeigt der Lernbereich, wo sich
                  die Stimme in Android nachinstallieren lässt.
                </p>
                <Toggle
                  label="Drei fällige Vokabeln auf dem Sperrbild"
                  checked={settings.learnVocabAlt}
                  onChange={(learnVocabAlt) => updateSettings({ learnVocabAlt })}
                />
                <p className="tiny">
                  Statt der fünf freien Wörter zeigt die Alternative bei „Langeweile“ drei fällige Vietnamesisch-Wörter.
                  Die Gutschrift bleibt die bestehende Alternative ({settings.altBonus} Min).
                </p>
              </section>

              <section className="card danger-card">
                <span className="label">Fortschritt</span>
                <p className="note">Löscht Boxen, fällige Tage und die Lern-Serie. Am Zeitkonto ändert das nichts.</p>
                <DangerAction
                  label="Lernfortschritt zurücksetzen"
                  question="Willst du wirklich alle Lernboxen und die Serie löschen?"
                  confirm="Ja, Fortschritt löschen"
                  onConfirm={() => resetLearnProgress()}
                />
              </section>
            </>
          )}

          {section === "math" && (
            <>
              <section className="card">
                <span className="label">Arten</span>
                <p className="note">
                  Jede eingeschaltete Art kann in einer Runde vorkommen. Mindestens eine bleibt an.
                </p>
                <div className="chips">
                  {MATH_KINDS.map((kind) => (
                    <button
                      key={kind.id}
                      className={`chip ${settings.mathKinds.includes(kind.id) ? "active" : ""}`}
                      onClick={() => {
                        const on = settings.mathKinds.includes(kind.id);
                        const next = on
                          ? settings.mathKinds.filter((entry) => entry !== kind.id)
                          : [...settings.mathKinds, kind.id];
                        if (next.length > 0) updateSettings({ mathKinds: next });
                      }}
                    >
                      {kind.label}
                    </button>
                  ))}
                </div>
              </section>

              <section className="card">
                <span className="label">Schwierigkeit</span>
                <div className="chips">
                  {(Object.keys(MATH_DIFFICULTY_LABEL) as MathDifficulty[]).map((level) => (
                    <button
                      key={level}
                      className={`chip ${settings.mathDifficulty === level ? "active" : ""}`}
                      onClick={() => updateSettings({ mathDifficulty: level })}
                    >
                      {MATH_DIFFICULTY_LABEL[level]}
                    </button>
                  ))}
                </div>
                <p className="tiny">
                  Leicht: Plus und Minus bis 50, Mal bis 10×10. Normal: bis 100, Mal bis 12×12. Schwer: größere
                  Zahlen. Geteilt geht immer ganzzahlig auf, nie durch null.
                </p>
              </section>

              <section className="card">
                <span className="label">Runde</span>
                <div className="chips">
                  {MATH_SECONDS.map((seconds) => (
                    <button
                      key={seconds}
                      className={`chip ${settings.mathSeconds === seconds ? "active" : ""}`}
                      onClick={() => updateSettings({ mathSeconds: seconds })}
                    >
                      {seconds / 60} Min
                    </button>
                  ))}
                </div>
                <Range
                  label="Richtige für eine Minute"
                  value={settings.mathPerCorrect}
                  min={1}
                  max={20}
                  step={1}
                  suffix="richtig"
                  onChange={(mathPerCorrect) => updateSettings({ mathPerCorrect })}
                />
                <Range
                  label="Höchstens am Tag"
                  value={settings.mathMaxMinutes}
                  min={0}
                  max={30}
                  step={1}
                  suffix={settings.mathMaxMinutes === 0 ? "aus" : "Min"}
                  onChange={(mathMaxMinutes) => updateSettings({ mathMaxMinutes })}
                />
                <p className="tiny">
                  Jede richtige Antwort zählt sofort. Nach dem Ende steht die Zahl der richtigen Aufgaben und die
                  Gutschrift da. Ist die Obergrenze erreicht, übt das Spiel weiter, ohne Minuten zu geben.
                </p>
              </section>

              <section className="card">
                <span className="label">Nach der Atempause</span>
                <div className="chips">
                  {(
                    [
                      { id: "auto", label: "Automatisch" },
                      { id: "direct", label: "Direkt entscheiden" },
                      { id: "task", label: "Erst eine Aufgabe" },
                    ] as const
                  ).map((choice) => (
                    <button
                      key={choice.id}
                      className={`chip ${settings.afterBreath === choice.id ? "active" : ""}`}
                      onClick={() => updateSettings({ afterBreath: choice.id })}
                    >
                      {choice.label}
                    </button>
                  ))}
                </div>
                <p className="tiny">
                  „Automatisch“ zeigt die Auswahl nach dem Atmen, wenn weniger als 10 Minuten übrig sind. Sonst kommt
                  „Weiterschauen“ direkt.
                </p>
                <Range
                  label="Wartezeit ab dem 3. Borgen"
                  value={settings.borrowWaitSeconds}
                  min={0}
                  max={60}
                  step={5}
                  suffix={settings.borrowWaitSeconds === 0 ? "aus" : "Sek"}
                  onChange={(borrowWaitSeconds) => updateSettings({ borrowWaitSeconds })}
                />
                <p className="tiny">
                  Gilt für das Borgen auf dem Sperrbild. Bei 0 ist es sofort möglich, solange das Schuldenlimit es
                  erlaubt.
                </p>
              </section>

              <section className="card">
                <Toggle
                  label="Falsche Antwort wiederholen"
                  checked={settings.mathRepeatWrong}
                  onChange={(mathRepeatWrong) => updateSettings({ mathRepeatWrong })}
                />
                <p className="tiny">
                  An: dieselbe Aufgabe bleibt nach einem Fehler stehen. Aus (Standard): die nächste Aufgabe kommt.
                </p>
              </section>
            </>
          )}

          {section === "account" && (
            <>
              <PinSection saved={settings.pin} protect={protect} onChange={(pin) => updateSettings({ pin })} />

              <section className="card">
                <div className="row-between">
                  <span className="label">Party-Modus</span>
                  <span className="label dim">{partySummary(settings)}</span>
                </div>
                <p className="note">
                  Die Party-Regel lässt sich nur hier ändern – mit PIN, wenn einer gesetzt ist. Feste Längen: 2, 4 oder 6
                  Stunden.
                </p>
                <DraftRange
                  label="Partys pro Woche"
                  value={settings.partyMaxPerWeek}
                  min={0}
                  max={7}
                  step={1}
                  suffix="×"
                  onCommit={(partyMaxPerWeek) =>
                    protect(() => updateSettings({ partyMaxPerWeek }), "Party-Regel ändern")
                  }
                />
                <p className="tiny">
                  Die Party zählt nicht als Schulden und bricht die Serie nicht. Sie erscheint in der Statistik als
                  Party-Zeit.
                </p>
              </section>

              {SHOW_GOOGLE_CARD && (
              <section className="card">
                <span className="label">Google</span>
                {!gmailConfigured() ? (
                  <>
                    <p className="note">
                      Dieses Build hat keine Web-Client-ID. „E-Mails aufräumen“ erscheint nicht.
                    </p>
                    <p className="tiny">
                      Die Anmeldung braucht ein Google-Cloud-Projekt mit zwei OAuth-Clients (Webanwendung und Android).
                      Die Web-Client-ID steht in der Repository-Variable VITE_GMAIL_WEB_CLIENT_ID. Die Anleitung steht in
                      docs/gmail-setup.md.
                    </p>
                  </>
                ) : google?.connected ? (
                  <>
                    <p className="note">Verbunden mit {google.email}.</p>
                    <p className="tiny">Am Tor und unter „Zeit zurückholen“ erscheint jetzt die Mail-Option.</p>
                    <button
                      className="btn ghost"
                      disabled={googleBusy}
                      onClick={() =>
                        protect(() => {
                          setGoogleBusy(true);
                          setGoogleNote("");
                          void gmailSignOut()
                            .then((next) => setGoogle(next))
                            .finally(() => setGoogleBusy(false));
                        }, "Google trennen")
                      }
                    >
                      Google trennen
                    </button>
                  </>
                ) : (
                  <>
                    <p className="note">
                      Noch nicht verbunden. Ohne Verbindung bleibt die Mail-Option verborgen.
                    </p>
                    <button
                      className="btn primary"
                      disabled={googleBusy || !native}
                      onClick={() => {
                        setGoogleBusy(true);
                        setGoogleNote("");
                        void gmailSignIn()
                          .then((next) => {
                            if (next) setGoogle(next);
                          })
                          .catch((error) => setGoogleNote(gmailError(error)))
                          .finally(() => setGoogleBusy(false));
                      }}
                    >
                      {googleBusy ? "Google wird gefragt …" : "Google verbinden"}
                    </button>
                    {!native && <p className="tiny">Die Anmeldung geht nur in der Android-App.</p>}
                  </>
                )}
                {googleNote && <p className="tiny neg">{googleNote}</p>}
                {native && (
                  <>
                    <button className="btn" disabled={googleDiagBusy} onClick={runGoogleDiagnose}>
                      {googleDiagBusy ? "Google wird geprüft …" : "Google-Verbindung prüfen"}
                    </button>
                    {googleDiag && (
                      <ul className="diag-list">
                        {googleDiag.steps.length === 0 && <li className="diag-bad">❌ Keine Antwort von der Google-Prüfung.</li>}
                        {googleDiag.steps.map((step) => (
                          <li key={step.key} className={step.ok ? "diag-ok" : "diag-bad"}>
                            <b>{step.ok ? "✅" : "❌"} {step.label}</b>
                            <span className="tiny"> {step.detail}</span>
                          </li>
                        ))}
                      </ul>
                    )}
                  </>
                )}

                <Range
                  label="Mails pro Weg"
                  value={settings.mailCount}
                  min={3}
                  max={10}
                  step={1}
                  suffix="Mails"
                  onChange={(mailCount) => updateSettings({ mailCount })}
                />
                <div className="chips">
                  {(
                    [
                      { id: "inbox", label: "Posteingang" },
                      { id: "promotions", label: "Nur Werbung" },
                      { id: "old30", label: "Älter als 30 Tage" },
                    ] as const
                  ).map((choice) => (
                    <button
                      key={choice.id}
                      className={`chip ${settings.mailFilter === choice.id ? "active" : ""}`}
                      onClick={() => updateSettings({ mailFilter: choice.id })}
                    >
                      {choice.label}
                    </button>
                  ))}
                </div>
                <p className="tiny">
                  Eine bearbeitete Mail gibt 20 Sekunden, als ganze Minuten. Höchstens 10 Minuten am Tag. Löschen
                  verschiebt nur in den Papierkorb.
                </p>
              </section>
              )}

              <section className="card">
                <span className="label">Android-Wächter</span>
                {!native ? (
                  <p className="note">
                    TikTok, Instagram und YouTube blockieren geht nur in der installierten Android-App. Lade die APK
                    über den Knopf unten und richte sie hier ein.
                  </p>
                ) : !guard ? (
                  <p className="note">Prüfe Berechtigungen …</p>
                ) : (
                  <>
                    <div className="rep-row">
                      <span>Nutzungszugriff</span>
                      <b>{guard.usageAccess ? "erlaubt" : "fehlt"}</b>
                    </div>
                    <div className="rep-row">
                      <span>Über anderen Apps zeichnen</span>
                      <b>{guard.overlay ? "erlaubt" : "fehlt"}</b>
                    </div>
                    <div className="rep-row">
                      <span>Wächter läuft</span>
                      <b>{guard.running ? "ja" : "nein"}</b>
                    </div>
                    <div className="row-gap">
                      <button className="btn" onClick={() => void openUsageSettings()}>
                        Nutzungszugriff
                      </button>
                      <button className="btn" onClick={() => void openOverlaySettings()}>
                        Über Apps zeichnen
                      </button>
                    </div>
                    {guard.running ? (
                      <button
                        className="btn ghost"
                        onClick={() =>
                          protect(
                            () => void stopGuard().then(() => guardStatus().then(setGuard)),
                            "Sperre ausschalten",
                          )
                        }
                      >
                        Wächter stoppen
                      </button>
                    ) : (
                      <button
                        className="btn primary"
                        onClick={() => {
                          tapFeedback(12);
                          void startGuard();
                        }}
                      >
                        Wächter starten
                      </button>
                    )}
                    <p className="tiny">
                      Der Wächter zählt nur die Apps in deinen Gruppen, sperrt sie, wenn das Konto leer ist, und legt die
                      Pausen aus den Abschnitten oben ein. Beide Berechtigungen sind nötig.
                    </p>
                  </>
                )}
              </section>

              {native && (
                <section className="card">
                  <div className="row-between">
                    <span className="label">Sperrbild</span>
                    <span className="label dim">{customImage ? "eigenes Bild" : "Standard"}</span>
                  </div>
                  <p className="note">Wird auf 1600 px verkleinert und nur auf dem Gerät gespeichert.</p>
                  <div className="row-gap">
                    <button
                      className="btn"
                      onClick={() =>
                        void pickLockImage().then((custom) => {
                          if (custom) setCustomImage(true);
                        })
                      }
                    >
                      Sperrbild wählen
                    </button>
                    <button
                      className="btn ghost"
                      disabled={!customImage}
                      onClick={() => void clearLockImage().then(() => setCustomImage(false))}
                    >
                      Standard
                    </button>
                  </div>
                </section>
              )}

              <section className="card">
                <span className="label">App installieren / aktualisieren</span>
                <p className="note">Die APK liegt direkt auf der Seite — kein Release, keine Quellcode-Datei.</p>
                <p className="tiny">
                  App-Stand: {typeof __APP_BUILD__ === "string" ? new Date(__APP_BUILD__).toLocaleString("de-DE") : "unbekannt"}
                </p>
                <a className="btn primary download-apk" href={apkUrl} download="social-media-killer.apk">
                  ⬇ APK herunterladen
                </a>
                {onInstall && (
                  <button className="btn ghost" onClick={onInstall}>
                    Zum Startbildschirm hinzufügen
                  </button>
                )}
              </section>

              <section className="card danger-card">
                <span className="label">Konto zurücksetzen</span>
                <p className="note">
                  Löscht alte geborgte Minuten und Schulden, ohne Training und Statistik anzutasten. Nützlich nach dem
                  Update von der alten Doppel-Rechnung.
                </p>
                <DangerAction
                  label="Konto zurücksetzen"
                  question="Willst du wirklich deine Schulden löschen?"
                  confirm="Ja, Schulden löschen"
                  onConfirm={() => {
                    void resetGuardAccount();
                    resetAccount();
                    markAccountReset();
                  }}
                />
              </section>

              <section className="card danger-card">
                <span className="label">Daten</span>
                <p className="note">Alles liegt nur auf diesem Gerät. Nichts wird hochgeladen.</p>
                <div className="row-gap">
                  <DangerAction
                    label="Heute zurücksetzen"
                    question="Willst du wirklich den heutigen Tag löschen?"
                    confirm="Ja, heute löschen"
                    onConfirm={resetToday}
                  />
                  <DangerAction
                    label="Alles löschen"
                    question="Willst du wirklich alles löschen? Training und Statistik sind dann weg."
                    confirm="Ja, alles löschen"
                    onConfirm={eraseEverything}
                  />
                </div>
                <span className="label backup-label">Sicherung</span>
                <p className="note">
                  Speichert Einstellungen, Tage, Training und Lernen als JSON-Datei. Kein Google-Token, nichts vom
                  Wächter-Konto.
                </p>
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
              </section>

              {native && <GuardDebugCard />}
            </>
          )}

          {section === "notion" && (
            <>
              <section className="card">
                <span className="label">Notion-Sync</span>
                <p className="note">
                  Ein Eintrag pro Tag in deiner Notion-Datenbank. Die App legt fehlende Spalten an und aktualisiert den
                  Eintrag des Tages, statt einen zweiten anzulegen.
                </p>
                <p className="tiny">Datenbank-ID: {NOTION_DB_ID}</p>
                <input
                  className="reason-input notion-token"
                  type="password"
                  autoComplete="off"
                  spellCheck={false}
                  value={notionValue}
                  placeholder="Notion-Token einfügen"
                  aria-label="Notion-Token"
                  onChange={(event) => setNotionValue(event.target.value)}
                />
                <div className="row-gap">
                  <button className="btn primary" disabled={notionBusy} onClick={saveNotion}>
                    Token speichern
                  </button>
                  <button className="btn" disabled={!notionValue.trim() || notionBusy} onClick={testNotion}>
                    {notionBusy ? "Notion wird gefragt …" : "Verbindung testen"}
                  </button>
                  <button className="btn" disabled={!notionSaved || notionBusy} onClick={syncNotionNow}>
                    Jetzt synchronisieren
                  </button>
                  <button className="btn ghost" disabled={!notionSaved || notionBusy} onClick={removeNotion}>
                    Token löschen
                  </button>
                </div>
                {notionNote && <p className="tiny">{notionNote}</p>}
                <div className="row-gap">
                  <button className="btn ghost" disabled={!notionValue.trim() || notionBusy} onClick={showNotionDatabases}>
                    Datenbanken anzeigen
                  </button>
                </div>
                {notionList && notionList.length > 0 && (
                  <div>
                    <p className="tiny">Diese Datenbanken sieht der Token (Diagnose, nur zum Nachschauen):</p>
                    {notionList.map((db) => (
                      <p className="tiny" key={db.id}>
                        <strong>{db.title}</strong> — {db.id}
                      </p>
                    ))}
                  </div>
                )}
                <p className="tiny">
                  Der Token bleibt nur auf diesem Gerät und wird nie in eine Sicherung geschrieben. Die App
                  synchronisiert einmal pro Tag automatisch den heutigen Eintrag.
                </p>
              </section>

              <section className="card">
                <span className="label">Spalten</span>
                <p className="note">
                  Die App schreibt in die vorhandenen Spalten: Tag, Datum, Social-Media-Zeit (Min), Limit (Min), Unter
                  Limit, Verdient (Min), Geborgt (Min), Schulden (Min), Liegestütze, Kniebeugen, Klimmzüge, Geöffnet,
                  Doch nicht, Party (Min), Späteste Uhrzeit, Serie (Tage) und Notiz.
                </p>
                <p className="tiny">
                  Neue Spalten legt die App nur an, wenn „Manuell (Min)“ oder „Vietnamesisch richtig“ fehlen. Andere
                  Spalten wie „Genutzt“ werden nie doppelt angelegt. „Notiz“ hält den letzten „Warum?“-Grund des Tages.
                  Die Einrichtung steht in docs/notion-sync.md.
                </p>
              </section>

              <section className="card">
                <span className="label">Daily Plan</span>
                <p className="note">
                  Link zu einer Notion-Seite oder Aufgaben-Datenbank einfügen. Die App liest sie mit demselben Token,
                  zeigt die offenen Punkte auf dem Startbildschirm unter „Heute“ und kann sie hier abhaken.
                </p>
                <input
                  className="reason-input"
                  type="url"
                  autoComplete="off"
                  spellCheck={false}
                  value={planSource}
                  placeholder="Notion-Link oder 32-stellige ID"
                  aria-label="Daily Plan Link oder ID"
                  onChange={(event) => setPlanSource(event.target.value)}
                />
                <p className="tiny">
                  Datenbank-Aufgaben: Name der Erledigt-Spalte (Checkbox oder Status) und der Datum-Spalte. Leer lassen
                  heißt: automatisch aus dem Schema suchen.
                </p>
                <input
                  className="reason-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={planDone}
                  placeholder="Erledigt-Spalte, z. B. Erledigt"
                  aria-label="Erledigt-Spalte"
                  onChange={(event) => setPlanDone(event.target.value)}
                />
                <input
                  className="reason-input"
                  type="text"
                  autoComplete="off"
                  spellCheck={false}
                  value={planDate}
                  placeholder="Datum-Spalte, z. B. Datum (leer = automatisch)"
                  aria-label="Datum-Spalte"
                  onChange={(event) => setPlanDate(event.target.value)}
                />
                <div className="row-gap">
                  <button className="btn primary" disabled={planBusy} onClick={savePlan}>
                    {planBusy ? "Plan wird geladen …" : "Plan speichern & laden"}
                  </button>
                  <button className="btn ghost" onClick={dropPlanCache}>
                    Plan-Cache leeren
                  </button>
                </div>
                {planNote && <p className="tiny">{planNote}</p>}
                <p className="tiny">
                  Der Plan-Link wird in der Sicherung gespeichert, der Notion-Token nie. Zwischengespeichert:
                  {" "}
                  {(() => {
                    const cache = readPlanCache();
                    if (!cache) return "noch nichts";
                    return `${cache.items.length} Punkte, Stand ${new Date(cache.fetchedAt).toLocaleString()}`;
                  })()}
                </p>
                {(() => {
                  const diag = readPlanCache()?.diag;
                  return diag ? <p className="tiny">Gelesen: {diag}</p> : null;
                })()}
                {guardPlan && <p className="tiny">Hintergrund-Dienst: {guardPlan}</p>}

                <Toggle
                  label="Aufgabe aus Notion unter „Zeit zurückholen“ anbieten"
                  checked={settings.planWay}
                  onChange={(planWay) => updateSettings({ planWay })}
                />
                <Range
                  label="Minuten pro bestätigter Aufgabe"
                  value={settings.planBonus}
                  min={0}
                  max={10}
                  step={1}
                  suffix="Min"
                  onChange={(planBonus) => updateSettings({ planBonus })}
                />
                <Range
                  label="Tageslimit für Notion-Aufgaben"
                  value={settings.planMaxMinutes}
                  min={0}
                  max={60}
                  step={1}
                  suffix="Min"
                  onChange={(planMaxMinutes) => updateSettings({ planMaxMinutes })}
                />
                {(() => {
                  const openTasks = openPlanItems(readPlanCache()?.items ?? []);
                  if (openTasks.length === 0) return null;
                  return (
                    <>
                      <span className="label">Zeit pro Aufgabe</span>
                      <p className="tiny">
                        Jede Aufgabe kann ihre eigene Zeit geben. Ohne eigene Einstellung gilt „Minuten pro bestätigter
                        Aufgabe“ oben.
                      </p>
                      <div className="plan-min-list">
                        {openTasks.slice(0, 20).map((item) => {
                          const own = settings.planTaskMinutes?.[item.id];
                          const value = own ?? settings.planBonus;
                          const set = (next: number) =>
                            updateSettings({
                              planTaskMinutes: {
                                ...(settings.planTaskMinutes ?? {}),
                                [item.id]: Math.max(0, Math.min(30, next)),
                              },
                            });
                          return (
                            <div className="plan-min-row" key={item.id}>
                              <span className="plan-min-name">{item.text}</span>
                              <span className="plan-min-step">
                                <button
                                  className="plan-min-btn"
                                  aria-label="Eine Minute weniger"
                                  disabled={value <= 0}
                                  onClick={() => set(value - 1)}
                                >
                                  −
                                </button>
                                <b>{value} Min</b>
                                <button
                                  className="plan-min-btn"
                                  aria-label="Eine Minute mehr"
                                  disabled={value >= 30}
                                  onClick={() => set(value + 1)}
                                >
                                  +
                                </button>
                              </span>
                            </div>
                          );
                        })}
                      </div>
                    </>
                  );
                })()}
                <p className="tiny">
                  Jede Aufgabe zahlt nur einmal am Tag. Gutschrift gibt es nur, wenn Notion das Abhaken bestätigt.
                  Offline ist der Knopf grau mit kurzem Grund.
                </p>
              </section>
            </>
          )}
        </>
      )}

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
