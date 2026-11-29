import { Capacitor, registerPlugin } from "@capacitor/core";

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
  configure(options: { allowedMinutes: number; breakEvery: number; packages: string }): Promise<void>;
  start(): Promise<void>;
  stop(): Promise<void>;
  takeBorrowed(): Promise<{ minutes: number }>;
}

const Guard = registerPlugin<GuardApi>("Guard");

/** Apps the guard watches. Mirrors the package names people actually scroll. */
export const GUARDED_PACKAGES = [
  "com.zhiliaoapp.musically", // TikTok
  "com.ss.android.ugc.trill", // TikTok (international build)
  "com.instagram.android",
  "com.google.android.youtube",
].join(",");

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

export async function configureGuard(allowedMinutes: number, breakEvery: number): Promise<void> {
  if (!isNativeApp()) return;
  await Guard.configure({
    allowedMinutes: Math.max(0, Math.round(allowedMinutes)),
    breakEvery: Math.max(0, Math.round(breakEvery)),
    packages: GUARDED_PACKAGES,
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

/** Minutes borrowed from the lock screen, so the ledger can record the debt. */
export async function takeBorrowedMinutes(): Promise<number> {
  if (!isNativeApp()) return 0;
  try {
    const result = await Guard.takeBorrowed();
    return Math.max(0, Math.round(result.minutes ?? 0));
  } catch {
    return 0;
  }
}
