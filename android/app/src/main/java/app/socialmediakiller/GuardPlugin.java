package app.socialmediakiller;

import android.Manifest;
import android.app.Activity;
import android.app.AppOpsManager;
import android.app.NotificationManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.os.Process;
import android.provider.Settings;

import androidx.activity.result.ActivityResult;
import androidx.activity.result.ActivityResultLauncher;
import androidx.activity.result.IntentSenderRequest;
import androidx.activity.result.contract.ActivityResultContracts;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.PermissionState;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.getcapacitor.annotation.Permission;
import com.getcapacitor.annotation.PermissionCallback;
import android.app.PendingIntent;

import com.google.android.gms.auth.api.identity.AuthorizationRequest;
import com.google.android.gms.auth.api.identity.AuthorizationResult;
import com.google.android.gms.auth.api.identity.Identity;
import com.google.android.gms.common.api.Scope;

import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.TreeMap;

@CapacitorPlugin(
        name = "Guard",
        permissions = {
                @Permission(alias = "microphone", strings = { Manifest.permission.RECORD_AUDIO }),
                @Permission(alias = "notifications", strings = { Manifest.permission.POST_NOTIFICATIONS })
        })
public class GuardPlugin extends Plugin {

    /** The native Vietnamese recognizer, one per plugin. */
    private VoiceListener voice = null;

    /** The sign-in call that waits for Google's consent screen. */
    private PluginCall authorizationCall = null;
    private ActivityResultLauncher<IntentSenderRequest> authorizationLauncher = null;
    /** The Gmail scope without the legacy "oauth2:" prefix. */
    private static final String GMAIL_SCOPE = "https://www.googleapis.com/auth/gmail.modify";

    @Override
    public void load() {
        authorizationLauncher = bridge.registerForActivityResult(
                new ActivityResultContracts.StartIntentSenderForResult(),
                result -> onAuthorizationIntentResult(result));
    }

    private boolean hasUsageAccess() {
        try {
            AppOpsManager ops = (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) return false;
            int mode = ops.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    getContext().getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception error) {
            return false;
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("native", true);
        result.put("usageAccess", hasUsageAccess());
        result.put("overlay", Settings.canDrawOverlays(getContext()));
        result.put("running", GuardService.isRunning());
        boolean batteryExempt = false;
        try {
            if (Build.VERSION.SDK_INT >= 23) {
                PowerManager power = (PowerManager) getContext().getSystemService(Context.POWER_SERVICE);
                batteryExempt = power != null && power.isIgnoringBatteryOptimizations(getContext().getPackageName());
            }
        } catch (Exception ignored) {
            batteryExempt = false;
        }
        boolean notifications = true;
        try {
            if (Build.VERSION.SDK_INT >= 24) {
                NotificationManager notes =
                        (NotificationManager) getContext().getSystemService(Context.NOTIFICATION_SERVICE);
                notifications = notes != null && notes.areNotificationsEnabled();
            }
        } catch (Exception ignored) {
            notifications = true;
        }
        result.put("batteryExempt", batteryExempt);
        result.put("notifications", notifications);
        call.resolve(result);
    }

    @PluginMethod
    public void openUsageSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not open the usage access settings", error);
        }
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not open the overlay settings", error);
        }
    }

    @PluginMethod
    public void openBatterySettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not open the battery settings", error);
        }
    }

    @PluginMethod
    public void openNotificationSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
            intent.putExtra(Settings.EXTRA_APP_PACKAGE, getContext().getPackageName());
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not open the notification settings", error);
        }
    }

    /** The apps that appear in the launcher, so the picker shows real names. */
    @PluginMethod
    public void apps(PluginCall call) {
        try {
            PackageManager packageManager = getContext().getPackageManager();
            Intent launcher = new Intent(Intent.ACTION_MAIN);
            launcher.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> resolved = packageManager.queryIntentActivities(launcher, 0);
            String self = getContext().getPackageName();
            TreeMap<String, String> byPackage = new TreeMap<>();
            for (ResolveInfo info : resolved) {
                if (info.activityInfo == null) continue;
                String packageName = info.activityInfo.packageName;
                if (packageName == null || packageName.equals(self)) continue;
                String label = info.loadLabel(packageManager).toString();
                if (!byPackage.containsKey(packageName)) byPackage.put(packageName, label);
            }

            List<String[]> rows = new ArrayList<>();
            for (java.util.Map.Entry<String, String> entry : byPackage.entrySet()) {
                rows.add(new String[]{entry.getKey(), entry.getValue()});
            }
            rows.sort(Comparator.comparing(row -> row[1].toLowerCase(Locale.ROOT)));

            JSArray list = new JSArray();
            for (String[] row : rows) {
                JSObject item = new JSObject();
                item.put("package", row[0]);
                item.put("label", row[1]);
                list.put(item);
            }
            JSObject result = new JSObject();
            result.put("apps", list);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not list the installed apps", error);
        }
    }

    /**
     * Pushes the watched groups, today's earned minutes and every pause
     * setting. The account itself (carry, borrows, debt) stays in the guard.
     */
    @PluginMethod
    public void configure(PluginCall call) {
        String groups = call.getString("groups");
        Integer bonus = call.getInt("bonus");
        Integer breakEvery = call.getInt("breakEvery");
        Integer maxDebt = call.getInt("maxDebt");
        Integer pushupRate = call.getInt("pushupRate");
        String openPause = call.getString("openPause", "breath");
        Integer pauseOpenSeconds = call.getInt("pauseOpenSeconds");
        Integer pauseBaseSeconds = call.getInt("pauseBaseSeconds");
        Integer pauseStepSeconds = call.getInt("pauseStepSeconds");
        Integer pauseMaxSeconds = call.getInt("pauseMaxSeconds");
        Integer pauseResetMinutes = call.getInt("pauseResetMinutes");
        Integer pauseSkipMinutes = call.getInt("pauseSkipMinutes");
        Boolean quietEnabled = call.getBoolean("quietEnabled");
        Integer quietStart = call.getInt("quietStart");
        Integer quietStartMinute = call.getInt("quietStartMinute");
        Integer quietEnd = call.getInt("quietEnd");
        Integer quietEndMinute = call.getInt("quietEndMinute");
        Boolean schoolEnabled = call.getBoolean("schoolEnabled");
        Integer schoolStart = call.getInt("schoolStart");
        Integer schoolStartMinute = call.getInt("schoolStartMinute");
        Integer schoolEnd = call.getInt("schoolEnd");
        Integer schoolEndMinute = call.getInt("schoolEndMinute");
        Boolean intentLimit = call.getBoolean("intentLimit");
        String reason = call.getString("reason", "");
        String vocab = call.getString("vocab", "[]");
        Integer altBonus = call.getInt("altBonus");
        String learnVocab = call.getString("learnVocab", "[]");
        String learnOptions = call.getString("learnOptions", "[]");
        Integer learnTtsRate = call.getInt("learnTtsRate");
        Boolean learnVocabAlt = call.getBoolean("learnVocabAlt");
        String mathKinds = call.getString("mathKinds", "[]");
        String mathDifficulty = call.getString("mathDifficulty", "normal");
        Integer mathSeconds = call.getInt("mathSeconds");
        Integer mathPerCorrect = call.getInt("mathPerCorrect");
        Integer mathMaxMinutes = call.getInt("mathMaxMinutes");
        Integer borrowWaitSeconds = call.getInt("borrowWaitSeconds");
        String afterBreath = call.getString("afterBreath", "auto");
        Integer sessionMinutes = call.getInt("sessionMinutes");
        Boolean whyEnabled = call.getBoolean("whyEnabled");
        Boolean mathRepeatWrong = call.getBoolean("mathRepeatWrong");
        String gmailClientId = call.getString("gmailClientId", "");
        Integer mailCount = call.getInt("mailCount");
        String mailFilter = call.getString("mailFilter", "inbox");
        Boolean wayBreath = call.getBoolean("wayBreath");
        Boolean wayMath = call.getBoolean("wayMath");
        Boolean wayVocab = call.getBoolean("wayVocab");
        Boolean wayMail = call.getBoolean("wayMail");
        Boolean jokerEnabled = call.getBoolean("jokerEnabled");

        GuardService.saveConfig(
                getContext(),
                groups == null ? "[]" : groups,
                bonus == null ? 0 : bonus,
                breakEvery == null ? 0 : breakEvery,
                maxDebt == null ? 90 : maxDebt,
                pushupRate == null ? 5 : pushupRate,
                openPause,
                pauseOpenSeconds == null ? 5 : pauseOpenSeconds,
                pauseBaseSeconds == null ? 10 : pauseBaseSeconds,
                pauseStepSeconds == null ? 5 : pauseStepSeconds,
                pauseMaxSeconds == null ? 60 : pauseMaxSeconds,
                pauseResetMinutes == null ? 30 : pauseResetMinutes,
                pauseSkipMinutes == null ? 5 : pauseSkipMinutes,
                quietEnabled != null && quietEnabled,
                quietStart == null ? 23 : quietStart,
                quietStartMinute == null ? 0 : quietStartMinute,
                quietEnd == null ? 7 : quietEnd,
                quietEndMinute == null ? 0 : quietEndMinute,
                schoolEnabled != null && schoolEnabled,
                schoolStart == null ? 8 : schoolStart,
                schoolStartMinute == null ? 0 : schoolStartMinute,
                schoolEnd == null ? 14 : schoolEnd,
                schoolEndMinute == null ? 0 : schoolEndMinute,
                intentLimit == null || intentLimit,
                reason,
                vocab,
                altBonus == null ? 2 : altBonus,
                learnVocab,
                learnOptions,
                learnTtsRate == null ? 80 : learnTtsRate,
                learnVocabAlt != null && learnVocabAlt,
                mathKinds,
                mathDifficulty,
                mathSeconds == null ? 120 : mathSeconds,
                mathPerCorrect == null ? 8 : mathPerCorrect,
                mathMaxMinutes == null ? 15 : mathMaxMinutes,
                borrowWaitSeconds == null ? 10 : borrowWaitSeconds,
                afterBreath,
                sessionMinutes == null ? 10 : sessionMinutes,
                whyEnabled == null || whyEnabled,
                mathRepeatWrong != null && mathRepeatWrong,
                gmailClientId == null ? "" : gmailClientId,
                mailCount == null ? 5 : mailCount,
                mailFilter,
                wayBreath == null || wayBreath,
                wayMath == null || wayMath,
                wayVocab == null || wayVocab,
                wayMail == null || wayMail,
                jokerEnabled == null || jokerEnabled);
        call.resolve();
    }

    /** The cached Daily Plan and its credit settings for "Zeit zurückholen". */
    @PluginMethod
    public void planConfig(PluginCall call) {
        String token = call.getString("token", "");
        String tasks = call.getString("tasks", "[]");
        Integer bonus = call.getInt("bonus");
        Integer maxMinutes = call.getInt("maxMinutes");
        Boolean way = call.getBoolean("way");
        GuardService.savePlanConfig(
                getContext(),
                token == null ? "" : token,
                tasks == null ? "[]" : tasks,
                bonus == null ? 3 : bonus,
                maxMinutes == null ? 15 : maxMinutes,
                way == null || way);
        call.resolve();
    }

    /* ------------------------------------------------------------ google */

    /** What the app may show: is a client ID set, is an account connected. */
    @PluginMethod
    public void gmailStatus(PluginCall call) {
        call.resolve(GmailAuth.status(getContext()));
    }

    /**
     * Asks Google for the gmail.modify scope. The app identifies itself with
     * its package name and signing SHA-1 (Android OAuth client), so no client
     * ID has to be built in. Google shows its own account picker and consent
     * screen; the app sees an address and a token, never a password.
     */
    @PluginMethod
    public void gmailSignIn(PluginCall call) {
        if (getActivity() == null) {
            call.reject("Die Anmeldung braucht die geöffnete App.");
            return;
        }
        requestAuthorization(call);
    }

    private void requestAuthorization(final PluginCall call) {
        android.app.Activity activity = getActivity();
        if (activity == null) {
            call.reject("Die Anmeldung braucht die geöffnete App.");
            return;
        }
        AuthorizationRequest request = AuthorizationRequest.builder()
                .setRequestedScopes(java.util.Collections.singletonList(new Scope(GMAIL_SCOPE)))
                .build();
        Identity.getAuthorizationClient(activity)
                .authorize(request)
                .addOnSuccessListener(result -> onAuthorizationResult(call, result))
                .addOnFailureListener(error -> rejectOnUi(call, GmailAuth.reason(error)));
    }

    private void onAuthorizationResult(final PluginCall call, final AuthorizationResult result) {
        if (result.hasResolution()) {
            PendingIntent pending = result.getPendingIntent();
            if (pending == null || authorizationLauncher == null) {
                rejectOnUi(call, "Google braucht eine Zustimmung, konnte sie aber nicht öffnen.");
                return;
            }
            authorizationCall = call;
            authorizationLauncher.launch(
                    new IntentSenderRequest.Builder(pending.getIntentSender()).build());
            return;
        }
        finishAuthorization(call, result);
    }

    /** Back from Google's account picker and consent screen. */
    private void onAuthorizationIntentResult(ActivityResult result) {
        final PluginCall call = authorizationCall;
        authorizationCall = null;
        if (call == null) return;
        android.app.Activity activity = getActivity();
        if (activity == null) {
            rejectOnUi(call, "Die Anmeldung braucht die geöffnete App.");
            return;
        }
        Intent data = result.getData();
        boolean ok = result.getResultCode() == Activity.RESULT_OK;
        if (data != null) {
            // Google puts the real reason into this intent even when the flow
            // ends without a token. Read it first so a setup problem is not
            // hidden behind "abgebrochen".
            try {
                AuthorizationResult answer = Identity.getAuthorizationClient(activity)
                        .getAuthorizationResultFromIntent(data);
                if (ok) finishAuthorization(call, answer);
                else rejectOnUi(call, GmailAuth.cancelled());
            } catch (Exception error) {
                rejectOnUi(call, GmailAuth.reason(error));
            }
            return;
        }
        if (!ok) {
            rejectOnUi(call, GmailAuth.cancelled());
            return;
        }
        rejectOnUi(call, "Google hat die Zustimmung nicht geliefert.");
    }

    /** Stores the token together with the address of the chosen account. */
    private void finishAuthorization(final PluginCall call, final AuthorizationResult result) {
        final String token = result == null ? null : result.getAccessToken();
        if (token == null || token.isEmpty()) {
            rejectOnUi(call, "Google hat kein Zugriffstoken geliefert. Bitte Zugriff erlauben.");
            return;
        }
        new Thread(() -> {
            try {
                String address = GmailClient.profile(token);
                if (address == null || address.trim().isEmpty()) {
                    rejectOnUi(call, "Google hat kein Konto genannt. Bitte noch einmal verbinden.");
                    return;
                }
                GmailAuth.save(getContext(), address.trim(), token);
                GuardService.markDirty();
                resolveOnUi(call, GmailAuth.status(getContext()));
            } catch (GmailClient.Error error) {
                rejectOnUi(call, error.getMessage());
            } catch (Exception error) {
                rejectOnUi(call, "Google-Konto konnte nicht gelesen werden.");
            }
        }, "gmail-account").start();
    }

    /**
     * Step-by-step Google check for the settings screen and the debug card:
     * client ID, account, consent, token, Gmail profile. Never returns a token.
     */
    @PluginMethod
    public void gmailDiagnose(PluginCall call) {
        new Thread(() -> {
            try {
                JSArray steps = GmailAuth.diagnose(getContext());
                boolean ok = steps.length() > 0;
                for (int index = 0; index < steps.length(); index++) {
                    JSONObject item = steps.optJSONObject(index);
                    if (item == null || !item.optBoolean("ok", false)) ok = false;
                }
                JSObject result = new JSObject();
                result.put("ok", ok);
                result.put("steps", steps);
                resolveOnUi(call, result);
            } catch (Exception error) {
                rejectOnUi(call, "Google-Prüfung fehlgeschlagen.");
            }
        }, "gmail-diagnose").start();
    }

    /** Sign out: the token goes from this phone, and Google is told. */
    @PluginMethod
    public void gmailSignOut(PluginCall call) {
        GmailAuth.clear(getContext());
        GuardService.markDirty();
        call.resolve(GmailAuth.status(getContext()));
    }

    private void resolveOnUi(PluginCall call, JSObject value) {
        if (getActivity() == null) {
            call.resolve(value);
            return;
        }
        getActivity().runOnUiThread(() -> call.resolve(value));
    }

    private void rejectOnUi(PluginCall call, String message) {
        if (getActivity() == null) {
            call.reject(message);
            return;
        }
        getActivity().runOnUiThread(() -> call.reject(message));
    }

    /** Re-evaluate at once, e.g. after a rep paid the lock away. */
    @PluginMethod
    public void refresh(PluginCall call) {
        GuardService.refresh(getContext());
        call.resolve();
    }

    /** Drops the old test debt and every borrow counter once. */
    @PluginMethod
    public void resetAccount(PluginCall call) {
        GuardService.resetAccount(getContext());
        call.resolve();
    }

    /** Openings, resisted opens and used minutes per app, last seven days. */
    @PluginMethod
    public void stats(PluginCall call) {
        call.resolve(GuardService.statsSnapshot(getContext()));
    }

    /** The stored reasons of the why question, oldest first. */
    @PluginMethod
    public void reasons(PluginCall call) {
        call.resolve(GuardService.whySnapshot(getContext()));
    }

    @PluginMethod
    public void start(PluginCall call) {
        GuardService.start(getContext());
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        GuardService.stop(getContext());
        call.resolve();
    }

    /** A party: nothing is covered until the time is over. */
    @PluginMethod
    public void startParty(PluginCall call) {
        Integer hours = call.getInt("hours");
        GuardService.startParty(getContext(), hours == null ? 0 : hours);
        JSObject result = new JSObject();
        result.put("ok", hours != null && hours > 0);
        call.resolve(result);
    }

    @PluginMethod
    public void stopParty(PluginCall call) {
        GuardService.stopParty(getContext());
        call.resolve();
    }

    /** What the guard currently sees, for the debug card in the app. */
    @PluginMethod
    public void debug(PluginCall call) {
        call.resolve(GuardService.debugSnapshot(getContext()));
    }

    /** "Train now" on the lock screen asks for the training tab once. */
    @PluginMethod
    public void takeOpenTab(PluginCall call) {
        JSObject result = new JSObject();
        result.put("tab", GuardService.takeOpenTab(getContext()));
        call.resolve(result);
    }

    /** A video or sound shared into the app, e.g. from TikTok via "Share". */
    @PluginMethod
    public void takeSharedMedia(PluginCall call) {
        call.resolve(SharedMedia.take());
    }

    /** Downloads the sound of a shared TikTok link onto the phone. */
    @PluginMethod
    public void downloadTikTokSound(PluginCall call) {
        String text = call.getString("text", "");
        call.resolve(SharedMedia.downloadTikTokSound(getContext(), text));
    }

    /** Saves a sound as a file in the phone's Download folder. */
    @PluginMethod
    public void saveSound(PluginCall call) {
        String name = call.getString("name", "Sound.mp3");
        String type = call.getString("type", "");
        String data = call.getString("data", "");
        call.resolve(SoundFile.save(getContext(), name, type, data));
    }

    /* --------------------------------------------------------- voice */

    /** Is a speech recognizer there, and is the Google one installed? */
    @PluginMethod
    public void listenAvailable(PluginCall call) {
        JSObject result = new JSObject();
        result.put("available", VoiceListener.available(getContext()));
        result.put("google", VoiceListener.googleInstalled(getContext()));
        result.put("lastError", VoiceListener.lastError());
        result.put("lastResult", VoiceListener.lastResult());
        call.resolve(result);
    }

    /** Starts one Vietnamese recognition. Old runs are stopped first. */
    @PluginMethod
    public void listenStart(PluginCall call) {
        if (getPermissionState("microphone") != PermissionState.GRANTED) {
            JSObject result = new JSObject();
            result.put("ok", false);
            result.put("error", "Mikrofon-Berechtigung fehlt");
            call.resolve(result);
            return;
        }
        String language = call.getString("language", "vi-VN");
        Integer maxSeconds = call.getInt("maxSeconds", 8);
        String prefer = call.getString("prefer", "online");
        if (voice == null) {
            voice = new VoiceListener(getContext(), (event, data) -> notifyListeners(event, data));
        }
        JSObject result = new JSObject();
        result.put("ok", true);
        result.put("prefer", prefer == null ? "online" : prefer);
        call.resolve(result);
        voice.start(language == null ? "vi-VN" : language, maxSeconds == null ? 8 : maxSeconds);
    }

    /** Stops the running recognition and frees the recognizer. */
    @PluginMethod
    public void listenStop(PluginCall call) {
        if (voice != null) voice.stop();
        call.resolve();
    }

    /** Microphone permission without asking: granted, asked before, can ask again. */
    @PluginMethod
    public void listenPermission(PluginCall call) {
        call.resolve(micPermissionStatus());
    }

    /** Shows Android's microphone dialog once. */
    @PluginMethod
    public void requestListenPermission(PluginCall call) {
        getContext().getSharedPreferences("smk-voice", Context.MODE_PRIVATE)
                .edit().putBoolean("micAsked", true).apply();
        requestPermissionForAlias("microphone", call, "microphonePermission");
    }

    @PermissionCallback
    private void microphonePermission(PluginCall call) {
        JSObject result = micPermissionStatus();
        if (call != null) call.resolve(result);
    }

    private JSObject micPermissionStatus() {
        boolean granted = getPermissionState("microphone") == PermissionState.GRANTED;
        boolean asked = getContext().getSharedPreferences("smk-voice", Context.MODE_PRIVATE).getBoolean("micAsked", false);
        boolean canAskAgain = granted;
        if (!granted) {
            boolean rationale = false;
            try {
                Activity activity = getActivity();
                rationale = activity != null
                        && activity.shouldShowRequestPermissionRationale(Manifest.permission.RECORD_AUDIO);
            } catch (Exception ignored) {
                rationale = false;
            }
            // After the first "no" Android can still ask again; only a second
            // "no" (or "don't ask again") makes the dialog unavailable.
            canAskAgain = rationale || !asked;
        }
        JSObject result = new JSObject();
        result.put("granted", granted);
        result.put("asked", asked);
        result.put("canAskAgain", canAskAgain);
        return result;
    }

    /** Remembers that the microphone dialog was shown, then reports the answer. */
    @PluginMethod
    public void markMicAsked(PluginCall call) {
        getContext().getSharedPreferences("smk-voice", Context.MODE_PRIVATE)
                .edit().putBoolean("micAsked", true).apply();
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }

    /** Opens this app's Android settings page (for a permanently denied permission). */
    @PluginMethod
    public void openAppSettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                    Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not open the app settings", error);
        }
    }

    /** Starts background playback of one sound or a whole collection. */
    @PluginMethod
    public void soundPlay(PluginCall call) {
        String tracks = call.getString("tracks", "[]");
        Integer index = call.getInt("index", 0);
        Boolean loop = call.getBoolean("loop", false);
        String label = call.getString("label", "Sounds");
        String repeat = call.getString("repeat", "");
        SoundService.play(
                getContext(),
                tracks,
                index == null ? 0 : index,
                loop != null && loop,
                label == null ? "Sounds" : label,
                repeat == null ? "" : repeat);
        JSObject result = new JSObject();
        result.put("ok", true);
        call.resolve(result);
    }

    @PluginMethod
    public void soundNext(PluginCall call) {
        SoundService.next(getContext());
        call.resolve();
    }

    @PluginMethod
    public void soundPrevious(PluginCall call) {
        SoundService.previous(getContext());
        call.resolve();
    }

    @PluginMethod
    public void soundSeek(PluginCall call) {
        Integer position = call.getInt("positionMs", 0);
        SoundService.seek(getContext(), position == null ? 0 : position);
        call.resolve();
    }

    @PluginMethod
    public void soundSetRepeat(PluginCall call) {
        SoundService.setRepeat(getContext(), call.getString("repeat", "off"));
        call.resolve();
    }

    /** Android 13+ notification permission, asked at the first sound play. */
    @PluginMethod
    public void soundNotificationPermission(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", Build.VERSION.SDK_INT < 33 || getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void requestSoundNotificationPermission(PluginCall call) {
        if (Build.VERSION.SDK_INT < 33) {
            JSObject result = new JSObject();
            result.put("granted", true);
            call.resolve(result);
            return;
        }
        requestPermissionForAlias("notifications", call, "soundNotificationCallback");
    }

    @PermissionCallback
    private void soundNotificationCallback(PluginCall call) {
        if (call == null) return;
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("notifications") == PermissionState.GRANTED);
        call.resolve(result);
    }

    /** Opens the Android share sheet with a saved copy of this sound. */
    @PluginMethod
    public void shareSound(PluginCall call) {
        String name = call.getString("name", "Sound.mp3");
        String type = call.getString("type", "");
        String data = call.getString("data", "");
        call.resolve(SoundFile.share(getContext(), name, type, data));
    }

    /** Pause keeps the place; resume continues from there. */
    @PluginMethod
    public void soundPause(PluginCall call) {
        SoundService.pause(getContext());
        call.resolve();
    }

    @PluginMethod
    public void soundResume(PluginCall call) {
        SoundService.resume(getContext());
        call.resolve();
    }

    @PluginMethod
    public void soundStop(PluginCall call) {
        SoundService.stop(getContext());
        call.resolve();
    }

    /** What plays right now: active, paused, index, position, title. */
    @PluginMethod
    public void soundStatus(PluginCall call) {
        call.resolve(SoundService.status());
    }

    /** Today's paid minutes and paid task ids, for the badges in the app. */
    @PluginMethod
    public void planCreditState(PluginCall call) {
        call.resolve(GuardService.planCreditState(getContext()));
    }

    /** Credits a Daily Plan task after the app got Notion's confirmation. */
    @PluginMethod
    public void creditPlanTask(PluginCall call) {
        String id = call.getString("id", "");
        Integer bonus = call.getInt("bonus", -1);
        call.resolve(GuardService.creditPlanTask(getContext(), id, bonus == null ? -1 : bonus));
    }


    /** "15 Min borgen" from the app itself, with the same debt limit as the lock screen. */
    @PluginMethod
    public void borrow(PluginCall call) {
        Integer minutes = call.getInt("minutes");
        JSObject result = new JSObject();
        result.put("ok", GuardService.borrow(getContext(), minutes == null ? 15 : minutes));
        call.resolve(result);
    }

    /** Reopens the app that was covered last, so training ends where scrolling stopped. */
    @PluginMethod
    public void openLastBlocked(PluginCall call) {
        JSObject result = new JSObject();
        result.put("ok", GuardService.openLastBlocked(getContext()));
        call.resolve(result);
    }

    private boolean imageExists(String name) {
        File file = new File(getContext().getFilesDir(), name);
        return file.exists() && file.length() > 0;
    }

    private boolean lockImageExists() {
        return imageExists("lock.jpg");
    }

    private boolean reasonImageExists() {
        return imageExists("reason.jpg");
    }

    @PluginMethod
    public void lockImage(PluginCall call) {
        JSObject result = new JSObject();
        result.put("custom", lockImageExists());
        call.resolve(result);
    }

    /** Gallery picker; the picture is scaled down and stored in filesDir. */
    @PluginMethod
    public void pickLockImage(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        startActivityForResult(call, intent, "lockImagePicked");
    }

    @ActivityCallback
    private void lockImagePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            JSObject response = new JSObject();
            response.put("custom", lockImageExists());
            call.resolve(response);
            return;
        }
        if (!storeLockImage(uri)) {
            call.reject("Bild konnte nicht gespeichert werden");
            return;
        }
        GuardService.markDirty();
        JSObject response = new JSObject();
        response.put("custom", true);
        call.resolve(response);
    }

    @PluginMethod
    public void clearLockImage(PluginCall call) {
        File file = new File(getContext().getFilesDir(), "lock.jpg");
        //noinspection ResultOfMethodCallIgnored
        file.delete();
        GuardService.markDirty();
        call.resolve();
    }

    /**
     * Max 1600 px on the long edge, JPEG in filesDir: small enough to draw
     * instantly on the lock screen, big enough for any phone.
     */
    private boolean storeLockImage(Uri uri) {
        return storeImage(uri, "lock.jpg");
    }

    private boolean storeImage(Uri uri, String imageName) {
        try {
            BitmapFactory.Options bounds = new BitmapFactory.Options();
            bounds.inJustDecodeBounds = true;
            try (InputStream probe = getContext().getContentResolver().openInputStream(uri)) {
                BitmapFactory.decodeStream(probe, null, bounds);
            }
            int longest = Math.max(bounds.outWidth, bounds.outHeight);
            int sample = 1;
            while (longest > 0 && longest / (sample * 2) >= 1600) sample *= 2;

            BitmapFactory.Options options = new BitmapFactory.Options();
            options.inSampleSize = sample;
            Bitmap source;
            try (InputStream in = getContext().getContentResolver().openInputStream(uri)) {
                source = BitmapFactory.decodeStream(in, null, options);
            }
            if (source == null) return false;

            int wide = source.getWidth();
            int tall = source.getHeight();
            float scale = Math.min(1f, 1600f / Math.max(wide, tall));
            Bitmap stored = scale < 1f
                    ? Bitmap.createScaledBitmap(source,
                        Math.max(1, Math.round(wide * scale)),
                        Math.max(1, Math.round(tall * scale)), true)
                    : source;

            File target = new File(getContext().getFilesDir(), imageName);
            try (FileOutputStream out = new FileOutputStream(target)) {
                stored.compress(Bitmap.CompressFormat.JPEG, 88, out);
            }
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    /** Minutes borrowed from the lock screen, each with the day it happened. */
    @PluginMethod
    public void takeBorrowed(PluginCall call) {
        call.resolve(GuardService.takeBorrowed(getContext()));
    }

    /** Vocabulary answers given on the lock screen, handed over once. */
    @PluginMethod
    public void takeLearnAnswers(PluginCall call) {
        call.resolve(GuardService.takeLearnAnswers(getContext()));
    }

    /* --------------------------------------------------------- why picture */

    @PluginMethod
    public void reasonImage(PluginCall call) {
        JSObject result = new JSObject();
        result.put("custom", reasonImageExists());
        call.resolve(result);
    }

    @PluginMethod
    public void pickReasonImage(PluginCall call) {
        Intent intent = new Intent(Intent.ACTION_OPEN_DOCUMENT);
        intent.addCategory(Intent.CATEGORY_OPENABLE);
        intent.setType("image/*");
        startActivityForResult(call, intent, "reasonImagePicked");
    }

    @ActivityCallback
    private void reasonImagePicked(PluginCall call, ActivityResult result) {
        if (call == null) return;
        Uri uri = result.getData() == null ? null : result.getData().getData();
        if (result.getResultCode() != Activity.RESULT_OK || uri == null) {
            JSObject response = new JSObject();
            response.put("custom", reasonImageExists());
            call.resolve(response);
            return;
        }
        if (!storeImage(uri, "reason.jpg")) {
            call.reject("Bild konnte nicht gespeichert werden");
            return;
        }
        GuardService.markDirty();
        JSObject response = new JSObject();
        response.put("custom", true);
        call.resolve(response);
    }

    @PluginMethod
    public void clearReasonImage(PluginCall call) {
        File file = new File(getContext().getFilesDir(), "reason.jpg");
        //noinspection ResultOfMethodCallIgnored
        file.delete();
        GuardService.markDirty();
        call.resolve();
    }
}
