import { isNativeApp } from "./guard";

/**
 * A short tap on the phone. The Android app declares the VIBRATE permission,
 * so the WebView can do this without an extra Capacitor plugin. In a browser
 * it stays silent.
 */
export function tapFeedback(pattern: number | number[] = 8): void {
  if (!isNativeApp()) return;
  try {
    navigator.vibrate?.(pattern);
  } catch {
    // No vibrator, or the system said no: never break the tap for it.
  }
}
