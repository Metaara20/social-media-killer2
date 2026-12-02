/**
 * Package names of the apps people actually lose hours to. The Android app also
 * asks the phone for the apps that are really installed; this list keeps the
 * picker usable in a browser, where that is impossible.
 */
export interface GuardApp {
  pkg: string;
  label: string;
}

export const KNOWN_APPS: GuardApp[] = [
  { pkg: "com.zhiliaoapp.musically", label: "TikTok" },
  { pkg: "com.ss.android.ugc.trill", label: "TikTok (Asia build)" },
  { pkg: "com.ss.android.ugc.aweme", label: "Douyin" },
  { pkg: "com.instagram.android", label: "Instagram" },
  { pkg: "com.instagram.barcelona", label: "Threads" },
  { pkg: "com.google.android.youtube", label: "YouTube" },
  { pkg: "com.google.android.apps.youtube.music", label: "YouTube Music" },
  { pkg: "com.facebook.katana", label: "Facebook" },
  { pkg: "com.facebook.orca", label: "Messenger" },
  { pkg: "com.snapchat.android", label: "Snapchat" },
  { pkg: "com.twitter.android", label: "X (Twitter)" },
  { pkg: "com.reddit.frontpage", label: "Reddit" },
  { pkg: "com.pinterest", label: "Pinterest" },
  { pkg: "com.linkedin.android", label: "LinkedIn" },
  { pkg: "com.whatsapp", label: "WhatsApp" },
  { pkg: "org.telegram.messenger", label: "Telegram" },
  { pkg: "com.discord", label: "Discord" },
  { pkg: "com.netflix.mediaclient", label: "Netflix" },
  { pkg: "tv.twitch.android.app", label: "Twitch" },
  { pkg: "com.spotify.music", label: "Spotify" },
  { pkg: "com.amazon.avod.thirdpartyclient", label: "Prime Video" },
  { pkg: "com.disney.disneyplus", label: "Disney+" },
  { pkg: "com.bereal.ft", label: "BeReal" },
  { pkg: "com.tumblr", label: "Tumblr" },
  { pkg: "com.vkontakte.android", label: "VK" },
  { pkg: "com.kwai.video", label: "Kwai" },
  { pkg: "com.sina.weibo", label: "Weibo" },
  { pkg: "com.tencent.mm", label: "WeChat" },
  { pkg: "com.quora.android", label: "Quora" },
  { pkg: "com.tinder", label: "Tinder" },
];

/**
 * One row per app, not per install variant. TikTok ships as a global and an
 * Asia build with different package names; the picker should still show one
 * "TikTok" and switch both on together.
 */
export interface AppFamily {
  key: string;
  label: string;
  packages: string[];
}

const FAMILY: Record<string, string> = {
  "com.zhiliaoapp.musically": "tiktok",
  "com.ss.android.ugc.trill": "tiktok",
  "com.ss.android.ugc.aweme": "douyin",
  "com.instagram.android": "instagram",
  "com.instagram.barcelona": "threads",
  "com.google.android.youtube": "youtube",
  "com.google.android.apps.youtube.music": "youtube-music",
  "com.facebook.katana": "facebook",
  "com.facebook.orca": "messenger",
};

export function familyKey(pkg: string): string {
  return FAMILY[pkg] ?? pkg;
}

const baseLabel = (label: string): string => label.replace(/\s*\(.*?\)\s*$/, "").trim() || label;

/** Groups the installed packages into one entry per app. */
export function appFamilies(apps: GuardApp[]): AppFamily[] {
  const families = new Map<string, AppFamily>();
  for (const app of apps) {
    const key = familyKey(app.pkg);
    const found = families.get(key);
    if (found) {
      if (!found.packages.includes(app.pkg)) found.packages.push(app.pkg);
      if (app.label.length < found.label.length) found.label = app.label;
      continue;
    }
    families.set(key, { key, label: baseLabel(app.label), packages: [app.pkg] });
  }
  return [...families.values()].map((family) => ({ ...family, label: baseLabel(family.label) }));
}

/** A readable name for a package, even one the picker has never seen. */
export function appLabel(pkg: string, apps: GuardApp[] = KNOWN_APPS): string {
  return apps.find((app) => app.pkg === pkg)?.label ?? pkg.split(".").slice(-1)[0] ?? pkg;
}
