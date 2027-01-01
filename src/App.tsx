import { useEffect, useMemo, useState } from "react";
import { HomeView } from "./views/Home";
import { TrainView } from "./views/Train";
import { StatsView } from "./views/Stats";
import { SettingsView } from "./views/Settings";
import { LearnView } from "./views/Learn";
import { TasksView } from "./views/Tasks";
import { SoundsView } from "./views/Sounds";
import { MoreView } from "./views/More";
import { GlobalSearch } from "./components/GlobalSearch";
import { VI_ITEMS } from "./data/vi";
import { ACTIVITIES } from "./lib/types";
import { buildDayPlan, vocabAlternative } from "./lib/learn";
import { listSounds } from "./lib/sounds";
import { openPlanItems, readPlanCache } from "./lib/dailyPlan";
import { setBackgroundEnabled } from "./lib/soundPlayer";
import { scheduleLearnReminder, watchLearnTap } from "./lib/learnNotify";
import { cancelWeeklySummary, scheduleWeeklySummary } from "./lib/weeklyNotify";
import { markNotionAuto, notionAutoDue, notionConfigured, notionToken, syncNotion } from "./lib/notion";
import { refreshDailyPlan } from "./lib/dailyPlan";
import { BreathBreak } from "./components/BreathBreak";
import { FirstPinPrompt } from "./components/FirstPin";
import {
  dayKey,
  daysAgo,
  learnAnswer,
  markAccountReset,
  needsAccountReset,
  resetAccount,
  todayOf,
  useApp,
} from "./lib/store";
import {
  configureGuard,
  guardStats,
  guardStatus,
  isNativeApp,
  refreshGuard,
  resetGuardAccount,
  startGuard,
  syncPlanToGuard,
  takeLearnAnswers,
  takeOpenTab,
} from "./lib/guard";
import { markPinPromptSeen, pinPromptSeen, shouldOfferPin } from "./lib/safety";

type Tab = "home" | "train" | "learn" | "more" | "stats" | "settings" | "tasks" | "sounds";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

/** Four tabs: Zeit, Training, Lernen, Mehr. Everything else lives under Mehr. */
const TABS: { id: Tab; label: string; path: string }[] = [
  { id: "home", label: "Zeit", path: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" },
  { id: "train", label: "Training", path: "M4 14h2V10H4v4Zm14 0h2V10h-2v4ZM6 12h12M2 12h2m16 0h2" },
  { id: "learn", label: "Lernen", path: "M4 6h16M4 12h10M4 18h7M18 15l2 2-2 2" },
  { id: "more", label: "Mehr", path: "M4 7h16M4 12h16M4 17h16" },
];

const MORE_TABS: Tab[] = ["more", "stats", "settings", "tasks", "sounds"];

const NAV_HINT_KEY = "smk.navHint.v2";

function navHintSeen(): boolean {
  try {
    return localStorage.getItem(NAV_HINT_KEY) === "done";
  } catch {
    return true;
  }
}

function markNavHintSeen(): void {
  try {
    localStorage.setItem(NAV_HINT_KEY, "done");
  } catch {
    // private mode: the hint simply comes back next start
  }
}

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [navHint, setNavHint] = useState(() => !navHintSeen());
  const [cameraRequest, setCameraRequest] = useState(0);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  // Bumped when the app comes back to the front, so the guard gets a fresh
  // ledger even if the day changed while it was in the background.
  const [ledgerPing, setLedgerPing] = useState(0);
  const [pinPrompt, setPinPrompt] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [settingFocus, setSettingFocus] = useState<{ id: string; at: number } | null>(null);
  const [zeitSignal, setZeitSignal] = useState(0);
  const [soundNames, setSoundNames] = useState<{ id: string; name: string }[]>([]);
  const state = useApp();
  const native = isNativeApp();
  const earned = todayOf(state).earned;
  const today = dayKey();
  const learnDone = state.learn.days[today]?.done === true;
  // Three due items plus wrong choices for the lock screen's vocabulary card.
  // The words the gate and the lock screen may ask. Course off or plan done:
  // empty, so the vocabulary way shows "Heute erledigt" and stays disabled.
  const learnVocab = useMemo(
    () =>
      state.settings.learnEnabled && !learnDone
        ? vocabAlternative(VI_ITEMS, state.learn.items, today)
        : { due: [], options: [] },
    [state.settings.learnEnabled, learnDone, state.learn.items, today],
  );

  // Theme: dark by default, light or follow the phone if chosen in the settings.
  useEffect(() => {
    const root = document.documentElement;
    const pref = state.settings.theme ?? "dark";
    const apply = () => {
      const light = pref === "light";
      root.dataset.theme = light ? "light" : "dark";
    };
    apply();
    if (pref !== "system" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: light)");
    const onChange = () => {
      root.dataset.theme = media.matches ? "light" : "dark";
    };
    onChange();
    media.addEventListener?.("change", onChange);
    return () => media.removeEventListener?.("change", onChange);
  }, [state.settings.theme]);

  // "Im Hintergrund weiterspielen": off stops a sound when the app hides.
  useEffect(() => {
    setBackgroundEnabled(state.settings.soundsBackground !== false);
  }, [state.settings.soundsBackground]);

  // Once, on the very first start: recommend a PIN without blocking anything.
  useEffect(() => {
    if (state.settings.pin) {
      markPinPromptSeen();
      return;
    }
    if (shouldOfferPin(state.settings.pin, pinPromptSeen())) setPinPrompt(true);
  }, []);

  useEffect(() => {
    const onPrompt = (event: Event) => {
      event.preventDefault();
      setInstallEvent(event as InstallPromptEvent);
    };
    const onInstalled = () => setInstallEvent(null);
    window.addEventListener("beforeinstallprompt", onPrompt);
    window.addEventListener("appinstalled", onInstalled);
    return () => {
      window.removeEventListener("beforeinstallprompt", onPrompt);
      window.removeEventListener("appinstalled", onInstalled);
    };
  }, []);

  useEffect(() => {
    const onVisible = () => {
      if (document.visibilityState === "visible") setLedgerPing((count) => count + 1);
    };
    document.addEventListener("visibilitychange", onVisible);
    window.addEventListener("focus", onVisible);
    return () => {
      document.removeEventListener("visibilitychange", onVisible);
      window.removeEventListener("focus", onVisible);
    };
  }, []);

  // Looping decoration is paused while the app is not on screen. Phones keep
  // the WebView alive in the background; without this the ring kept breathing.
  useEffect(() => {
    const sync = () => {
      document.documentElement.dataset.appHidden = document.visibilityState === "hidden" ? "true" : "false";
    };
    sync();
    document.addEventListener("visibilitychange", sync);
    return () => {
      document.removeEventListener("visibilitychange", sync);
      delete document.documentElement.dataset.appHidden;
    };
  }, []);

  // The search looks through sounds that live on this device; load their
  // names only while the search is open.
  useEffect(() => {
    if (!searchOpen) return;
    let alive = true;
    void listSounds()
      .then((list) => {
        if (alive) setSoundNames(list.map((sound) => ({ id: sound.id, name: sound.name })));
      })
      .catch(() => {
        if (alive) setSoundNames([]);
      });
    return () => {
      alive = false;
    };
  }, [searchOpen]);

  // A focus highlight is only for the settings page.
  useEffect(() => {
    if (tab !== "settings") setSettingFocus(null);
  }, [tab]);

  // One reminder, refreshed on every start: today unless the day is done.
  useEffect(() => {
    if (!state.settings.learnEnabled) return;
    const plan = buildDayPlan(VI_ITEMS, state.learn.items, today, state.settings.learnNewPerDay);
    void scheduleLearnReminder({
      hour: state.settings.learnReminderHour,
      doneToday: learnDone,
      newCount: Math.max(1, plan.fresh.length),
      reviewCount: plan.reviews.length + plan.practice.length,
    });
  }, [
    state.settings.learnEnabled,
    state.settings.learnReminderHour,
    state.settings.learnNewPerDay,
    learnDone,
    today,
  ]);

  // One quiet summary on Sunday evening. Re-planned on every start and data
  // change, so it always carries the newest seven days.
  useEffect(() => {
    if (!native) return;
    if (!state.settings.weeklySummary) {
      void cancelWeeklySummary();
      return;
    }
    let alive = true;
    void (async () => {
      const keys = new Set(Array.from({ length: 7 }, (_, index) => daysAgo(index)));
      let used = 0;
      let earned = 0;
      let resisted = 0;
      const days = await guardStats();
      for (const day of days) {
        if (!keys.has(day.day)) continue;
        used += day.used;
        earned += day.earned + day.earnedAlt;
        resisted += day.apps.reduce((sum, app) => sum + app.resisted, 0);
      }
      if (!alive) return;
      await scheduleWeeklySummary({ used, earned, resisted }, new Date(), state.settings.weeklySummaryHour);
    })();
    return () => {
      alive = false;
    };
  }, [native, state.settings.weeklySummary, state.settings.weeklySummaryHour, state.days, ledgerPing, today]);

  // Notion: upsert today's row once per day when a token is saved. A failed
  // try waits for the next day; the settings button can always sync again.
  useEffect(() => {
    if (!native || !notionConfigured() || !notionAutoDue(today)) return;
    markNotionAuto(today);
    void syncNotion(state, { scope: "today" });
  }, [native, today, ledgerPing, state]);

  // Daily Plan: load from Notion on app start and on resume. The cache makes
  // sure resume refreshes at most every 10 minutes. The open tasks then go
  // to the guard for "Zeit zurückholen".
  useEffect(() => {
    const settings = state.settings;
    const source = settings.notionPlan.trim();
    if (!source || !notionToken()) return;
    const load = (force: boolean) => {
      void refreshDailyPlan({
        source,
        doneProp: settings.notionPlanDoneProp,
        dateProp: settings.notionPlanDateProp,
        force,
      }).then(() => syncPlanToGuard(settings));
    };
    load(false);
    const onVisible = () => {
      if (document.visibilityState === "visible") load(false);
    };
    document.addEventListener("visibilitychange", onVisible);
    return () => document.removeEventListener("visibilitychange", onVisible);
  }, [state.settings.notionPlan, state.settings.notionPlanDoneProp, state.settings.notionPlanDateProp]);

  // Bonus, daily cap and the on/off switch reach the guard without a refresh.
  useEffect(() => {
    void syncPlanToGuard(state.settings);
  }, [
    state.settings.planBonus,
    state.settings.planMaxMinutes,
    state.settings.planWay,
    state.settings.planTaskMinutes,
    state.settings.notionPlan,
  ]);

  // A tap on the study reminder lands on the learning view.
  useEffect(() => {
    let stop: (() => void) | null = null;
    let cancelled = false;
    void watchLearnTap(() => setTab("learn")).then((off) => {
      if (cancelled) off();
      else stop = off;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  // Answers given on the lock screen are queued in the guard; they become
  // Leitner boxes here, so there is only one place that grades a word.
  useEffect(() => {
    if (!native) return;
    let alive = true;
    void (async () => {
      const answers = await takeLearnAnswers();
      if (!alive) return;
      for (const answer of answers) learnAnswer(answer.id, answer.correct);
    })();
    return () => {
      alive = false;
    };
  }, [native, today, ledgerPing]);

  // "Trainieren" on the lock screen opens the camera right away; a shared clip
  // opens the sound area; the app shortcut "Zeit holen" opens the sheet.
  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    const check = async () => {
      const request = await takeOpenTab();
      if (cancelled) return;
      if (request === "sounds") setTab("sounds");
      if (request === "train") {
        setTab("train");
        setCameraRequest((count) => count + 1);
      }
      if (request === "zeit") {
        setTab("home");
        setZeitSignal((count) => count + 1);
      }
    };
    void check();
    const id = setInterval(() => void check(), 2000);
    return () => {
      cancelled = true;
      clearInterval(id);
    };
  }, [native]);

  // The guard is the only account in the Android app. We hand it the groups
  // and today's earned minutes, and read everything else back from it.
  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    void (async () => {
      if (needsAccountReset()) {
        await resetGuardAccount();
        if (cancelled) return;
        resetAccount();
        markAccountReset();
      }
      await configureGuard(state.settings, earned, learnVocab);
      if (cancelled) return;
      // Re-evaluate at once, so a rep that just paid the debt removes the lock
      // without waiting for the next two-second tick.
      await refreshGuard();
      const status = await guardStatus();
      if (!cancelled && status.usageAccess && status.overlay) await startGuard();
    })();
    return () => {
      cancelled = true;
    };
  }, [native, state.settings, earned, ledgerPing, state.learn.items, state.settings.learnVocabAlt, learnVocab]);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  };

  const openTrain = () => {
    setTab("train");
    setCameraRequest((count) => count + 1);
  };

  const searchSources = useMemo(
    () => ({
      words: VI_ITEMS.map((item) => ({ id: item.id, vi: item.vi, deutsch: item.deutsch })),
      exercises: [
        ...ACTIVITIES.map((activity) => ({ id: activity.id, label: activity.label })),
        ...state.settings.manualPresets.map((preset) => ({ id: `preset:${preset.id}`, label: preset.name })),
      ],
      tasks: openPlanItems(readPlanCache()?.items ?? []).map((item) => ({ id: item.id, text: item.text })),
      sounds: soundNames,
    }),
    [state.settings.manualPresets, state.settings.notionPlan, soundNames, searchOpen],
  );

  return (
    <div className="app">
      <header className="topbar">
        <div className="brand">
          <span className="brand-mark" aria-hidden="true" />
          <span>
            Social Media
            <br />
            Killer
          </span>
        </div>
        <div className="top-status">
          <button
            type="button"
            className="icon-btn top-search"
            aria-label="Suchen"
            title="Suchen"
            onClick={() => setSearchOpen(true)}
          >
            <svg
              viewBox="0 0 24 24"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.8"
              strokeLinecap="round"
              strokeLinejoin="round"
              aria-hidden="true"
            >
              <circle cx="11" cy="11" r="7" />
              <path d="m20 20-3.6-3.6" />
            </svg>
          </button>
          {installEvent && (
            <button className="install-btn" onClick={install}>
              App holen
            </button>
          )}
        </div>
      </header>

      <main className="main">
        {tab === "home" && (
          <HomeView
            onTrain={openTrain}
            onLearn={() => setTab("learn")}
            onStats={() => setTab("stats")}
            onTasks={() => setTab("tasks")}
            onSounds={() => setTab("sounds")}
            onZeit={zeitSignal}
          />
        )}
        {tab === "more" && (
          <MoreView
            onStats={() => setTab("stats")}
            onSounds={() => setTab("sounds")}
            onTasks={() => setTab("tasks")}
            onSettings={() => setTab("settings")}
          />
        )}
        {tab === "tasks" && <TasksView onBack={() => setTab("more")} />}
        {tab === "sounds" && <SoundsView onBack={() => setTab("more")} />}
        {tab === "learn" && <LearnView onBack={() => setTab("home")} onOpenSettings={() => setTab("settings")} />}
        {tab === "train" && <TrainView autoStart={cameraRequest} onDone={() => setTab("home")} />}
        {tab === "stats" && <StatsView onTrain={openTrain} onBack={() => setTab("more")} />}
        {tab === "settings" && (
          <SettingsView onInstall={installEvent ? install : undefined} onBack={() => setTab("more")} focus={settingFocus} />
        )}
      </main>

      {navHint && (
        <div className="nav-hint" role="status">
          <span>Unten findest du Zeit, Training, Lernen und Mehr. Die Lupe oben rechts sucht überall.</span>
          <button
            type="button"
            className="link-btn"
            onClick={() => {
              markNavHintSeen();
              setNavHint(false);
            }}
          >
            Alles klar
          </button>
        </div>
      )}

      <nav className="nav">
        {TABS.map((item) => (
          <button
            key={item.id}
            type="button"
            className={`nav-btn ${tab === item.id || (item.id === "more" && MORE_TABS.includes(tab)) ? "active" : ""}`}
            onClick={() => setTab(item.id)}
            aria-label={item.label}
            aria-current={tab === item.id ? "page" : undefined}
          >
            <span className="nav-ico" aria-hidden="true">
              <svg
                viewBox="0 0 24 24"
                fill="none"
                stroke="currentColor"
                strokeWidth="1.8"
                strokeLinecap="round"
                strokeLinejoin="round"
              >
                <path d={item.path} />
              </svg>
            </span>
            <span className="nav-label">
              {item.label}
              {item.id === "learn" && state.settings.learnEnabled && !learnDone && (
                <span className="nav-dot" aria-label="Heute noch offen" />
              )}
            </span>
          </button>
        ))}
      </nav>

      <GlobalSearch
        open={searchOpen}
        onClose={() => setSearchOpen(false)}
        sources={searchSources}
        onSetting={(id) => {
          setSearchOpen(false);
          setSettingFocus({ id, at: Date.now() });
          setTab("settings");
        }}
        onExercise={() => {
          setSearchOpen(false);
          setTab("train");
        }}
        onWord={() => {
          setSearchOpen(false);
          setTab("learn");
        }}
        onTask={() => {
          setSearchOpen(false);
          setTab("tasks");
        }}
        onSound={() => {
          setSearchOpen(false);
          setTab("sounds");
        }}
      />

      {pinPrompt && <FirstPinPrompt onDone={() => setPinPrompt(false)} />}

      {/* The native guard owns the pause in the Android app; two overlays would double it. */}
      {!native && <BreathBreak />}
    </div>
  );
}
