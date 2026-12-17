package app.socialmediakiller;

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
import androidx.credentials.Credential;
import androidx.credentials.CredentialManager;
import androidx.credentials.CredentialManagerCallback;
import androidx.credentials.CustomCredential;
import androidx.credentials.GetCredentialRequest;
import androidx.credentials.GetCredentialResponse;
import androidx.credentials.exceptions.GetCredentialException;
import androidx.core.content.ContextCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.UserRecoverableAuthException;
import com.google.android.libraries.identity.googleid.GetGoogleIdOption;
import com.google.android.libraries.identity.googleid.GoogleIdTokenCredential;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.TreeMap;

@CapacitorPlugin(name = "Guard")
public class GuardPlugin extends Plugin {

    /** The account that waits for the consent screen. */
    private String pendingEmail = "";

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
                pauseResetMinutes == null ? 60 : pauseResetMinutes,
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

    /* ------------------------------------------------------------ google */

    /** What the app may show: is a client ID set, is an account connected. */
    @PluginMethod
    public void gmailStatus(PluginCall call) {
        call.resolve(GmailAuth.status(getContext()));
    }

    /**
     * Sign in with Google through Credential Manager. The account picker is
     * Google's own; the app sees the address and a token, never a password.
     */
    @PluginMethod
    public void gmailSignIn(PluginCall call) {
        String clientId = call.getString("clientId", "");
        if (clientId == null || clientId.trim().isEmpty()) {
            clientId = GmailAuth.clientId(getContext());
        }
        if (clientId == null || clientId.trim().isEmpty()) {
            call.reject("Keine Google-Client-ID eingerichtet.");
            return;
        }
        GmailAuth.setClientId(getContext(), clientId);
        if (getActivity() == null) {
            call.reject("Die Anmeldung braucht die geöffnete App.");
            return;
        }

        GetGoogleIdOption option = new GetGoogleIdOption.Builder()
                .setFilterByAuthorizedAccounts(false)
                .setServerClientId(clientId.trim())
                .setAutoSelectEnabled(false)
                .build();
        GetCredentialRequest request = new GetCredentialRequest.Builder()
                .addCredentialOption(option)
                .build();

        try {
            CredentialManager manager = CredentialManager.create(getContext());
            manager.getCredentialAsync(
                    getActivity(),
                    request,
                    null,
                    ContextCompat.getMainExecutor(getContext()),
                    new CredentialManagerCallback<GetCredentialResponse, GetCredentialException>() {
                        @Override
                        public void onResult(GetCredentialResponse result) {
                            Credential credential = result.getCredential();
                            if (!(credential instanceof CustomCredential)) {
                                call.reject("Google hat kein passendes Konto geliefert.");
                                return;
                            }
                            CustomCredential custom = (CustomCredential) credential;
                            if (!GoogleIdTokenCredential.TYPE_GOOGLE_ID_TOKEN_CREDENTIAL
                                    .equals(custom.getType())) {
                                call.reject("Google hat kein passendes Konto geliefert.");
                                return;
                            }
                            try {
                                GoogleIdTokenCredential google =
                                        GoogleIdTokenCredential.createFrom(custom.getData());
                                signInToken(call, google.getId());
                            } catch (Exception error) {
                                call.reject("Google-Konto konnte nicht gelesen werden.");
                            }
                        }

                        @Override
                        public void onError(GetCredentialException error) {
                            call.reject("Google-Anmeldung abgebrochen.");
                        }
                    });
        } catch (Exception error) {
            call.reject("Google-Anmeldung ist auf diesem Gerät nicht verfügbar.");
        }
    }

    /** The Gmail token for one account, off the main thread. */
    private void signInToken(final PluginCall call, final String email) {
        if (email == null || email.trim().isEmpty()) {
            call.reject("Kein Google-Konto gewählt.");
            return;
        }
        new Thread(() -> {
            try {
                String token = GoogleAuthUtil.getToken(getContext(), email, GmailAuth.SCOPE);
                if (token == null || token.isEmpty()) {
                    rejectOnUi(call, "Google hat kein Zugriffstoken geliefert.");
                    return;
                }
                GmailAuth.save(getContext(), email, token);
                resolveOnUi(call, GmailAuth.status(getContext()));
            } catch (UserRecoverableAuthException recoverable) {
                // The Gmail scope needs one consent screen. Show it, then retry.
                pendingEmail = email;
                if (getActivity() == null) {
                    rejectOnUi(call, "Die Zustimmung braucht die geöffnete App.");
                    return;
                }
                getActivity().runOnUiThread(() ->
                        startActivityForResult(call, recoverable.getIntent(), "gmailConsent"));
            } catch (Exception error) {
                rejectOnUi(call, "Google-Anmeldung fehlgeschlagen.");
            }
        }, "gmail-sign-in").start();
    }

    /** Back from Google's consent screen: fetch the token again. */
    @ActivityCallback
    private void gmailConsent(PluginCall call, ActivityResult result) {
        if (call == null) return;
        if (result.getResultCode() != Activity.RESULT_OK) {
            call.reject("Zugriff auf Gmail wurde nicht erlaubt.");
            return;
        }
        signInToken(call, pendingEmail);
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
