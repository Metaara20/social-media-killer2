import { Capacitor, registerPlugin } from "@capacitor/core";
import { KNOWN_APPS, type GuardApp } from "./apps";
import type { AppGroup } from "./types";

export interface GuardStatus {
  native: boolean;
  usageAccess: boolean;
  overlay: boolean;
  running: boolean;
}

interface GuardApi {
  status(): Promise<GuardStatus>;
  openUsageSettings(): Promise<void>;
  openOverlaySettings(): Promise<void>;
  configure(options: { groups: string; bonus: number; breakEvery: number }): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  takeBorrowed(): Promise<{ minutes: number }>;
  apps(): Promise<{ apps: { package: string; label: string }[] }>;
}

const Guard = registerPlugin<GuardApi>("Guard");

export function isNativeApp(): boolean {
  return Capacitor.isNativePlatform();
}

const unavailable = (): GuardStatus => ({ native: false, usageAccess: false, overlay: false, running: false });

export async function guardStatus(): Promise<GuardStatus> {
  if (!isNativeApp()) return unavailable();
  try {
    return await Guard.status();
  } catch {
    return unavailable();
  }
}

export async function openUsageSettings(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.openUsageSettings().catch(() => undefined);
}

export async function openOverlaySettings(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.openOverlaySettings().catch(() => undefined);
}

/** The apps that can actually be launched on this phone, or a known list in a browser. */
export async function listGuardApps(): Promise<GuardApp[]> {
  if (!isNativeApp()) return KNOWN_APPS;
  try {
    const result = await Guard.apps();
    const apps = (result.apps ?? [])
      .filter((app) => app?.package && app.package !== "app.socialmediakiller")
      .map((app) => ({ pkg: app.package, label: app.label || app.package }));
    if (apps.length === 0) return KNOWN_APPS;
    const known = new Map(KNOWN_APPS.map((app) => [app.pkg, app.label]));
    return apps
      .map((app) => ({ pkg: app.pkg, label: known.get(app.pkg) ?? app.label }))
      .sort((a, b) => a.label.localeCompare(b.label));
  } catch {
    return KNOWN_APPS;
  }
}

/**
 * Hands the guard the groups it should watch, plus today's earned minutes.
 * The guard measures real foreground time itself and only covers apps that
 * belong to a group.
 */
export async function configureGuard(groups: AppGroup[], bonusMinutes: number, breakEvery: number): Promise<void> {
  if (!isNativeApp()) return;
  const payload = groups.map((group) => ({
    id: group.id,
    name: group.name,
    minutes: Math.max(0, Math.round(group.minutes)),
    packages: group.packages,
  }));
  await Guard.configure({
    groups: JSON.stringify(payload),
    bonus: Math.max(0, Math.round(bonusMinutes)),
    breakEvery: Math.max(0, Math.round(breakEvery)),
  }).catch(() => undefined);
}

export async function startGuard(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.start().catch(() => undefined);
}

export async function stopGuard(): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.stop().catch(() => undefined);
}

/** Minutes borrowed from the lock screen, so the ledger can record them. */
export async function takeBorrowedMinutes(): Promise<number> {
  if (!isNativeApp()) return 0;
  try {
    const result = await Guard.takeBorrowed();
    return Math.max(0, Math.round(result.minutes ?? 0));
  } catch {
    return 0;
  }
}
