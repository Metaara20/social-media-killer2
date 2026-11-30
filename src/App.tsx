import { useEffect, useState } from "react";
import { HomeView } from "./views/Home";
import { TrainView } from "./views/Train";
import { StatsView } from "./views/Stats";
import { SettingsView } from "./views/Settings";
import { BreathBreak } from "./components/BreathBreak";
import {
  balanceOf,
  markAccountReset,
  needsAccountReset,
  resetAccount,
  todayOf,
  useApp,
} from "./lib/store";
import {
  configureGuard,
  guardDebug,
  guardStatus,
  isNativeApp,
  refreshGuard,
  resetGuardAccount,
  startGuard,
  takeOpenTab,
} from "./lib/guard";

type Tab = "home" | "train" | "stats" | "settings";

interface InstallPromptEvent extends Event {
  prompt: () => Promise<void>;
}

const TABS: { id: Tab; label: string; path: string }[] = [
  { id: "home", label: "Zeit", path: "M12 7v5l3 2M21 12a9 9 0 1 1-18 0 9 9 0 0 1 18 0Z" },
  { id: "train", label: "Training", path: "M4 14h2V10H4v4Zm14 0h2V10h-2v4ZM6 12h12M2 12h2m16 0h2" },
  { id: "stats", label: "Statistik", path: "M5 19V10m7 9V5m7 14v-6" },
  { id: "settings", label: "Du", path: "M12 15a3 3 0 1 0 0-6 3 3 0 0 0 0 6ZM4 16v-2m16-4v-2M6.5 8.5 5 7m13 10-1.5-1.5" },
];

export default function App() {
  const [tab, setTab] = useState<Tab>("home");
  const [cameraRequest, setCameraRequest] = useState(0);
  const [installEvent, setInstallEvent] = useState<InstallPromptEvent | null>(null);
  // Bumped when the app comes back to the front, so the guard gets a fresh
  // ledger even if the day changed while it was in the background.
  const [ledgerPing, setLedgerPing] = useState(0);
  const [guardLeft, setGuardLeft] = useState<number | null>(null);
  const state = useApp();
  const native = isNativeApp();
  const earned = todayOf(state).earned;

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

  // "Trainieren" on the lock screen opens the camera right away.
  useEffect(() => {
    if (!native) return;
    let cancelled = false;
    const check = async () => {
      const request = await takeOpenTab();
      if (cancelled || request !== "train") return;
      setTab("train");
      setCameraRequest((count) => count + 1);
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
      await configureGuard(state.settings, earned);
      if (cancelled) return;
      // Re-evaluate at once, so a rep that just paid the debt removes the lock
      // without waiting for the next two-second tick.
      await refreshGuard();
      const status = await guardStatus();
      if (!cancelled && status.usageAccess && status.overlay) await startGuard();
      const debug = await guardDebug();
      if (!cancelled && debug) setGuardLeft(debug.totalLeft);
    })();
    return () => {
      cancelled = true;
    };
  }, [native, state.settings, earned, ledgerPing]);

  useEffect(() => {
    if (!native) return;
    let alive = true;
    const load = () => {
      void guardDebug().then((debug) => {
        if (alive && debug) setGuardLeft(debug.totalLeft);
      });
    };
    load();
    const id = setInterval(load, 2000);
    return () => {
      alive = false;
      clearInterval(id);
    };
  }, [native, ledgerPing, earned]);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  };

  const balance = balanceOf(state);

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
          {native ? (
            <span className={`pill ${guardLeft !== null && guardLeft <= 0 ? "danger" : ""}`}>
              {guardLeft === null ? "…" : guardLeft > 0 ? `${guardLeft} Min` : "gesperrt"}
            </span>
          ) : (
            <span className={`pill ${balance <= 0 ? "danger" : ""}`}>
              {balance > 0 ? `${balance} Min` : "gesperrt"}
            </span>
          )}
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
            onTrain={() => {
              setTab("train");
              setCameraRequest((count) => count + 1);
            }}
          />
        )}
        {tab === "train" && (
          <TrainView autoStart={cameraRequest} onDone={() => setTab("home")} />
        )}
        {tab === "stats" && <StatsView />}
        {tab === "settings" && <SettingsView onInstall={installEvent ? install : undefined} />}
      </main>

      <nav className="nav">
        {TABS.map((item) => (
          <button
            key={item.id}
            className={`nav-btn ${tab === item.id ? "active" : ""}`}
            onClick={() => setTab(item.id)}
            aria-current={tab === item.id ? "page" : undefined}
          >
            <svg viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" aria-hidden="true">
              <path d={item.path} />
            </svg>
            {item.label}
          </button>
        ))}
      </nav>

      {/* The native guard owns the pause in the Android app; two overlays would double it. */}
      {!native && <BreathBreak />}
    </div>
  );
}
