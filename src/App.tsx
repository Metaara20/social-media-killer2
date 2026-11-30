import { useEffect, useState } from "react";
import { HomeView } from "./views/Home";
import { TrainView } from "./views/Train";
import { StatsView } from "./views/Stats";
import { SettingsView } from "./views/Settings";
import { BreathBreak } from "./components/BreathBreak";
import { balanceOf, carryOf, getState, recordBorrowed, todayOf, useApp } from "./lib/store";
import {
  configureGuard,
  guardStatus,
  isNativeApp,
  startGuard,
  takeBorrowedMinutes,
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
  const state = useApp();
  const balance = balanceOf(state);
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
    if (!isNativeApp()) return;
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
  }, []);

  const install = async () => {
    if (!installEvent) return;
    await installEvent.prompt();
    setInstallEvent(null);
  };

  // In the Android app the ledger drives the native guard: it is told how many
  // minutes are left, and hands back anything borrowed on the lock screen.
  useEffect(() => {
    if (!isNativeApp()) return;
    let cancelled = false;
    void (async () => {
      const borrowed = await takeBorrowedMinutes();
      if (cancelled) return;
      // Book every borrow on the day it was made, not on the day we collect it.
      for (const entry of borrowed) recordBorrowed(entry.minutes, entry.day);

      // The guard measures the watched apps itself; we tell it the limits, how
      // many minutes training added today and what yesterday left over.
      await configureGuard(
        state.settings.groups,
        earned,
        carryOf(getState()),
        state.settings.breakEvery,
        state.settings.maxDebt,
        state.settings.perRep.pushup,
      );

      const status = await guardStatus();
      if (!cancelled && status.usageAccess && status.overlay) await startGuard();
    })();
    return () => {
      cancelled = true;
    };
  }, [
    state.settings.groups,
    state.settings.breakEvery,
    state.settings.maxDebt,
    state.settings.perRep.pushup,
    earned,
    ledgerPing,
  ]);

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
          <span className={`pill ${balance <= 0 ? "danger" : ""}`}>
            {balance > 0 ? `${balance} Min` : "gesperrt"}
          </span>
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
      {!isNativeApp() && <BreathBreak />}
    </div>
  );
}
