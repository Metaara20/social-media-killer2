/**
 * The Sunday evening summary: one quiet local notification on its own channel,
 * built from the same week numbers the statistics show. Nothing leaves the phone.
 */
import { Capacitor } from "@capacitor/core";
import { shortSpan } from "./stats";

export const WEEKLY_CHANNEL = "weekly";
export const WEEKLY_NOTIFICATION_ID = 7302;
export const WEEKLY_HOUR = 19;

export interface WeeklyPlan {
  used: number;
  earned: number;
  resisted: number;
}

/** "Diese Woche: 2 h 10 Min in Social Media · 45 Min verdient · 6× doch nicht." */
export function weeklyBody(plan: WeeklyPlan): string {
  const used = Math.max(0, Math.round(plan.used));
  const earned = Math.max(0, Math.round(plan.earned));
  const resisted = Math.max(0, Math.round(plan.resisted));
  return `Diese Woche: ${shortSpan(used)} in Social Media · ${earned} Min verdient · ${resisted}× doch nicht.`;
}

/** The next Sunday at the chosen hour (default 19:00); today counts while it is still before that hour. */
export function nextSundayEvening(now: Date = new Date(), hour: number = WEEKLY_HOUR): Date {
  const at = new Date(now.getTime());
  at.setSeconds(0, 0);
  at.setMilliseconds(0);
  at.setHours(Math.min(23, Math.max(0, Math.round(hour))), 0, 0, 0);
  at.setDate(at.getDate() + ((7 - at.getDay()) % 7));
  if (at.getTime() <= now.getTime()) at.setDate(at.getDate() + 7);
  return at;
}

async function notificationPlugin() {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  return LocalNotifications;
}

export async function scheduleWeeklySummary(
  plan: WeeklyPlan,
  now: Date = new Date(),
  hour: number = WEEKLY_HOUR,
): Promise<boolean> {
  if (!Capacitor.isNativePlatform()) return false;
  try {
    const LocalNotifications = await notificationPlugin();
    const permission = await LocalNotifications.checkPermissions();
    if (permission?.display !== "granted") return false;
    try {
      await LocalNotifications.createChannel({
        id: WEEKLY_CHANNEL,
        name: "Woche",
        description: "Wochenrückblick am Sonntagabend",
        importance: 2,
        visibility: 0,
        vibration: false,
        lights: false,
      });
    } catch {
      // older Android: no channels needed
    }
    await LocalNotifications.cancel({ notifications: [{ id: WEEKLY_NOTIFICATION_ID }] });
    await LocalNotifications.schedule({
      notifications: [
        {
          id: WEEKLY_NOTIFICATION_ID,
          title: "Deine Woche",
          body: weeklyBody(plan),
          channelId: WEEKLY_CHANNEL,
          schedule: { at: nextSundayEvening(now, hour), allowWhileIdle: true },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

export async function cancelWeeklySummary(): Promise<void> {
  if (!Capacitor.isNativePlatform()) return;
  try {
    const LocalNotifications = await notificationPlugin();
    await LocalNotifications.cancel({ notifications: [{ id: WEEKLY_NOTIFICATION_ID }] });
  } catch {
    // nothing scheduled
  }
}
