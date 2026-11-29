# Social Media Killer

Earn your scrolling. The app gives you a daily allowance of screen time, and every minute beyond it has to be worked for: the phone camera counts your push-ups, squats and pull-ups, and each rep tops up your balance.

It is a **PWA** — a website that installs to your home screen and runs full-screen with camera access. No App Store, no Play Store, no accounts, no server. Your data stays in the browser on your device.

## Get it on your phone, via GitHub

Hosting it on GitHub Pages costs nothing and the install is two taps. On the computer that has the code:

```bash
# 1. create an empty repo on github.com (no README, no .gitignore), then:
git remote add origin https://github.com/<you>/social-media-killer.git
git push -u origin main
```

2. On GitHub: **Settings → Pages → Source: GitHub Actions**. The included workflow builds and publishes on every push (first run takes a minute).
3. Open `https://<you>.github.io/social-media-killer/` on your phone:
   - **iPhone**: Safari → Share → **Add to Home Screen**
   - **Android**: Chrome menu → **Install app**

It now sits on your home screen with its own icon, opens full-screen without browser chrome, works offline after the first load, and can use the camera. Updates arrive by pushing to `main` — open the app and reload, the new version installs itself.

The build uses a relative base path, so any repo name works without editing anything.

## The Android app (real blocking)

The website can time you, but no website can cover TikTok. The Android build is the same React app wrapped in Capacitor, plus a native guard that reads Android's usage stats, covers the blocked apps when your minutes are gone and puts a breathing pause over them every N minutes.

**Get the APK** (no Android Studio, no Play Store):

1. On the phone, open the app's own site with `/social-media-killer.apk` appended, e.g. `https://<you>.github.io/social-media-killer/social-media-killer.apk`.
2. Tap the download and open the file from the downloads list. Android asks once for permission to install apps from this source.

The same file also sits on the **Releases** page, but a direct link on the site is the reliable route: on GitHub the release page mixes the APK with the source archives, and the Actions artifact is a zip/tarball wrapper that Android cannot install.

The **Build Android APK** workflow on the **Actions** tab also keeps a copy, but that artifact is a zip/tarball wrapper — tapping it on the phone does nothing. Take the `.apk` from the release page.

**Set it up once:**

1. Open the app → **You → Android guard**.
2. **Usage access** → find *Social Media Killer* in the list → allow. This is what measures TikTok time.
3. **Draw over apps** → allow. This is what covers the screen when the time is up.
4. **Start guard**. A low-priority notification stays while it runs — that is Android keeping the service alive.

The guard watches only the apps you put into a group under **Apps & limits** in the settings. Each group has its own daily limit, training minutes are added to every group, and the lock screen only ever appears while one of those apps is in front. "Borrow 15 min" on the lock screen is written back into the ledger as debt the next time you open the app.

**Cost:** nothing. GitHub Actions is free for public repositories, and the app needs no server, no account and no paid service.

**Updates install over the old app.** Every build is signed with the same key, `android/keystore/social-media-killer.p12` (settings in `android/keystore/keystore.properties`). Download the new APK, tap it, and Android replaces the app while keeping your training data.

The key sits in the repo on purpose: there is no Play Store account and no server behind this app, so it only has to stay the same, not stay secret. The builds before this change used a throwaway key per CI run — coming from one of those needs a single uninstall (which erases the ledger) before updates work normally.

## Run it

```bash
bun install
bun run dev
```

Open the printed `http://127.0.0.1:5173` URL. Camera access works on `localhost`; on a phone you need HTTPS (GitHub Pages gives you that).

```bash
bun run build     # typecheck + production build into dist/
bun run preview   # serve the built app locally
```

## How it works

- **Daily allowance** — 60 minutes by default, adjustable between 10 and 240.
- **Earning** — one rep is worth minutes, per exercise (push-ups 5, squats 3, pull-ups 5 by default). Every rep is credited the moment it counts.
- **Burning** — a session reserves minutes and starts a countdown. Stop early and unused whole minutes go back to the pot.
- **Borrowing** — the "not at home?" button takes minutes now and leaves you in debt. Tomorrow's balance starts negative, so you train before you scroll again. Capped by a debt limit you set.
- **Midnight** — whatever is left over carries into the next day (capped at one day's allowance); debt carries too, until it is worked off.

## How the counting works

`@mediapipe/tasks-vision` runs a pose model (`public/models/pose_landmarker_lite.task`) directly on the device — no video ever leaves the phone. The counter reads joint angles, smooths them, and counts a rep each time the joint goes from extended to bent and back:

- push-ups: elbow angle (bottom around 100°, top around 145°),
- squats: knee angle (bottom around 105°, top around 158°),
- pull-ups: elbow angle (bottom around 90°, top around 148°).

A rep only counts when the joint reaches the bottom, stays there for at least 300 ms and then clearly extends again, and no two reps can land within 700 ms of each other. The gap between the two thresholds is wide on purpose: a joint hovering at the edge of one threshold — the usual cause of phantom reps — cannot complete a cycle. If the pose gets lost for about a second the half-finished rep is dropped. The HUD shows the live angle, and when something is missing (hands, shoulders, feet, distance) it says what to fix instead of counting.

If the camera cannot see you properly the HUD tells you what to fix. If the camera is unavailable there is a manual counter — the app never stops you training because of a browser quirk.

## Honest limitation

A website cannot block TikTok or Instagram, and no browser can. This app counts your reps, keeps the ledger and runs the timer; you close the app when the timer ends. The enforcement is you — which is also why it works.

## Layout

```
src/lib/store.ts       ledger: allowance, earnings, sessions, debt carry-over
src/lib/pose.ts        pose loading, joint angles, rep state machine
src/components/        camera + skeleton overlay
src/views/             Home, Train, Stats, Settings
public/wasm            MediaPipe wasm runtime (self-hosted, works offline)
public/models          pose model (5.6 MB, self-hosted)
```
