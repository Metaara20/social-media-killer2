/**
 * The daily learning reminder. One channel of its own, low importance and
 * silent; no exact-alarm permission is ever requested, so Android may deliver
 * it a little late — that is fine for a study nudge.
 *
 * In the browser nothing is scheduled and nothing fails: the panel explains
 * that reminders belong to the Android app.
 */

import { Capacitor } from "@capacitor/core";

export const LEARN_CHANNEL = "learn";
export const LEARN_NOTIFICATION_ID = 7301;

export function notificationsSupported(): boolean {
  return Capacitor.isNativePlatform();
}

type Permission = "granted" | "denied" | "prompt" | "unknown";

async function notificationPlugin() {
  const { LocalNotifications } = await import("@capacitor/local-notifications");
  return LocalNotifications;
}

export async function learnPermission(): Promise<Permission> {
  if (!notificationsSupported()) return "unknown";
  try {
    const LocalNotifications = await notificationPlugin();
    const status = await LocalNotifications.checkPermissions();
    const display = status?.display;
    return display === "granted" || display === "denied" || display === "prompt" ? display : "unknown";
  } catch {
    return "unknown";
  }
}

export async function askLearnPermission(): Promise<Permission> {
  if (!notificationsSupported()) return "unknown";
  try {
    const LocalNotifications = await notificationPlugin();
    const status = await LocalNotifications.requestPermissions();
    const display = status?.display;
    return display === "granted" || display === "denied" || display === "prompt" ? display : "unknown";
  } catch {
    return "unknown";
  }
}

async function ensureChannel(LocalNotifications: Awaited<ReturnType<typeof notificationPlugin>>): Promise<void> {
  try {
    await LocalNotifications.createChannel({
      id: LEARN_CHANNEL,
      name: "Lernen",
      description: "Tägliche Erinnerung für Vietnamesisch",
      // 2 = low: no sound, no peeking over the screen.
      importance: 2,
      visibility: 0,
      vibration: false,
      lights: false,
    });
  } catch {
    // Older Android versions have no channels; the notification still works.
  }
}

export interface ReminderPlan {
  hour: number;
  /** The day's plan is finished: move today's reminder to tomorrow. */
  doneToday: boolean;
  newCount: number;
  reviewCount: number;
}

export function reminderBody(newCount: number, reviewCount: number): string {
  const fresh = Math.max(1, Math.round(newCount));
  const words = fresh === 1 ? "1 neues Wort" : `${fresh} neue Wörter`;
  if (reviewCount > 0) {
    return `Heute: ${words} + ${Math.round(reviewCount)} Wiederholungen (≈ 5 Min)`;
  }
  return `Heute: ${words} + Wiederholung (≈ 5 Min)`;
}

/**
 * Replaces the single reminder. Called when the app starts and when a day is
 * finished, so it never stacks up and a finished day is not announced again.
 */
export async function scheduleLearnReminder(plan: ReminderPlan): Promise<boolean> {
  if (!notificationsSupported()) return false;
  try {
    const LocalNotifications = await notificationPlugin();
    const permission = await LocalNotifications.checkPermissions();
    if (permission?.display !== "granted") return false;
    await ensureChannel(LocalNotifications);
    await LocalNotifications.cancel({ notifications: [{ id: LEARN_NOTIFICATION_ID }] });

    const hour = Math.min(23, Math.max(0, Math.round(plan.hour)));
    const at = new Date();
    at.setSeconds(0, 0);
    at.setHours(hour, 0, 0, 0);
    if (plan.doneToday || at.getTime() <= Date.now()) at.setDate(at.getDate() + 1);

    await LocalNotifications.schedule({
      notifications: [
        {
          id: LEARN_NOTIFICATION_ID,
          title: "Vietnamesisch",
          body: reminderBody(plan.newCount, plan.reviewCount),
          channelId: LEARN_CHANNEL,
          schedule: { at, allowWhileIdle: true },
        },
      ],
    });
    return true;
  } catch {
    return false;
  }
}

export async function cancelLearnReminder(): Promise<void> {
  if (!notificationsSupported()) return;
  try {
    const LocalNotifications = await notificationPlugin();
    await LocalNotifications.cancel({ notifications: [{ id: LEARN_NOTIFICATION_ID }] });
  } catch {
    // nothing scheduled
  }
}

/** A tap on the reminder opens the learning view. */
export async function watchLearnTap(onTap: () => void): Promise<() => void> {
  if (!notificationsSupported()) return () => undefined;
  try {
    const LocalNotifications = await notificationPlugin();
    const handle = await LocalNotifications.addListener("localNotificationActionPerformed", () => onTap());
    return () => {
      void handle.remove();
    };
  } catch {
    return () => undefined;
  }
}
