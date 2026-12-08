package app.socialmediakiller;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.app.usage.UsageEvents;
import android.app.usage.UsageStats;
import android.app.usage.UsageStatsManager;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.content.pm.ServiceInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.SurfaceTexture;
import android.graphics.Typeface;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.hardware.Camera;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.TextureView;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.view.inputmethod.InputMethodManager;
import android.widget.Button;
import android.widget.EditText;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.Collections;
import java.util.List;
import java.util.Map;

/**
 * Runs while the phone is unlocked. It asks Android which app is in front,
 * counts the time of the watched apps and covers them once their group's
 * minutes are gone. Nothing is covered while another app or the home screen
 * is in front.
 */
public class GuardService extends Service {

    private static final String CHANNEL = "guard";
    private static final int NOTIFICATION_ID = 4711;
    private static final String PREFS = "guard";
    /** Fast enough that the lock shows up right after opening the app. */
    private static final long TICK_MS = 2000L;
    /** One tap on the lock screen buys this much, and it is owed tomorrow. */
    private static final int BORROW_MINUTES = 15;
    /** A hint after ten minutes of scrolling, the forced pause after twenty. */
    private static final long SCROLL_HINT_MS = 10 * 60_000L;
    private static final long SCROLL_BREATH_MS = 20 * 60_000L;
    private static final long SCROLL_COOLDOWN_MS = 3 * 60_000L;
    private static final int SCROLL_BREATH_SECONDS = 15;

    private static boolean running = false;
    /** The live service, so a config change can re-evaluate immediately. */
    private static volatile GuardService instance = null;
    /** Set when the wallpaper or the account changed, so overlays are rebuilt. */
    private static volatile boolean overlayDirty = false;

    /* Snapshot of the last tick, so the app can show what the guard sees. */
    private static volatile String dbgForeground = null;
    private static volatile String dbgGroupId = null;
    private static volatile String dbgGroupName = null;
    private static volatile int dbgUsed = 0;
    private static volatile int dbgAllowed = 0;
    private static volatile String dbgOverlay = null;
    private static volatile String dbgGroups = "[]";
    private static volatile String dbgPause = "";
    private static volatile long dbgAt = 0;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Handler overlayHandler = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private WindowManager windowManager;
    private View overlay;
    private String overlayKind;
    private String overlayGroupId;
    /** quiet / school when the lock is a time window, otherwise null. */
    private String overlayReason;
    private long lastBreakAt = 0;
    private String lastGroupId = null;
    private long entryAt = 0;
    private boolean pauseShownForEntry = false;
    private long lastPauseAt = 0;
    private boolean hintFiveShown = false;
    private boolean hintOneShown = false;
    private boolean brakeTenShown = false;
    private boolean brakeTwentyShown = false;
    private long cooldownUntil = 0;
    private long lastPresenceAt = 0;
    private Camera mirrorCamera;
    private String statsJson = "";
    /** The last shade line, so the notification is only rebuilt when it changes. */
    private String notificationKey = "";

    /** One set of apps with one daily limit. */
    private static final class Group {
        final String id;
        final String name;
        final int minutes;
        final List<String> packages;

        Group(String id, String name, int minutes, List<String> packages) {
            this.id = id;
            this.name = name;
            this.minutes = minutes;
            this.packages = packages;
        }
    }

    public static boolean isRunning() {
        return running;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    /**
     * The app's view: the watched groups, today's earned minutes and every
     * pause setting. The account itself (carry, borrows, debt, used) stays in
     * the guard, so a config can never overwrite it with a second calculation.
     */
    public static void saveConfig(Context context, String groupsJson, int bonus,
                                  int breakEvery, int maxDebt, int pushupRate,
                                  String openPause, int pauseSeconds, int pauseSkipMinutes,
                                  boolean quietEnabled, int quietStart, int quietEnd,
                                  boolean schoolEnabled, int schoolStart, int schoolEnd,
                                  int pauseGrowMax, boolean intentLimit, String reason,
                                  String vocab, int altBonus, String learnVocab, boolean learnVocabAlt) {
        SharedPreferences store = prefs(context);
        // Also rolling over here: a config that arrives after midnight must
        // still remember yesterday's borrows before it replaces the numbers.
        rollover(store);
        migrateAccount(store);
        store.edit()
                .putString("groups", groupsJson == null ? "[]" : groupsJson)
                .putInt("bonus", Math.max(0, bonus))
                .putInt("breakEvery", Math.max(0, breakEvery))
                .putInt("maxDebt", Math.max(0, maxDebt))
                .putInt("pushupRate", Math.max(1, pushupRate))
                .putString("openPause", openPause == null ? "breath" : openPause)
                .putInt("pauseSeconds", Math.min(15, Math.max(3, pauseSeconds)))
                .putInt("pauseSkipMinutes", Math.max(0, pauseSkipMinutes))
                .putBoolean("quietEnabled", quietEnabled)
                .putInt("quietStart", Math.max(0, Math.min(23, quietStart)))
                .putInt("quietEnd", Math.max(0, Math.min(23, quietEnd)))
                .putBoolean("schoolEnabled", schoolEnabled)
                .putInt("schoolStart", Math.max(0, Math.min(23, schoolStart)))
                .putInt("schoolEnd", Math.max(0, Math.min(23, schoolEnd)))
                .putInt("pauseGrowMax", Math.max(0, Math.min(90, pauseGrowMax)))
                .putBoolean("intentLimit", intentLimit)
                .putString("reason", reason == null ? "" : reason.substring(0, Math.min(120, reason.length())))
                .putString("vocab", vocab == null ? "[]" : vocab)
                .putInt("altBonus", Math.max(0, Math.min(5, altBonus)))
                .putString("learnVocab", learnVocab == null ? "[]" : learnVocab)
                .putBoolean("learnVocabAlt", learnVocabAlt)
                .apply();
        // A rep that just paid the debt must clear the lock at once.
        overlayDirty = true;
        recordEarned(store, bonus);
        refresh(context);
    }

    /** Re-evaluate now instead of waiting up to two seconds for the next tick. */
    public static void refresh(Context context) {
        GuardService service = instance;
        if (service != null) {
            service.handler.post(service.tick);
        } else if (running) {
            start(context);
        }
    }

    /**
     * Ends the old double ledger once: borrows and debt go to zero, training
     * and statistics stay. Called automatically on the first start after the
     * update and from "Konto zurücksetzen".
     */
    public static void resetAccount(Context context) {
        SharedPreferences store = prefs(context);
        store.edit()
                .putInt("carry", 0)
                .putInt("debtCarry", 0)
                .putInt("borrowTotal", 0)
                .putInt("dayLeft", 0)
                .putString("reportedByDay", "{}")
                .putInt("accountV", 2)
                .apply();
        overlayDirty = true;
        refresh(context);
    }

    /** One-time cleanup for installs that still carry the old test debt. */
    private static void migrateAccount(SharedPreferences store) {
        if (store.getInt("accountV", 1) >= 2) return;
        store.edit()
                .putInt("carry", 0)
                .putInt("debtCarry", 0)
                .putInt("borrowTotal", 0)
                .putInt("dayLeft", 0)
                .putString("reportedByDay", "{}")
                .putInt("accountV", 2)
                .apply();
        overlayDirty = true;
    }

    /** Sum of all group limits, used to cap the carry. */
    private static int totalLimits(SharedPreferences store) {
        int total = 0;
        try {
            JSONArray array = new JSONArray(store.getString("groups", "[]"));
            for (int index = 0; index < array.length(); index++) {
                JSONObject item = array.optJSONObject(index);
                if (item == null) continue;
                total += Math.max(0, item.optInt("minutes", 0));
            }
        } catch (Exception ignored) {
            return 0;
        }
        return total;
    }

    /** Called when the custom lock wallpaper is picked or removed. */
    public static void markDirty() {
        overlayDirty = true;
        GuardService service = instance;
        if (service != null) service.handler.post(service.tick);
    }

    /**
     * Buys minutes on every watched group, up to the debt limit. The minutes are
     * reported back so the web ledger records them and they are owed tomorrow.
     */
    public static boolean borrow(Context context, int minutes) {
        if (minutes <= 0) return false;
        SharedPreferences store = prefs(context);
        rollover(store);
        int maxDebt = Math.max(0, store.getInt("maxDebt", 90));
        int borrowed = Math.max(0, store.getInt("borrowTotal", 0));
        if (borrowed + minutes > maxDebt) return false;
        try {
            JSONObject reported = reportedByDay(store);
            addReported(reported, dayKey(), minutes);
            store.edit()
                    .putInt("borrowTotal", borrowed + minutes)
                    .putString("reportedByDay", reported.toString())
                    .apply();
            overlayDirty = true;
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    /**
     * A party: for the next hours nothing is covered at all. Usage is not
     * turned into debt; when the party ends the minutes are credited back so
     * the day looks exactly as it did before.
     */
    public static void startParty(Context context, int hours) {
        if (hours <= 0) return;
        SharedPreferences store = prefs(context);
        rollover(store);
        long now = System.currentTimeMillis();
        store.edit()
                .putLong("partyStart", now)
                .putLong("partyEnd", now + hours * 3_600_000L)
                .putInt("partyStartUsed", totalUsedToday(context))
                .putBoolean("partyWarned", false)
                .apply();
        overlayDirty = true;
        GuardService service = instance;
        if (service != null) {
            service.removeOverlay();
            service.lastGroupId = null;
            service.handler.post(service.tick);
        }
    }

    /** End a party early; the guard credits its minutes back. */
    public static void stopParty(Context context) {
        finishParty(context);
        refresh(context);
    }

    /**
     * Closes the party ledger: the minutes the watched apps were in front
     * during the party become free credit, and the party time goes into the
     * statistics. Called by the app and by the tick when the time is over.
     */
    private static void finishParty(Context context) {
        SharedPreferences store = prefs(context);
        long start = store.getLong("partyStart", 0);
        long end = store.getLong("partyEnd", 0);
        if (start <= 0 && end <= 0) return;
        long now = System.currentTimeMillis();
        int usedNow = totalUsedToday(context);
        int delta = Math.max(0, usedNow - store.getInt("partyStartUsed", usedNow));
        long measured = start > 0 ? (Math.min(now, end > 0 ? end : now) - start) / 60_000L : 0;
        int minutes = (int) Math.max(0, Math.min(720, measured));
        // Credit only usage that really happened while the party ran, capped
        // at the party itself: scrolling after the party stays normal usage.
        int credit = Math.max(0, store.getInt("freeCredit", 0)) + Math.min(delta, Math.max(0, minutes));
        recordParty(store, minutes);
        store.edit()
                .putInt("freeCredit", credit)
                .putLong("partyStart", 0)
                .putLong("partyEnd", 0)
                .putInt("partyStartUsed", 0)
                .putBoolean("partyWarned", false)
                .apply();
        overlayDirty = true;
    }

    private static void recordParty(SharedPreferences store, int minutes) {
        recordParty(store, minutes, dayKey());
    }

    private static void recordParty(SharedPreferences store, int minutes, String day) {
        try {
            JSONObject all = statsAll(store);
            JSONObject record = statsDay(all, day);
            record.put("party", Math.max(0, record.optInt("party", 0)) + Math.max(0, minutes));
            store.edit().putString("stats", all.toString()).apply();
        } catch (Exception ignored) {
            // statistics are nice, the party still works
        }
    }

    /** Foreground minutes of every watched app today, across all groups. */
    private static int totalUsedToday(Context context) {
        SharedPreferences store = prefs(context);
        UsageStatsManager manager = (UsageStatsManager) context.getSystemService(Context.USAGE_STATS_SERVICE);
        if (manager == null) return 0;
        Map<String, UsageStats> stats = manager.queryAndAggregateUsageStats(startOfDay(), System.currentTimeMillis());
        if (stats == null) return 0;
        int total = 0;
        try {
            JSONArray array = new JSONArray(store.getString("groups", "[]"));
            for (int index = 0; index < array.length(); index++) {
                JSONObject item = array.optJSONObject(index);
                if (item == null) continue;
                JSONArray packages = item.optJSONArray("packages");
                if (packages == null) continue;
                for (int position = 0; position < packages.length(); position++) {
                    UsageStats entry = stats.get(packages.optString(position, ""));
                    if (entry != null) total += (int) (entry.getTotalTimeInForeground() / 60_000L);
                }
            }
        } catch (Exception ignored) {
            // an unreadable config means no watched apps, not a crash
        }
        return total;
    }

    /** Opens the app that was covered last, so training ends where scrolling stopped. */
    public static boolean openLastBlocked(Context context) {
        String packageName = prefs(context).getString("lastBlockedPkg", "");
        if (packageName == null || packageName.isEmpty()) return false;
        try {
            Intent intent = context.getPackageManager().getLaunchIntentForPackage(packageName);
            if (intent == null) return false;
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            context.startActivity(intent);
            return true;
        } catch (Exception error) {
            return false;
        }
    }

    /**
     * Hands the unreported borrows to the app together with the day each one
     * happened, so the ledger books them there and its carry really is short
     * the next morning. Once they are older than today the ledger owns the
     * debt, so the guard stops subtracting it on its own.
     */
    public static JSObject takeBorrowed(Context context) {
        SharedPreferences store = prefs(context);
        rollover(store);
        JSONObject map = reportedByDay(store);

        JSArray entries = new JSArray();
        int total = 0;
        boolean fromEarlierDay = false;
        String today = dayKey();
        java.util.Iterator<String> keys = map.keys();
        while (keys.hasNext()) {
            String day = keys.next();
            int minutes = Math.max(0, map.optInt(day, 0));
            if (minutes <= 0) continue;
            if (!today.equals(day)) fromEarlierDay = true;
            JSObject entry = new JSObject();
            entry.put("day", day);
            entry.put("minutes", minutes);
            entries.put(entry);
            total += minutes;
        }

        SharedPreferences.Editor editor = store.edit()
                .putString("reportedByDay", "{}");
        if (fromEarlierDay) editor.putInt("debtCarry", 0);
        editor.apply();

        JSObject result = new JSObject();
        result.put("minutes", total);
        result.put("entries", entries);
        return result;
    }

    /** Asks the app to open a tab the next time it looks ("Train now" on the lock screen). */
    public static void requestTab(Context context, String tab) {
        prefs(context).edit().putString("openTab", tab == null ? "" : tab).apply();
    }

    /** Hands the requested tab over once, then forgets it. */
    public static String takeOpenTab(Context context) {
        SharedPreferences store = prefs(context);
        String tab = store.getString("openTab", "");
        if (tab != null && !tab.isEmpty()) store.edit().remove("openTab").apply();
        return tab == null ? "" : tab;
    }

    /** What the last tick saw: foreground app, group, counted minutes, overlay. */
    static JSObject debugSnapshot(Context context) {
        JSObject result = new JSObject();
        SharedPreferences store = prefs(context);
        result.put("running", running);

        String foreground = dbgForeground == null ? "" : dbgForeground;
        result.put("foreground", foreground);
        String label = "";
        if (!foreground.isEmpty()) {
            try {
                PackageManager manager = context.getPackageManager();
                label = manager.getApplicationLabel(manager.getApplicationInfo(foreground, 0)).toString();
            } catch (Exception ignored) {
                label = foreground;
            }
        }
        result.put("foregroundLabel", label);
        result.put("groupId", dbgGroupId == null ? "" : dbgGroupId);
        result.put("groupName", dbgGroupName == null ? "" : dbgGroupName);
        result.put("used", dbgUsed);
        result.put("allowed", dbgAllowed);
        result.put("bonus", store.getInt("bonus", 0));
        result.put("breakEvery", store.getInt("breakEvery", 0));
        result.put("overlay", dbgOverlay == null ? "" : dbgOverlay);
        result.put("updatedAt", dbgAt);
        result.put("lastBlockedPkg", store.getString("lastBlockedPkg", ""));
        result.put("lastBlockedLabel", store.getString("lastBlockedLabel", ""));
        try {
            result.put("groups", new JSArray(dbgGroups));
        } catch (Exception error) {
            result.put("groups", new JSArray());
        }

        // The one account, exactly as the guard just computed it.
        int limit = 0;
        int allowed = 0;
        int used = 0;
        try {
            JSONArray array = new JSONArray(dbgGroups);
            for (int index = 0; index < array.length(); index++) {
                JSONObject item = array.optJSONObject(index);
                if (item == null) continue;
                limit += Math.max(0, item.optInt("minutes", 0));
                allowed += Math.max(0, item.optInt("allowed", 0));
                used += Math.max(0, item.optInt("used", 0));
            }
        } catch (Exception ignored) {
            // an empty read-out is better than none
        }
        int debtStart = Math.max(0, store.getInt("debtCarry", 0));
        int owed = debtLeft(store);
        result.put("limit", limit);
        result.put("carry", store.getInt("carry", 0));
        result.put("borrowed", store.getInt("borrowTotal", 0));
        result.put("debtStart", debtStart);
        result.put("debtLeft", owed);
        result.put("debtPaid", Math.max(0, debtStart - owed));
        result.put("debt", debtStart);
        result.put("totalAllowed", allowed);
        result.put("totalLeft", Math.max(0, allowed - used));
        result.put("opens", opensToday(store, foreground));
        result.put("pause", store.getString("openPause", "breath"));
        long partyEnd = store.getLong("partyEnd", 0);
        long now = System.currentTimeMillis();
        result.put("partyMinutes", partyEnd > now ? (int) Math.ceil((partyEnd - now) / 60_000.0) : 0);
        result.put("streak", Math.max(0, store.getInt("streakCount", 0)));
        result.put("streakBest", Math.max(0, store.getInt("streakBest", 0)));
        result.put("goalMet", store.getBoolean("streakUnder", false));
        result.put("openCount", Math.max(0, store.getInt("openCount", 0)));
        return result;
    }

    public static void start(Context context) {
        Intent intent = new Intent(context, GuardService.class);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            context.startForegroundService(intent);
        } else {
            context.startService(intent);
        }
    }

    public static void stop(Context context) {
        context.stopService(new Intent(context, GuardService.class));
    }

    /** Padded, so the ledger's yyyy-mm-dd keys accept it. */
    private static String dayKey() {
        Calendar now = Calendar.getInstance();
        return dayKeyOf(now.get(Calendar.YEAR), now.get(Calendar.MONTH) + 1, now.get(Calendar.DAY_OF_MONTH));
    }

    private static String previousDayKey() {
        Calendar yesterday = Calendar.getInstance();
        yesterday.add(Calendar.DAY_OF_MONTH, -1);
        return dayKeyOf(
                yesterday.get(Calendar.YEAR),
                yesterday.get(Calendar.MONTH) + 1,
                yesterday.get(Calendar.DAY_OF_MONTH));
    }

    private static String dayKeyOf(int year, int month, int day) {
        return String.format(java.util.Locale.ROOT, "%04d-%02d-%02d", year, month, day);
    }

    /** Builds before this one wrote 2026-1-5; the ledger only knows 2026-01-05. */
    static String normalizeDay(String day) {
        if (day == null) return "";
        String trimmed = day.trim();
        String[] parts = trimmed.split("-");
        if (parts.length != 3) return trimmed;
        try {
            return dayKeyOf(
                    Integer.parseInt(parts[0]),
                    Integer.parseInt(parts[1]),
                    Integer.parseInt(parts[2]));
        } catch (NumberFormatException error) {
            return trimmed;
        }
    }

    private static long startOfDay() {
        Calendar start = Calendar.getInstance();
        start.set(Calendar.HOUR_OF_DAY, 0);
        start.set(Calendar.MINUTE, 0);
        start.set(Calendar.SECOND, 0);
        start.set(Calendar.MILLISECOND, 0);
        return start.getTimeInMillis();
    }

    @Override
    public void onCreate() {
        super.onCreate();
        prefs = prefs(this);
        windowManager = (WindowManager) getSystemService(WINDOW_SERVICE);
        lastBreakAt = System.currentTimeMillis();
        instance = this;
        migrateAccount(prefs);
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        startInForeground();
        running = true;
        handler.removeCallbacks(tick);
        handler.post(tick);
        return START_STICKY;
    }

    @Override
    public void onDestroy() {
        running = false;
        instance = null;
        handler.removeCallbacksAndMessages(null);
        removeOverlay();
        super.onDestroy();
    }

    private void startInForeground() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager != null) {
                NotificationChannel channel = new NotificationChannel(
                        CHANNEL, "Bildschirmzeit-Wächter", NotificationManager.IMPORTANCE_LOW);
                channel.setDescription("Zählt die Zeit in den gesperrten Apps.");
                manager.createNotificationChannel(channel);
            }
        }

        Notification notification = buildNotification(accountLeft());

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
        }
    }

    /** What is free right now, from the same rows the ticks use. */
    private int accountLeft() {
        List<BudgetRow> rows = budgetRows(groups(), usageToday());
        int left = 0;
        for (BudgetRow row : rows) left += Math.max(0, row.allowed - row.used);
        return left;
    }

    /**
     * The quiet, always-current account in the notification shade. Tapping it
     * opens the app, "Trainieren" asks for the camera tab.
     */
    private Notification buildNotification(int left) {
        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pending = PendingIntent.getActivity(
                this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Intent trainIntent = new Intent(this, MainActivity.class);
        trainIntent.putExtra("train", true);
        trainIntent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        PendingIntent train = PendingIntent.getActivity(
                this, 1, trainIntent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        int rate = Math.max(1, prefs.getInt("pushupRate", 5));
        int owed = debtLeft();
        String title;
        String line;
        if (prefs.getLong("partyEnd", 0) > System.currentTimeMillis()) {
            // Neutral on purpose: the shade should not tell anyone what is
            // running, only that something is running.
            title = "Läuft";
            line = "Party-Modus · Details in der App";
        } else if (owed > 0) {
            title = owed + " Min Schulden – " + repsLabel(repsFor(owed, rate));
            line = "Trainieren zahlt zuerst die Schulden ab.";
        } else if (left > 0) {
            title = "Noch " + left + " Min übrig";
            line = "Antippen zeigt dein Konto.";
        } else {
            title = "Zeit ist um";
            line = "Trainieren gibt dir wieder Zeit.";
        }

        return new NotificationCompat.Builder(this, CHANNEL)
                .setContentTitle(title)
                .setContentText(line)
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setContentIntent(pending)
                .addAction(0, "Trainieren", train)
                .build();
    }

    /** Refresh the shade line whenever the account changed. */
    private void updateNotification(int left) {
        boolean party = prefs.getLong("partyEnd", 0) > System.currentTimeMillis();
        String key = party ? "party" : (debtLeft() + ":" + left);
        if (key.equals(notificationKey)) return;
        try {
            NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
            if (manager != null) manager.notify(NOTIFICATION_ID, buildNotification(left));
            notificationKey = key;
        } catch (Exception ignored) {
            // a missed update is better than a crash
        }
    }

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            try {
                evaluate();
            } catch (Exception ignored) {
                // never let a bad frame kill the guard
            }
            handler.postDelayed(this, TICK_MS);
        }
    };

    /* ------------------------------------------------------------- state */

    private UsageStatsManager usageManager() {
        return (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
    }

    private List<Group> groups() {
        List<Group> groups = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(prefs.getString("groups", "[]"));
            for (int index = 0; index < array.length(); index++) {
                JSONObject item = array.optJSONObject(index);
                if (item == null) continue;
                JSONArray raw = item.optJSONArray("packages");
                List<String> packages = new ArrayList<>();
                if (raw != null) {
                    for (int p = 0; p < raw.length(); p++) {
                        String name = raw.optString(p, "").trim();
                        if (!name.isEmpty()) packages.add(name);
                    }
                }
                if (packages.isEmpty()) continue;
                groups.add(new Group(
                        item.optString("id", "group-" + index),
                        item.optString("name", "Apps"),
                        Math.max(0, item.optInt("minutes", 0)),
                        packages));
            }
        } catch (Exception ignored) {
            // a broken config means nothing is watched, never a crash
        }
        return groups;
    }

    /**
     * Unreported borrows, keyed by the day they happened. Older builds wrote
     * days like 2026-1-5; those keys are turned into 2026-01-05 here, because
     * the ledger refuses anything else and would drop the minutes.
     */
    private static JSONObject reportedByDay(SharedPreferences store) {
        try {
            JSONObject raw = new JSONObject(store.getString("reportedByDay", "{}"));
            JSONObject tidy = new JSONObject();
            java.util.Iterator<String> keys = raw.keys();
            boolean changed = false;
            while (keys.hasNext()) {
                String day = keys.next();
                String normal = normalizeDay(day);
                if (!normal.equals(day)) changed = true;
                addReported(tidy, normal, Math.max(0, raw.optInt(day, 0)));
            }
            if (changed) store.edit().putString("reportedByDay", tidy.toString()).apply();
            return tidy;
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private static void addReported(JSONObject map, String day, int minutes) {
        try {
            map.put(day, Math.max(0, map.optInt(day, 0)) + minutes);
        } catch (Exception ignored) {
            // a broken map only costs the ledger one line
        }
    }

    /**
     * A new day. Today's earned minutes and the ledger's carry are stale, so
     * they go to zero until the app sends new ones; yesterday's borrows stay
     * owed as debtCarry and are taken off today's allowance until the ledger
     * has them. The reported borrows are kept so the app can still collect
     * them and book them on the day they were made.
     */
    private static void rollover(SharedPreferences store) {
        // First the leftovers of older builds, so they are not lost with the day.
        migrateLegacy(store);
        String today = dayKey();
        if (today.equals(normalizeDay(store.getString("day", "")))) return;
        int borrowed = Math.max(0, store.getInt("borrowTotal", 0));
        // What was left yesterday is this day's carry (never more than one
        // day's limits). Debt is paid once, by tomorrow's smaller allowance.
        int carry = Math.min(totalLimits(store), Math.max(0, store.getInt("dayLeft", 0)));
        // The series is finalised with yesterday's own status: under the limit
        // means one more day, over it means a fresh start.
        int streak = store.getBoolean("streakUnder", false) ? store.getInt("streakCount", 0) + 1 : 0;
        int best = Math.max(store.getInt("streakBest", 0), streak);

        // A party can cross midnight. Only the part before midnight belongs to
        // yesterday's statistics; today starts a fresh party segment at 00:00
        // and its own usage baseline, so normal scrolling is never credited.
        long dayStart = startOfDay();
        long partyStart = store.getLong("partyStart", 0);
        long partyEnd = store.getLong("partyEnd", 0);
        boolean partyContinues = partyStart > 0 && partyEnd > dayStart;
        if (partyStart > 0 && partyEnd > 0) {
            long segmentEnd = Math.min(dayStart, partyEnd);
            if (segmentEnd > partyStart) {
                recordParty(store, (int) Math.max(0, (segmentEnd - partyStart) / 60_000L), previousDayKey());
            }
        }
        boolean partyWarned = partyContinues
                && store.getBoolean("partyWarned", false)
                && partyEnd - System.currentTimeMillis() <= 5 * 60_000L;

        store.edit()
                .putString("day", today)
                .putInt("debtCarry", borrowed)
                .putInt("borrowTotal", 0)
                .putInt("bonus", 0)
                .putInt("carry", carry)
                .putInt("dayLeft", 0)
                .putInt("freeCredit", 0)
                .putInt("openCount", 0)
                .putLong("partyStart", partyContinues ? dayStart : 0)
                .putLong("partyEnd", partyContinues ? partyEnd : 0)
                .putInt("partyStartUsed", 0)
                .putBoolean("partyWarned", partyWarned)
                .putInt("streakCount", streak)
                .putInt("streakBest", best)
                .putBoolean("streakUnder", true)
                .apply();
        overlayDirty = true;
    }

    /**
     * Older builds kept one unreported counter and an `extra` pot that only
     * counted for today. Both are moved over in place when the app updates: the
     * counter becomes a dated borrow (so the ledger books it on the day it
     * happened and nothing is paid twice), the pot is dropped because
     * `borrowTotal` already grants the same minutes.
     */
    private static void migrateLegacy(SharedPreferences store) {
        int legacy = store.getInt("reported", 0);
        String extra = store.getString("extra", "");
        if (legacy <= 0 && (extra == null || extra.isEmpty())) return;
        SharedPreferences.Editor editor = store.edit();
        if (legacy > 0) {
            JSONObject reported = reportedByDay(store);
            addReported(reported, legacyDay(store), legacy);
            editor.putString("reportedByDay", reported.toString());
        }
        editor.remove("reported")
                .remove("reportedDay")
                .remove("extra")
                .apply();
    }

    /**
     * The day a legacy borrow was written on. The app stored it next to the
     * counter when it knew it; otherwise the guard's last rollover day is still
     * the day the minutes were borrowed.
     */
    private static String legacyDay(SharedPreferences store) {
        String reported = normalizeDay(store.getString("reportedDay", ""));
        if (!reported.isEmpty()) return reported;
        String rolled = normalizeDay(store.getString("day", ""));
        return rolled.isEmpty() ? dayKey() : rolled;
    }

    private boolean screenAwake() {
        PowerManager power = (PowerManager) getSystemService(POWER_SERVICE);
        if (power != null && !power.isInteractive()) return false;
        KeyguardManager keyguard = (KeyguardManager) getSystemService(KEYGUARD_SERVICE);
        return keyguard == null || !keyguard.isKeyguardLocked();
    }

    /** Package of the app that is in front right now, or null if unknown. */
    private String foregroundPackage() {
        UsageStatsManager manager = usageManager();
        if (manager == null) return null;
        long now = System.currentTimeMillis();
        String last = null;
        UsageEvents events = manager.queryEvents(now - 60000L, now);
        if (events != null) {
            UsageEvents.Event event = new UsageEvents.Event();
            while (events.hasNextEvent()) {
                events.getNextEvent(event);
                int type = event.getEventType();
                if (type == UsageEvents.Event.MOVE_TO_FOREGROUND) {
                    last = event.getPackageName();
                } else if (type == UsageEvents.Event.MOVE_TO_BACKGROUND && last != null && last.equals(event.getPackageName())) {
                    last = null;
                }
            }
        }
        if (last != null) prefs.edit().putString("lastForeground", last).apply();
        else last = prefs.getString("lastForeground", null);
        return last;
    }

    private Group groupFor(String packageName, List<Group> groups) {
        if (packageName == null) return null;
        for (Group group : groups) {
            if (group.packages.contains(packageName)) return group;
        }
        return null;
    }

    /** Foreground time of every app today, fetched once per tick. */
    private Map<String, UsageStats> usageToday() {
        UsageStatsManager manager = usageManager();
        if (manager == null) return null;
        return manager.queryAndAggregateUsageStats(startOfDay(), System.currentTimeMillis());
    }

    /** Minutes the apps of one group were in the foreground today. */
    private int usedMinutes(Map<String, UsageStats> stats, Group group) {
        if (stats == null) return 0;
        long total = 0;
        for (String packageName : group.packages) {
            UsageStats entry = stats.get(packageName);
            if (entry != null) total += entry.getTotalTimeInForeground();
        }
        return (int) (total / 60000L);
    }

    /** One group's numbers for today, with the shared pot already applied. */
    private static final class BudgetRow {
        final int used;
        final int allowed;

        BudgetRow(int used, int allowed) {
            this.used = used;
            this.allowed = allowed;
        }
    }

    /** Debt is spread over the groups by their limits, so it is paid once. */
    private static int[] debtShares(int debt, int[] limits, int totalLimit) {
        int[] shares = new int[limits.length];
        if (debt <= 0 || totalLimit <= 0) return shares;
        int left = debt;
        for (int index = 0; index < limits.length; index++) {
            long share = (long) debt * limits[index] / totalLimit;
            shares[index] = (int) Math.min(limits[index], share);
            left -= shares[index];
        }
        // Integer division leaves a few minutes behind: fill up where there is room.
        for (int index = 0; index < limits.length && left > 0; index++) {
            int room = limits[index] - shares[index];
            int add = Math.min(room, left);
            shares[index] += add;
            left -= add;
        }
        return shares;
    }

    /**
     * What every group may use today. The earned minutes, the ledger's carry
     * and today's borrows are one shared pot, so a minute earned once is only
     * ever granted once, no matter how many groups are watched. Mirrors
     * src/lib/guardBudget.ts; keep the two in step.
     */
    private List<BudgetRow> budgetRows(List<Group> groups, Map<String, UsageStats> stats) {
        int pool = prefs.getInt("bonus", 0)
                + prefs.getInt("carry", 0)
                + prefs.getInt("borrowTotal", 0)
                + prefs.getInt("freeCredit", 0)
                - Math.max(0, prefs.getInt("debtCarry", 0));
        int extra = Math.max(0, pool);
        int debt = Math.max(0, -pool);

        int size = groups.size();
        int[] limits = new int[size];
        int[] used = new int[size];
        int totalLimit = 0;
        for (int index = 0; index < size; index++) {
            limits[index] = Math.max(0, groups.get(index).minutes);
            used[index] = usedMinutes(stats, groups.get(index));
            totalLimit += limits[index];
        }

        int[] shares = debtShares(debt, limits, totalLimit);
        int[] effective = new int[size];
        for (int index = 0; index < size; index++) {
            effective[index] = Math.max(0, limits[index] - shares[index]);
        }

        List<BudgetRow> rows = new ArrayList<>();
        for (int index = 0; index < size; index++) {
            // Time another group spent above its own limit comes off the pot.
            int othersOver = 0;
            for (int other = 0; other < size; other++) {
                if (other == index) continue;
                othersOver += Math.max(0, used[other] - effective[other]);
            }
            int allowed = Math.max(0, effective[index] + extra - othersOver);
            rows.add(new BudgetRow(used[index], allowed));
        }
        return rows;
    }

    /** Every group with what it has used and what it is allowed today. */
    private String groupStatusJson(List<Group> groups, List<BudgetRow> rows) {
        JSONArray array = new JSONArray();
        for (int index = 0; index < groups.size(); index++) {
            Group group = groups.get(index);
            BudgetRow row = rows.get(index);
            try {
                JSONObject item = new JSONObject();
                item.put("id", group.id);
                item.put("name", group.name);
                item.put("minutes", group.minutes);
                item.put("used", row.used);
                item.put("allowed", row.allowed);
                item.put("left", Math.max(0, row.allowed - row.used));
                array.put(item);
            } catch (Exception ignored) {
                // one broken row must not hide the others
            }
        }
        return array.toString();
    }

    /* ---------------------------------------------------------- statistics */

    private static JSONObject statsAll(SharedPreferences store) {
        try {
            return new JSONObject(store.getString("stats", "{}"));
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private static JSONObject statsDay(JSONObject all, String day) {
        JSONObject value = all.optJSONObject(day);
        if (value == null) {
            value = new JSONObject();
            try {
                all.put(day, value);
            } catch (Exception ignored) {
                return value;
            }
        }
        if (value.optJSONObject("apps") == null) {
            try {
                value.put("apps", new JSONObject());
            } catch (Exception ignored) {
                // the day stays usable without the app map
            }
        }
        return value;
    }

    private static JSONObject statsApp(JSONObject day, String pkg, String label) {
        JSONObject apps = day.optJSONObject("apps");
        if (apps == null) return null;
        JSONObject app = apps.optJSONObject(pkg);
        if (app == null) {
            app = new JSONObject();
            try {
                apps.put(pkg, app);
            } catch (Exception error) {
                return null;
            }
        }
        try {
            app.put("pkg", pkg);
            if (label != null && !label.isEmpty()) app.put("label", label);
        } catch (Exception ignored) {
            // a row without a label still counts
        }
        return app;
    }

    private static void recordEarned(SharedPreferences store, int bonus) {
        try {
            JSONObject all = statsAll(store);
            JSONObject day = statsDay(all, dayKey());
            day.put("earned", Math.max(0, bonus));
            store.edit().putString("stats", all.toString()).apply();
        } catch (Exception ignored) {
            // statistics are nice, the account is essential
        }
    }

    /** Counts one opening or one "doch nicht" for an app today. */
    private void recordStat(String pkg, String label, String field) {
        if (pkg == null || pkg.isEmpty()) return;
        try {
            JSONObject all = statsAll(prefs);
            JSONObject day = statsDay(all, dayKey());
            JSONObject app = statsApp(day, pkg, label);
            if (app == null) return;
            app.put(field, Math.max(0, app.optInt(field, 0)) + 1);
            prefs.edit().putString("stats", all.toString()).apply();
        } catch (Exception ignored) {
            // one lost counter does not break the guard
        }
    }

    /** Stores used minutes, but only when a minute really changed. */
    private void recordUsed(String pkg, String label, int minutes, int totalUsed) {
        if (pkg == null || pkg.isEmpty()) return;
        try {
            JSONObject all = statsAll(prefs);
            JSONObject day = statsDay(all, dayKey());
            JSONObject app = statsApp(day, pkg, label);
            if (app == null) return;
            if (app.optInt("used", -1) == minutes && day.optInt("used", -1) == totalUsed) return;
            app.put("used", Math.max(0, minutes));
            day.put("used", Math.max(0, totalUsed));
            prefs.edit().putString("stats", all.toString()).apply();
        } catch (Exception ignored) {
            // never let a statistic break a tick
        }
    }

    /** What the day allowed, for the streak and the weekly review. */
    private void recordAllowed(List<BudgetRow> rows) {
        int allowed = 0;
        for (BudgetRow row : rows) allowed += Math.max(0, row.allowed);
        try {
            JSONObject all = statsAll(prefs);
            JSONObject day = statsDay(all, dayKey());
            if (day.optInt("allowed", -1) == allowed) return;
            day.put("allowed", Math.max(0, allowed));
            prefs.edit().putString("stats", all.toString()).apply();
        } catch (Exception ignored) {
            // a statistic is never worth a tick
        }
    }

    /** Latest time in a watched app and the nights after midnight. */
    private void recordPresence() {
        try {
            JSONObject all = statsAll(prefs);
            JSONObject day = statsDay(all, dayKey());
            Calendar clock = Calendar.getInstance();
            String late = String.format(java.util.Locale.ROOT, "%02d:%02d",
                    clock.get(Calendar.HOUR_OF_DAY), clock.get(Calendar.MINUTE));
            boolean changed = false;
            if (late.compareTo(day.optString("late", "")) > 0) {
                day.put("late", late);
                changed = true;
            }
            if (clock.get(Calendar.HOUR_OF_DAY) < 5 && day.optInt("night", 0) != 1) {
                day.put("night", 1);
                changed = true;
            }
            if (changed) prefs.edit().putString("stats", all.toString()).apply();
        } catch (Exception ignored) {
            // one missed late line is harmless
        }
    }

    /** A short, soft double buzz: five minutes of party left. */
    private void vibrateSoft() {
        try {
            Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
            if (vibrator == null || !vibrator.hasVibrator()) return;
            long[] pattern = new long[]{0, 40, 80, 40};
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1));
            } else {
                vibrator.vibrate(pattern, -1);
            }
        } catch (Exception ignored) {
            // no vibrator, no problem
        }
    }

    static int opensToday(SharedPreferences store, String pkg) {
        if (pkg == null || pkg.isEmpty()) return 0;
        JSONObject all = statsAll(store);
        JSONObject day = all.optJSONObject(dayKey());
        if (day == null) return 0;
        JSONObject apps = day.optJSONObject("apps");
        if (apps == null) return 0;
        JSONObject app = apps.optJSONObject(pkg);
        return app == null ? 0 : Math.max(0, app.optInt("opens", 0));
    }

    /**
     * The last two weeks, per app. The statistics view shows the last seven
     * days and compares them with the seven before, so both weeks have to be
     * in the snapshot.
     */
    static JSObject statsSnapshot(Context context) {
        SharedPreferences store = prefs(context);
        JSONObject all = statsAll(store);
        JSArray days = new JSArray();

        for (int offset = 13; offset >= 0; offset--) {
            Calendar calendar = Calendar.getInstance();
            calendar.add(Calendar.DAY_OF_MONTH, -offset);
            String key = dayKeyOf(
                    calendar.get(Calendar.YEAR),
                    calendar.get(Calendar.MONTH) + 1,
                    calendar.get(Calendar.DAY_OF_MONTH));

            JSONObject raw = all.optJSONObject(key);
            JSArray apps = new JSArray();
            int used = 0;
            int earned = 0;
            int allowed = 0;
            int night = 0;
            int party = 0;
            String late = "";
            if (raw != null) {
                used = Math.max(0, raw.optInt("used", 0));
                earned = Math.max(0, raw.optInt("earned", 0));
                allowed = Math.max(0, raw.optInt("allowed", 0));
                night = Math.max(0, raw.optInt("night", 0));
                party = Math.max(0, raw.optInt("party", 0));
                late = raw.optString("late", "");
                JSONObject map = raw.optJSONObject("apps");
                List<String> packages = new ArrayList<>();
                if (map != null) {
                    java.util.Iterator<String> keys = map.keys();
                    while (keys.hasNext()) packages.add(keys.next());
                }
                packages.sort((a, b) -> {
                    JSONObject left = map == null ? null : map.optJSONObject(a);
                    JSONObject right = map == null ? null : map.optJSONObject(b);
                    int leftUsed = left == null ? 0 : left.optInt("used", 0);
                    int rightUsed = right == null ? 0 : right.optInt("used", 0);
                    return Integer.compare(rightUsed, leftUsed);
                });
                for (String pkg : packages) {
                    JSONObject app = map == null ? null : map.optJSONObject(pkg);
                    if (app == null) continue;
                    JSObject item = new JSObject();
                    item.put("pkg", pkg);
                    item.put("label", app.optString("label", pkg));
                    item.put("opens", Math.max(0, app.optInt("opens", 0)));
                    item.put("resisted", Math.max(0, app.optInt("resisted", 0)));
                    item.put("used", Math.max(0, app.optInt("used", 0)));
                    apps.put(item);
                }
            }

            JSObject day = new JSObject();
            day.put("day", key);
            day.put("earned", earned);
            day.put("used", used);
            day.put("allowed", allowed);
            day.put("late", late);
            day.put("night", night);
            day.put("party", party);
            day.put("apps", apps);
            days.put(day);
        }

        JSObject result = new JSObject();
        result.put("days", days);
        return result;
    }

    /* ------------------------------------------------------------ decide */

    private void evaluate() {
        long now = System.currentTimeMillis();
        dbgAt = now;

        // Midnight can pass with the guard running and the app closed.
        rollover(prefs);
        migrateAccount(prefs);

        // A party covers nothing at all: no pause, no break, no night lock,
        // no limit. Usage is credited back when it ends.
        long partyEnd = prefs.getLong("partyEnd", 0);
        if (partyEnd > 0) {
            if (now < partyEnd) {
                if (overlay != null) removeOverlay();
                dbgAt = now;
                dbgOverlay = null;
                dbgGroupId = null;
                dbgGroupName = null;
                dbgUsed = 0;
                dbgAllowed = 0;
                if (!prefs.getBoolean("partyWarned", false) && partyEnd - now <= 5 * 60_000L) {
                    prefs.edit().putBoolean("partyWarned", true).apply();
                    vibrateSoft();
                }
                updateNotification(0);
                return;
            }
            finishParty(this);
        }

        if (!screenAwake()) {
            dbgForeground = null;
            dbgGroupId = null;
            dbgGroupName = null;
            dbgUsed = 0;
            dbgAllowed = 0;
            removeOverlay();
            dbgOverlay = null;
            lastGroupId = null;
            return;
        }

        List<Group> groups = groups();
        Map<String, UsageStats> stats = usageToday();
        List<BudgetRow> rows = budgetRows(groups, stats);
        String foreground = foregroundPackage();
        Group group = groupFor(foreground, groups);

        dbgForeground = foreground;
        dbgGroups = groupStatusJson(groups, rows);
        dbgPause = prefs.getString("openPause", "breath");
        dbgGroupId = null;
        dbgGroupName = null;
        dbgUsed = 0;
        dbgAllowed = 0;

        // What is left right now becomes tomorrow's carry. Written only when
        // it changes, so the disk is not touched every two seconds.
        int leftSum = 0;
        for (BudgetRow row : rows) leftSum += Math.max(0, row.allowed - row.used);
        if (leftSum != prefs.getInt("dayLeft", -1)) prefs.edit().putInt("dayLeft", leftSum).apply();
        updateNotification(leftSum);
        recordAllowed(rows);
        // Under the limit is the goal; the value is what the next midnight
        // turns into one more day of the series.
        boolean under = leftSum > 0;
        if (under != prefs.getBoolean("streakUnder", false)) {
            prefs.edit().putBoolean("streakUnder", under).apply();
        }

        if (group == null) {
            // Not one of the watched apps: never cover anything here.
            removeOverlay();
            dbgOverlay = null;
            lastGroupId = null;
            return;
        }

        boolean entered = !group.id.equals(lastGroupId);
        if (entered) {
            // Fresh entry into a watched app: the pause clock and the visit's
            // hints start here, and one opening is counted for the stats.
            lastGroupId = group.id;
            entryAt = now;
            pauseShownForEntry = false;
            hintFiveShown = false;
            hintOneShown = false;
            brakeTenShown = false;
            brakeTwentyShown = false;
            lastBreakAt = now;
            prefs.edit()
                    .putInt("openCount", prefs.getInt("openCount", 0) + 1)
                    .remove("visitLimitUntil")
                    .remove("visitGroup")
                    .remove("visitMinutes")
                    .apply();
            recordStat(foreground, labelOf(foreground), "opens");
            if ("block".equals(overlayKind) && !group.id.equals(overlayGroupId)) removeOverlay();
        }
        if (now - lastPresenceAt >= 60_000L) {
            lastPresenceAt = now;
            recordPresence();
        }

        BudgetRow row = rows.get(groups.indexOf(group));
        int allowed = row.allowed;
        int used = row.used;
        int left = Math.max(0, allowed - used);
        dbgGroupId = group.id;
        dbgGroupName = group.name;
        dbgUsed = used;
        dbgAllowed = allowed;

        int totalUsed = 0;
        for (BudgetRow other : rows) totalUsed += other.used;
        if (foreground != null) recordUsed(foreground, labelOf(foreground), minutesOf(stats, foreground), totalUsed);

        String locked = lockedReason();
        if (locked != null) {
            showBlockOverlay(group, used, allowed, foreground, locked);
            dbgOverlay = overlayKind;
            return;
        }

        if (used >= allowed || left <= 0) {
            showBlockOverlay(group, used, allowed, foreground, null);
            dbgOverlay = overlayKind;
            return;
        }
        if ("block".equals(overlayKind)) removeOverlay();

        // The intent's own little limit ends the visit even while the day
        // still has time left.
        long visitUntil = prefs.getLong("visitLimitUntil", 0);
        if (visitUntil > 0 && group.id.equals(prefs.getString("visitGroup", "")) && now >= visitUntil) {
            showBlockOverlay(group, used, allowed, foreground, "intent");
            dbgOverlay = overlayKind;
            return;
        }

        if (entered) {
            boolean pauseEnabled = !"off".equals(prefs.getString("openPause", "breath"));
            int skip = Math.max(0, prefs.getInt("pauseSkipMinutes", 1));
            boolean cooling = now < cooldownUntil;
            if (cooling || (pauseEnabled && now - lastPauseAt >= skip * 60000L)) {
                showOpenPause(group, left, foreground);
                dbgOverlay = overlayKind;
                return;
            }
            // The intent question is its own step and comes at every fresh
            // opening, whatever pause the settings picked.
            if (prefs.getBoolean("intentLimit", true)) {
                showIntentPause(group, left, foreground);
                dbgOverlay = overlayKind;
                return;
            }
            pauseShownForEntry = true;
        }

        if (overlay == null) {
            int every = prefs.getInt("breakEvery", 0);
            long continuous = now - entryAt;
            if (continuous >= SCROLL_BREATH_MS && !brakeTwentyShown) {
                // Twenty minutes without a real break: fifteen seconds that
                // cannot be clicked away, then three minutes of cool-down.
                brakeTwentyShown = true;
                lastBreakAt = now;
                entryAt = now;
                cooldownUntil = now + SCROLL_COOLDOWN_MS;
                showBreathOverlay(SCROLL_BREATH_SECONDS, true);
            } else if (continuous >= SCROLL_HINT_MS && !brakeTenShown) {
                brakeTenShown = true;
                showHint("10 Minuten am Stück – kurz durchatmen?");
            } else if (every > 0 && now - lastBreakAt >= every * 60000L) {
                lastBreakAt = now;
                showBreathOverlay(3, false);
            } else if (left <= 1 && !hintOneShown) {
                hintOneShown = true;
                showHint("Noch 1 Minute");
            } else if (left <= 5 && !hintFiveShown) {
                hintFiveShown = true;
                showHint("Noch 5 Minuten");
            }
        }
        dbgOverlay = overlayKind;
    }

    /** The locked windows, as a reason for the lock screen, or null. */
    private String lockedReason() {
        Calendar now = Calendar.getInstance();
        int hour = now.get(Calendar.HOUR_OF_DAY);
        if (prefs.getBoolean("quietEnabled", false)
                && inWindow(hour, prefs.getInt("quietStart", 23), prefs.getInt("quietEnd", 7))) {
            return "quiet";
        }
        if (prefs.getBoolean("schoolEnabled", false)
                && inWindow(hour, prefs.getInt("schoolStart", 8), prefs.getInt("schoolEnd", 14))) {
            return "school";
        }
        return null;
    }

    private static boolean inWindow(int hour, int start, int end) {
        if (start == end) return false;
        if (start < end) return hour >= start && hour < end;
        return hour >= start || hour < end;
    }

    /** Foreground minutes of one package today. */
    private static int minutesOf(Map<String, UsageStats> stats, String packageName) {
        if (stats == null || packageName == null) return 0;
        UsageStats entry = stats.get(packageName);
        return entry == null ? 0 : (int) (entry.getTotalTimeInForeground() / 60000L);
    }

    /**
     * Yesterday's debt that today's earned minutes, the carry and today's
     * borrows have not paid yet. Mirrors `remainingDebt` in accountView.ts.
     */
    private int debtLeft() {
        return debtLeft(prefs);
    }

    private static int debtLeft(SharedPreferences store) {
        int pool = store.getInt("bonus", 0) + store.getInt("carry", 0)
                + store.getInt("borrowTotal", 0) - Math.max(0, store.getInt("debtCarry", 0));
        return Math.max(0, -pool);
    }

    /** Repetitions needed for a number of minutes, never below zero. */
    private static int repsFor(int minutes, int rate) {
        return (int) Math.ceil(Math.max(0, minutes) / (double) Math.max(1, rate));
    }

    private static String repsLabel(int reps) {
        return reps == 1 ? "1 Liegestütz" : reps + " Liegestütze";
    }

    /* ------------------------------------------------------------- overlays */

    private int dp(int value) {
        return Math.round(value * getResources().getDisplayMetrics().density);
    }

    private TextView text(String message, int size, int color, boolean bold) {
        TextView view = new TextView(this);
        view.setText(message);
        view.setTextSize(size);
        view.setTextColor(color);
        view.setGravity(Gravity.CENTER);
        if (bold) view.setTypeface(Typeface.DEFAULT_BOLD);
        return view;
    }

    private Button button(String label, int background, int textColor) {
        Button view = new Button(this);
        view.setText(label);
        view.setTextColor(textColor);
        view.setAllCaps(false);
        view.setTextSize(16);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(background);
        shape.setCornerRadius(dp(14));
        view.setBackground(shape);
        return view;
    }

    private LinearLayout.LayoutParams buttonParams() {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(52));
        params.topMargin = dp(10);
        return params;
    }

    /** Pauses whatever player is running. Android does it on the media key. */
    private void pauseVideoOnce() {
        try {
            AudioManager audio = (AudioManager) getSystemService(AUDIO_SERVICE);
            if (audio == null) return;
            long now = System.currentTimeMillis();
            audio.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_DOWN, KeyEvent.KEYCODE_MEDIA_PAUSE, 0));
            audio.dispatchMediaKeyEvent(new KeyEvent(now, now, KeyEvent.ACTION_UP, KeyEvent.KEYCODE_MEDIA_PAUSE, 0));
        } catch (Exception ignored) {
            // not every player listens to media keys; the lock still shows
        }
    }

    /** Leaves the blocked app and puts the phone on its home screen. */
    private void exitToHome(Group group) {
        try {
            Intent home = new Intent(Intent.ACTION_MAIN);
            home.addCategory(Intent.CATEGORY_HOME);
            home.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(home);
            String message = group == null
                    ? "Du bist auf dem Startbildschirm. Die Apps bleiben gesperrt, bis du trainierst."
                    : "Du bist auf dem Startbildschirm. " + group.name + " bleibt gesperrt, bis du trainierst.";
            Toast.makeText(this, message, Toast.LENGTH_LONG).show();
        } catch (Exception error) {
            Toast.makeText(this, "Startbildschirm ließ sich nicht öffnen", Toast.LENGTH_SHORT).show();
        }
    }

    /** A secondary button: dark fill, thin outline, a little smaller than the main one. */
    private Button outlineButton(String label, int textColor) {
        Button view = new Button(this);
        view.setText(label);
        view.setTextColor(textColor);
        view.setAllCaps(false);
        view.setTextSize(15);
        GradientDrawable shape = new GradientDrawable();
        shape.setColor(Color.parseColor("#33111115"));
        shape.setCornerRadius(dp(16));
        shape.setStroke(dp(1), Color.parseColor("#3A3A44"));
        view.setBackground(shape);
        return view;
    }

    private Drawable lockWallpaper() {
        try {
            // The why picture wins over the plain wallpaper: it is the one
            // the person picked for exactly this moment.
            File reason = new File(getFilesDir(), "reason.jpg");
            File file = reason.exists() && reason.length() > 0
                    ? reason
                    : new File(getFilesDir(), "lock.jpg");
            if (!file.exists() || file.length() == 0) return null;
            Bitmap bitmap = BitmapFactory.decodeFile(file.getAbsolutePath());
            if (bitmap == null) return null;
            return new BitmapDrawable(getResources(), bitmap);
        } catch (Exception error) {
            return null;
        }
    }

    private String labelOf(String packageName) {
        if (packageName == null || packageName.isEmpty()) return "";
        try {
            PackageManager manager = getPackageManager();
            return manager.getApplicationLabel(manager.getApplicationInfo(packageName, 0)).toString();
        } catch (Exception error) {
            return "";
        }
    }

    /**
     * The lock screen: picture behind, dark gradient at the bottom, one large
     * way out (training) and one small one (borrowing). Training opens the
     * camera directly, so the way back to scrolling is a few seconds of work.
     */
    private void showBlockOverlay(Group group, int used, int allowed, String foreground, String reason) {
        boolean sameReason = reason == null ? overlayReason == null : reason.equals(overlayReason);
        if ("block".equals(overlayKind) && group.id.equals(overlayGroupId) && sameReason && !overlayDirty) return;
        overlayDirty = false;
        removeOverlay();
        // The clip behind the lock would keep playing otherwise.
        pauseVideoOnce();

        String blockedPkg = foreground == null ? "" : foreground;
        String blockedLabel = labelOf(blockedPkg);
        prefs.edit()
                .putString("lastBlockedPkg", blockedPkg)
                .putString("lastBlockedLabel", blockedLabel.isEmpty() ? group.name : blockedLabel)
                .apply();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#07070A"));

        Drawable wallpaper = lockWallpaper();
        if (wallpaper != null) {
            ImageView image = new ImageView(this);
            image.setScaleType(ImageView.ScaleType.CENTER_CROP);
            image.setImageDrawable(wallpaper);
            root.addView(image, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT));
        }

        View scrim = new View(this);
        GradientDrawable shade = new GradientDrawable(
                GradientDrawable.Orientation.BOTTOM_TOP,
                new int[]{0xFF07070A, 0xE607070A, 0x5507070A, 0x0007070A});
        scrim.setBackground(shade);
        root.addView(scrim, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.BOTTOM);
        content.setPadding(dp(24), dp(24), dp(24), dp(30));

        boolean intentLock = "intent".equals(reason);
        boolean windowLock = reason != null;
        int rate = Math.max(1, prefs.getInt("pushupRate", 5));
        int owed = debtLeft();
        String titleText;
        String ruleText;
        if (intentLock) {
            titleText = "Deine Zeit ist um";
            ruleText = "Du hast dir " + Math.max(1, prefs.getInt("visitMinutes", 5))
                    + " Minuten vorgenommen. Jetzt ist der Moment, aufzuhören.";
        } else if (windowLock) {
            titleText = "school".equals(reason) ? "Schulzeit" : "Ruhezeit";
            ruleText = "school".equals(reason)
                    ? "In der Schulzeit ist " + group.name + " komplett gesperrt."
                    : "Von " + prefs.getInt("quietStart", 23) + " bis "
                            + prefs.getInt("quietEnd", 7) + " Uhr ist Pause.";
        } else if (owed > 0) {
            // The test case: 90 owed and 50 earned still owes 40. Say it.
            titleText = "Du schuldest noch " + owed + " Min";
            ruleText = repsLabel(repsFor(owed, rate)) + " bis du wieder frei bist";
        } else {
            titleText = "Zeit ist um";
            int missing = Math.max(1, used - allowed + 1);
            int reps = repsFor(missing, rate);
            ruleText = repsLabel(reps) + " = " + (reps * rate) + " Min";
        }
        TextView title = text(titleText, titleText.length() > 18 ? 36 : 44, Color.WHITE, true);
        title.setGravity(Gravity.START);
        title.setLetterSpacing(-0.03f);
        content.addView(title);
        TextView rule = text(ruleText, 17,
                Color.parseColor("#DCDCE4"), false);
        rule.setGravity(Gravity.START);
        LinearLayout.LayoutParams ruleParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        ruleParams.topMargin = dp(8);
        content.addView(rule, ruleParams);

        String why = prefs.getString("reason", "");
        if (!why.isEmpty()) {
            TextView quote = text("„" + why + "“", 18, Color.parseColor("#C8FA4B"), false);
            quote.setGravity(Gravity.START);
            LinearLayout.LayoutParams quoteParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            quoteParams.topMargin = dp(16);
            content.addView(quote, quoteParams);
        }

        // A time window cannot be bought or trained away.
        if (!windowLock) {
        Button train = button("💪 Trainieren", Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        train.setTextSize(18);
        train.setOnClickListener(v -> {
            removeOverlay();
            // Opens the training tab, which starts the camera on the last exercise.
            requestTab(this, "train");
            openApp();
        });
        LinearLayout.LayoutParams trainParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(62));
        trainParams.topMargin = dp(26);
        content.addView(train, trainParams);

        int maxDebt = Math.max(0, prefs.getInt("maxDebt", 90));
        int borrowed = Math.max(0, prefs.getInt("borrowTotal", 0));
        boolean canBorrow = borrowed + BORROW_MINUTES <= maxDebt;
        Button borrowButton = outlineButton(
                canBorrow ? "⏳ " + BORROW_MINUTES + " Min borgen" : "Schuldenlimit erreicht",
                canBorrow ? Color.parseColor("#F2F2F5") : Color.parseColor("#6E6E78"));
        borrowButton.setEnabled(canBorrow);
        borrowButton.setAlpha(canBorrow ? 1f : 0.5f);
        borrowButton.setOnClickListener(v -> {
            if (!borrow(this, BORROW_MINUTES)) {
                Toast.makeText(this, "Schuldenlimit erreicht", Toast.LENGTH_SHORT).show();
                return;
            }
            removeOverlay();
            Toast.makeText(this, BORROW_MINUTES + " Min geliehen – fehlen morgen", Toast.LENGTH_SHORT).show();
        });
        LinearLayout.LayoutParams borrowParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(50));
        borrowParams.topMargin = dp(10);
        content.addView(borrowButton, borrowParams);
        }

        addAlternatives(content, group);

        TextView exit = text("Zum Startbildschirm", 14, Color.parseColor("#9A9AA4"), false);
        exit.setPadding(0, dp(20), 0, dp(6));
        exit.setOnClickListener(v -> {
            removeOverlay();
            exitToHome(group);
        });
        content.addView(exit, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        overlayReason = reason;
        addOverlay(root, "block", group.id);
    }

    /* --------------------------------------------------------- alternatives */

    /** Three small cards under the lock screen's buttons. */
    private void addAlternatives(LinearLayout content, Group group) {
        TextView label = text("Statt scrollen", 12, Color.parseColor("#9A9AA4"), true);
        label.setGravity(Gravity.START);
        label.setPadding(0, dp(18), 0, dp(6));
        content.addView(label);

        LinearLayout row = new LinearLayout(this);
        row.setOrientation(LinearLayout.HORIZONTAL);
        addAltButton(row, "📚 Vokabeln", () -> showVocabOverlay(group));
        addAltButton(row, "✅ Notion", () -> openNotion());
        addAltButton(row, "💧 Atmen", () -> awardAlternative(0, "breath", group));
        content.addView(row, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
    }

    private void addAltButton(LinearLayout row, String label, Runnable run) {
        Button view = outlineButton(label, Color.parseColor("#F2F2F5"));
        view.setTextSize(12);
        view.setOnClickListener(v -> run.run());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(46), 1f);
        params.rightMargin = dp(6);
        row.addView(view, params);
    }

    private void addFullAltButton(LinearLayout content, String label, Runnable run) {
        Button view = outlineButton(label, Color.parseColor("#F2F2F5"));
        view.setTextSize(16);
        view.setOnClickListener(v -> run.run());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(54));
        params.topMargin = dp(10);
        content.addView(view, params);
    }

    /** The "bored" answer: things to do instead of scrolling. */
    private void showAlternativeOverlay(Group group) {
        removeOverlay();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FA0A0A0B"));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));

        content.addView(text("Statt scrollen", 28, Color.WHITE, true));
        TextView sub = text("Fünf kleine Dinge, die sich besser anfühlen als weiterzuscrollen.", 14,
                Color.parseColor("#9A9AA4"), false);
        sub.setPadding(0, dp(10), 0, dp(8));
        content.addView(sub);

        addFullAltButton(content, "📚 5 Vokabeln lernen", () -> showVocabOverlay(group));
        addFullAltButton(content, "✅ Notion-Aufgabe erledigen", () -> openNotion());
        addFullAltButton(content, "💧 Wasser trinken · 10 Atemzüge", () -> awardAlternative(0, "breath", group));
        addFullAltButton(content, "💪 Trainieren", () -> {
            requestTab(this, "train");
            openApp();
        });

        TextView back = text("Doch nicht", 14, Color.parseColor("#B9B9C2"), false);
        back.setPadding(0, dp(20), 0, dp(6));
        back.setOnClickListener(v -> {
            removeOverlay();
            exitToHome(group);
        });
        content.addView(back, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group.id);
    }

    /**
     * The vocabulary alternative. With the course on, three due Vietnamese
     * items are asked here (tone-tolerant German meanings, one tap each); the
     * credit stays exactly the existing altBonus. Otherwise the five free
     * words from the settings are shown as before.
     */
    private void showVocabOverlay(Group group) {
        if (prefs.getBoolean("learnVocabAlt", false) && !learnVocabItems().isEmpty()) {
            showLearnVocabStep(group, 0, 0);
            return;
        }
        removeOverlay();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FA0A0A0B"));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("5 Vokabeln", 28, Color.WHITE, true));

        for (String word : vocabWords()) {
            TextView line = text(word, 24, Color.parseColor("#F6F6F1"), true);
            line.setPadding(0, dp(6), 0, dp(6));
            content.addView(line);
        }

        TextView hint = text("Sag jedes Wort einmal laut. Dann bist du fertig.", 13,
                Color.parseColor("#9A9AA4"), false);
        hint.setPadding(0, dp(12), 0, dp(4));
        content.addView(hint);

        int bonus = Math.max(0, prefs.getInt("altBonus", 2));
        Button done = button(bonus > 0 ? "Gelernt · +" + bonus + " Min" : "Gelernt",
                Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        done.setTextSize(18);
        done.setOnClickListener(v -> awardAlternative(bonus, "vocab", group));
        LinearLayout.LayoutParams doneParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        doneParams.topMargin = dp(24);
        content.addView(done, doneParams);

        TextView back = text("Zurück", 14, Color.parseColor("#B9B9C2"), false);
        back.setPadding(0, dp(16), 0, dp(6));
        back.setOnClickListener(v -> showAlternativeOverlay(group));
        content.addView(back, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group.id);
    }

    /** Due Vietnamese items, handed over by the app: {vi, deutsch}. */
    private List<String[]> learnVocabItems() {
        List<String[]> items = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(prefs.getString("learnVocab", "[]"));
            for (int index = 0; index < array.length() && items.size() < 3; index++) {
                JSONObject row = array.optJSONObject(index);
                if (row == null) continue;
                String vi = row.optString("vi", "").trim();
                String deutsch = row.optString("deutsch", "").trim();
                if (!vi.isEmpty() && !deutsch.isEmpty()) items.add(new String[]{vi, deutsch});
            }
        } catch (Exception ignored) {
            // fall through to the free words
        }
        return items;
    }

    /** One due word at a time, three German options, then the usual credit. */
    private void showLearnVocabStep(Group group, int index, int correct) {
        removeOverlay();
        List<String[]> items = learnVocabItems();
        if (items.isEmpty()) {
            showVocabOverlay(group);
            return;
        }
        int spot = Math.max(0, Math.min(index, items.size() - 1));
        String[] item = items.get(spot);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FA0A0A0B"));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Vietnamesisch · " + (spot + 1) + "/" + items.size(), 13,
                Color.parseColor("#9A9AA4"), false));
        content.addView(text("Was heißt das?", 26, Color.WHITE, true));
        TextView word = text(item[0], 32, Color.parseColor("#C8FA4B"), true);
        word.setPadding(0, dp(14), 0, dp(18));
        content.addView(word);

        List<String> options = new ArrayList<>();
        options.add(item[1]);
        for (String[] other : items) {
            if (!other[0].equals(item[0]) && !other[1].equals(item[1])) options.add(other[1]);
        }
        Collections.shuffle(options);

        for (String option : options) {
            Button choice = outlineButton(option, Color.parseColor("#F2F2F5"));
            choice.setTextSize(16);
            final boolean right = option.equals(item[1]);
            final int nextCorrect = correct + (right ? 1 : 0);
            choice.setOnClickListener(v -> {
                if (!right) {
                    Toast.makeText(this, "Richtig wäre: " + item[1], Toast.LENGTH_SHORT).show();
                }
                if (spot + 1 < items.size()) {
                    showLearnVocabStep(group, spot + 1, nextCorrect);
                } else {
                    int bonus = Math.max(0, prefs.getInt("altBonus", 2));
                    boolean all = nextCorrect >= items.size();
                    if (all) {
                        awardAlternative(bonus, "vocab", group);
                    } else {
                        showLearnVocabDone(group, bonus);
                    }
                }
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(52));
            params.topMargin = dp(8);
            content.addView(choice, params);
        }

        TextView back = text("Zurück", 14, Color.parseColor("#B9B9C2"), false);
        back.setPadding(0, dp(16), 0, dp(6));
        back.setOnClickListener(v -> showAlternativeOverlay(group));
        content.addView(back, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group.id);
    }

    /** Not every word was right: no credit, but a calm way out. */
    private void showLearnVocabDone(Group group, int bonus) {
        removeOverlay();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FA0A0A0B"));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Fast", 28, Color.WHITE, true));
        content.addView(text("Die Wörter kommen morgen wieder. Gutschrift gibt es nur, wenn alle drei sitzen.",
                14, Color.parseColor("#9A9AA4"), false));

        Button done = button("Weiter ohne Gutschrift", Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        done.setTextSize(17);
        done.setOnClickListener(v -> awardAlternative(0, "vocab", group));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(56));
        params.topMargin = dp(22);
        content.addView(done, params);

        TextView retry = text("Noch einmal", 14, Color.parseColor("#B9B9C2"), false);
        retry.setPadding(0, dp(16), 0, dp(6));
        retry.setOnClickListener(v -> showLearnVocabStep(group, 0, 0));
        content.addView(retry);

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group.id);
    }

    private List<String> vocabWords() {
        List<String> words = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(prefs.getString("vocab", "[]"));
            for (int index = 0; index < array.length() && words.size() < 5; index++) {
                String word = array.optString(index, "").trim();
                if (!word.isEmpty()) words.add(word);
            }
        } catch (Exception ignored) {
            // fall through to the defaults
        }
        if (words.isEmpty()) {
            words.add("danke");
            words.add("bitte");
            words.add("heute");
            words.add("später");
            words.add("ruhig");
        }
        return words;
    }

    /** Opens Notion; the credit only exists after the app really opened. */
    private void openNotion() {
        int bonus = Math.max(0, prefs.getInt("altBonus", 2));
        try {
            Intent intent = getPackageManager().getLaunchIntentForPackage("notion.id");
            if (intent == null) {
                Toast.makeText(this, "Notion ist nicht installiert.", Toast.LENGTH_SHORT).show();
                return;
            }
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            startActivity(intent);
            if (bonus > 0) {
                prefs.edit().putInt("freeCredit", Math.max(0, prefs.getInt("freeCredit", 0)) + bonus).apply();
            }
            recordAlternative("notion", bonus);
            removeOverlay();
            Toast.makeText(this, bonus > 0 ? "Notion geöffnet · +" + bonus + " Min" : "Notion geöffnet",
                    Toast.LENGTH_SHORT).show();
            overlayDirty = true;
            refresh(this);
        } catch (Exception error) {
            Toast.makeText(this, "Notion ließ sich nicht öffnen.", Toast.LENGTH_SHORT).show();
        }
    }

    /** A finished alternative credits its minutes and sends you home. */
    private void awardAlternative(int minutes, String kind, Group group) {
        int bonus = Math.max(0, minutes);
        if (bonus > 0) {
            prefs.edit().putInt("freeCredit", Math.max(0, prefs.getInt("freeCredit", 0)) + bonus).apply();
        }
        recordAlternative(kind, bonus);
        removeOverlay();
        Toast.makeText(this, bonus > 0 ? "Gut. " + bonus + " Min gutgeschrieben." : "Gut gemacht.",
                Toast.LENGTH_SHORT).show();
        overlayDirty = true;
        if (group != null) exitToHome(group);
        refresh(this);
    }

    private void recordAlternative(String kind, int minutes) {
        try {
            JSONObject all = statsAll(prefs);
            JSONObject day = statsDay(all, dayKey());
            day.put("alt", Math.max(0, day.optInt("alt", 0)) + 1);
            if (minutes > 0) {
                day.put("altMinutes", Math.max(0, day.optInt("altMinutes", 0)) + minutes);
            }
            prefs.edit().putString("stats", all.toString()).apply();
        } catch (Exception ignored) {
            // an alternative without a statistic still helped
        }
    }

    /**
     * The breathing pause: a ring grows for three seconds with a countdown,
     * the player behind is paused, and only then do the two choices appear.
     * Fifteen seconds of doing nothing and the scroll continues by itself.
     */
    private void showBreathOverlay(int hold, boolean mandatory) {
        removeOverlay();
        pauseVideoOnce();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FA0A0A0B"));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));

        FrameLayout circleWrap = new FrameLayout(this);
        View circle = new View(this);
        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setColor(Color.parseColor("#14C8FA4B"));
        ring.setStroke(dp(2), Color.parseColor("#C8FA4B"));
        circle.setBackground(ring);
        circle.setScaleX(0.72f);
        circle.setScaleY(0.72f);
        FrameLayout.LayoutParams circleParams = new FrameLayout.LayoutParams(dp(150), dp(150), Gravity.CENTER);
        circleWrap.addView(circle, circleParams);

        TextView count = text(String.valueOf(hold), 40, Color.parseColor("#C8FA4B"), true);
        circleWrap.addView(count, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
                Gravity.CENTER));
        LinearLayout.LayoutParams wrapParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(200));
        content.addView(circleWrap, wrapParams);

        TextView title = text("Atme ein", 30, Color.WHITE, true);
        title.setPadding(0, dp(8), 0, dp(8));
        content.addView(title);

        TextView sub = text(mandatory
                        ? hold + " Sekunden. Danach geht es von selbst weiter."
                        : "Drei Sekunden. Dann entscheidest du.",
                15, Color.parseColor("#9A9AA4"), false);
        content.addView(sub);

        LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.VERTICAL);
        actions.setVisibility(View.INVISIBLE);

        Button stop = button("Ich hör auf", Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        stop.setTextSize(18);
        stop.setOnClickListener(v -> {
            removeOverlay();
            exitToHome(null);
        });
        LinearLayout.LayoutParams stopParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        stopParams.topMargin = dp(30);
        actions.addView(stop, stopParams);

        TextView keep = text("Weiterschauen", 14, Color.parseColor("#B9B9C2"), false);
        keep.setPadding(0, dp(20), 0, dp(6));
        keep.setOnClickListener(v -> {
            removeOverlay();
            lastBreakAt = System.currentTimeMillis();
        });
        actions.addView(keep, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        content.addView(actions, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        addOverlay(root, "breath", null);

        circle.animate()
                .scaleX(1.55f)
                .scaleY(1.55f)
                .setDuration(hold * 1000L)
                .setInterpolator(new DecelerateInterpolator())
                .start();

        for (int step = 1; step < hold; step++) {
            final int remaining = hold - step;
            overlayHandler.postDelayed(() -> {
                if ("breath".equals(overlayKind)) count.setText(String.valueOf(remaining));
            }, step * 1000L);
        }
        overlayHandler.postDelayed(() -> {
            if (!"breath".equals(overlayKind)) return;
            if (mandatory) {
                // Not clickable away: after the full hold the scroll continues.
                removeOverlay();
                lastBreakAt = System.currentTimeMillis();
                return;
            }
            count.setVisibility(View.GONE);
            title.setText("Und?");
            sub.setText("Willst du wirklich weiterschauen?");
            actions.setVisibility(View.VISIBLE);
        }, hold * 1000L);
        if (!mandatory) {
            // Doing nothing for a while: carry on.
            overlayHandler.postDelayed(() -> {
                if ("breath".equals(overlayKind)) removeOverlay();
            }, (hold + 15) * 1000L);
        }
    }

    private void addOverlay(View view, String kind, String groupId) {
        addOverlay(view, kind, groupId, false);
    }

    /**
     * A focusable overlay takes the keyboard (the intent question), a hint must
     * not swallow a single tap, everything else stays pass-through.
     */
    private void addOverlay(View view, String kind, String groupId, boolean focusable) {
        if (!Settings.canDrawOverlays(this)) return;
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        int flags = WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                | WindowManager.LayoutParams.FLAG_HARDWARE_ACCELERATED;
        if (!focusable) flags |= WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        if ("hint".equals(kind)) flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                type,
                flags,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.CENTER;
        if (focusable) params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE;
        try {
            windowManager.addView(view, params);
            overlay = view;
            overlayKind = kind;
            overlayGroupId = groupId;
        } catch (Exception ignored) {
            overlay = null;
            overlayKind = null;
            overlayGroupId = null;
            overlayReason = null;
        }
    }

    private void removeOverlay() {
        overlayHandler.removeCallbacksAndMessages(null);
        stopMirror();
        if (overlay == null) {
            overlayKind = null;
            overlayGroupId = null;
            overlayReason = null;
            return;
        }
        try {
            windowManager.removeView(overlay);
        } catch (Exception ignored) {
            // already detached
        }
        overlay = null;
        overlayKind = null;
        overlayGroupId = null;
        overlayReason = null;
    }

    /* ------------------------------------------------------- opening pause */

    /**
     * The pause between opening a watched app and scrolling in it: breath,
     * mirror, intent or a small task, always with the minutes left, one large
     * way out ("Doch nicht") and one small way on ("Weiter zu …").
     */
    private void showOpenPause(Group group, int left, String foreground) {
        removeOverlay();
        pauseVideoOnce();

        final String type = prefs.getString("openPause", "breath");
        if ("intent".equals(type)) {
            // Older settings used "intent" as a pause type. The question is
            // now always asked separately, so it is just "no extra pause".
            if (prefs.getBoolean("intentLimit", true)) {
                showIntentPause(group, left, foreground);
            } else {
                lastPauseAt = System.currentTimeMillis();
                pauseShownForEntry = true;
            }
            return;
        }
        // The pause grows with every opening of the day; from the fifth
        // opening on, another full minute is added before "Weiter" works.
        final int growMax = Math.max(0, prefs.getInt("pauseGrowMax", 0));
        final int openCount = Math.max(1, prefs.getInt("openCount", 1));
        final int hold = growMax > 0
                ? Math.max(3, Math.min(growMax, openCount * 5))
                : Math.min(15, Math.max(3, prefs.getInt("pauseSeconds", 5)));
        final int wait = openCount >= 5 ? 60 : 0;

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FA0A0A0B"));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));

        LinearLayout footer = new LinearLayout(this);
        footer.setOrientation(LinearLayout.VERTICAL);
        footer.setGravity(Gravity.BOTTOM);
        footer.setPadding(dp(24), 0, dp(24), dp(30));

        int opens = foreground == null ? 0 : opensToday(prefs, foreground);
        int rate = Math.max(1, prefs.getInt("pushupRate", 5));
        int owed = debtLeft();
        String accountLine = owed > 0
                ? "Schulden: " + owed + " Min · " + repsLabel(repsFor(owed, rate))
                : "Noch " + left + " Min übrig";
        TextView meta = text(accountLine + " · heute " + opens + "x geöffnet", 13,
                Color.parseColor("#9A9AA4"), false);
        footer.addView(meta, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        Button stop = button("Doch nicht", Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        stop.setTextSize(18);
        LinearLayout.LayoutParams stopParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        stopParams.topMargin = dp(16);
        footer.addView(stop, stopParams);

        TextView keep = text("Weiter zu " + group.name, 14, Color.parseColor("#B9B9C2"), false);
        keep.setPadding(0, dp(18), 0, dp(6));
        keep.setEnabled(false);
        keep.setAlpha(0.35f);
        footer.addView(keep, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        final Runnable dismiss = () -> {
            removeOverlay();
            lastPauseAt = System.currentTimeMillis();
            pauseShownForEntry = true;
        };
        final Runnable unlock = () -> {
            keep.setEnabled(true);
            keep.setAlpha(1f);
        };
        final boolean askIntent = prefs.getBoolean("intentLimit", true);
        final Runnable afterPause = () -> {
            dismiss.run();
            if (askIntent) showIntentPause(group, left, foreground);
        };
        keep.setOnClickListener(v -> afterPause.run());
        stop.setOnClickListener(v -> {
            dismiss.run();
            if (foreground != null) recordStat(foreground, labelOf(foreground), "resisted");
            exitToHome(group);
        });

        TextView countLabel = text("", 40, Color.parseColor("#C8FA4B"), true);

        if ("mirror".equals(type)) {
            TextureView preview = new TextureView(this);
            preview.setAlpha(0.9f);
            content.addView(preview, new LinearLayout.LayoutParams(dp(220), dp(293)));
            preview.setSurfaceTextureListener(new TextureView.SurfaceTextureListener() {
                @Override
                public void onSurfaceTextureAvailable(SurfaceTexture surface, int width, int height) {
                    startMirror(preview);
                }

                @Override
                public void onSurfaceTextureSizeChanged(SurfaceTexture surface, int width, int height) {
                }

                @Override
                public boolean onSurfaceTextureDestroyed(SurfaceTexture surface) {
                    stopMirror();
                    return true;
                }

                @Override
                public void onSurfaceTextureUpdated(SurfaceTexture surface) {
                }
            });
            TextView title = text("Schau dich an", 30, Color.WHITE, true);
            title.setPadding(0, dp(18), 0, dp(6));
            content.addView(title);
        } else if ("intent".equals(type)) {
            content.addView(text("Warum öffnest du " + group.name + "?", 26, Color.WHITE, true));
            String[][] chips = new String[][]{
                    {"5 Min Pause", "5"},
                    {"Nachricht von Freund", "10"},
                    {"Etwas Bestimmtes", "15"},
                    {"Langeweile", "0"}};
            final boolean withLimit = prefs.getBoolean("intentLimit", true);
            LinearLayout chipRow = new LinearLayout(this);
            chipRow.setOrientation(LinearLayout.HORIZONTAL);
            chipRow.setGravity(Gravity.CENTER);
            for (String[] chip : chips) {
                TextView item = text(chip[0], 10, Color.parseColor("#0A0A0B"), true);
                GradientDrawable pill = new GradientDrawable();
                pill.setCornerRadius(dp(20));
                pill.setColor(Color.parseColor("#EDEDF2"));
                item.setBackground(pill);
                item.setPadding(dp(10), dp(10), dp(10), dp(10));
                LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(0,
                        LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
                chipParams.rightMargin = dp(6);
                item.setOnClickListener(v -> {
                    int minutes = Integer.parseInt(chip[1]);
                    if (minutes <= 0) {
                        showAlternativeOverlay(group);
                        return;
                    }
                    if (withLimit) {
                        long chosenAt = System.currentTimeMillis();
                        prefs.edit()
                                .putLong("visitLimitUntil", chosenAt + minutes * 60_000L)
                                .putString("visitGroup", group.id)
                                .putInt("visitMinutes", minutes)
                                .apply();
                    }
                    unlock.run();
                });
                chipRow.addView(item, chipParams);
            }
            LinearLayout.LayoutParams chipRowParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            chipRowParams.topMargin = dp(18);
            content.addView(chipRow, chipRowParams);

            EditText own = new EditText(this);
            own.setHint("Eigener Grund");
            own.setHintTextColor(Color.parseColor("#6E6E78"));
            own.setTextColor(Color.WHITE);
            own.setTextSize(16);
            own.setSingleLine(true);
            own.addTextChangedListener(new android.text.TextWatcher() {
                @Override
                public void beforeTextChanged(CharSequence s, int start, int count, int after) {
                }

                @Override
                public void onTextChanged(CharSequence s, int start, int before, int count) {
                    if (s != null && s.toString().trim().length() > 2) unlock.run();
                }

                @Override
                public void afterTextChanged(android.text.Editable s) {
                }
            });
            LinearLayout.LayoutParams ownParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            ownParams.topMargin = dp(14);
            content.addView(own, ownParams);
        } else if ("task".equals(type)) {
            final int a = 3 + (int) (Math.random() * 8);
            final int b = 3 + (int) (Math.random() * 8);
            content.addView(text("Kleine Aufgabe", 26, Color.WHITE, true));
            TextView problem = text(a + " + " + b + " = ?", 40, Color.parseColor("#C8FA4B"), true);
            problem.setPadding(0, dp(16), 0, dp(16));
            content.addView(problem);

            EditText answer = new EditText(this);
            answer.setInputType(android.text.InputType.TYPE_CLASS_NUMBER);
            answer.setTextColor(Color.WHITE);
            answer.setTextSize(24);
            answer.setGravity(Gravity.CENTER);
            answer.setSingleLine(true);
            answer.addTextChangedListener(new android.text.TextWatcher() {
                @Override
                public void beforeTextChanged(CharSequence s, int start, int count, int after) {
                }

                @Override
                public void onTextChanged(CharSequence s, int start, int before, int count) {
                    try {
                        if (s != null && Integer.parseInt(s.toString().trim()) == a + b) unlock.run();
                    } catch (Exception ignored) {
                        // still typing
                    }
                }

                @Override
                public void afterTextChanged(android.text.Editable s) {
                }
            });
            content.addView(answer, new LinearLayout.LayoutParams(dp(120), dp(56)));
        } else {
            // Breathing: the ring does the counting.
            FrameLayout circleWrap = new FrameLayout(this);
            View circle = new View(this);
            GradientDrawable ring = new GradientDrawable();
            ring.setShape(GradientDrawable.OVAL);
            ring.setColor(Color.parseColor("#14C8FA4B"));
            ring.setStroke(dp(2), Color.parseColor("#C8FA4B"));
            circle.setBackground(ring);
            circle.setScaleX(0.72f);
            circle.setScaleY(0.72f);
            circleWrap.addView(circle, new FrameLayout.LayoutParams(dp(150), dp(150), Gravity.CENTER));
            countLabel.setText(String.valueOf(hold));
            circleWrap.addView(countLabel, new FrameLayout.LayoutParams(
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    FrameLayout.LayoutParams.MATCH_PARENT,
                    Gravity.CENTER));
            content.addView(circleWrap, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(200)));

            TextView title = text("Atme ein", 30, Color.WHITE, true);
            title.setPadding(0, dp(8), 0, dp(8));
            content.addView(title);
            content.addView(text(hold + " Sekunden. Dann entscheidest du.", 15,
                    Color.parseColor("#9A9AA4"), false));

            circle.animate()
                    .scaleX(1.55f)
                    .scaleY(1.55f)
                    .setDuration(hold * 1000L)
                    .setInterpolator(new DecelerateInterpolator())
                    .start();
            for (int step = 1; step < hold; step++) {
                final int remaining = hold - step;
                overlayHandler.postDelayed(() -> {
                    if ("pause".equals(overlayKind)) countLabel.setText(String.valueOf(remaining));
                }, step * 1000L);
            }
        }

        String why = prefs.getString("reason", "");
        if (!why.isEmpty()) {
            TextView quote = text("„" + why + "“", 15, Color.parseColor("#C8FA4B"), false);
            quote.setPadding(0, dp(16), 0, 0);
            content.addView(quote);
        }

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER));
        root.addView(footer, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        boolean needsKeyboard = "intent".equals(type) || "task".equals(type);
        addOverlay(root, "pause", group.id, needsKeyboard);
        if (needsKeyboard) {
            root.postDelayed(() -> {
                InputMethodManager keyboard =
                        (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (keyboard != null) keyboard.showSoftInput(root, InputMethodManager.SHOW_IMPLICIT);
            }, 250L);
        }

        // "Weiter zu …" only works once the hold is over (chips and answers
        // unlock it themselves). From the fifth opening on, a full minute of
        // waiting follows the hold, counted down in the same place.
        if (!needsKeyboard) {
            final String keepLabel = "Weiter zu " + group.name;
            overlayHandler.postDelayed(() -> {
                if (!"pause".equals(overlayKind)) return;
                if (wait <= 0) {
                    countLabel.setVisibility(View.GONE);
                    unlock.run();
                    return;
                }
                keep.setText("Warte " + wait + " s …");
                keep.setAlpha(0.6f);
                for (int step = 0; step <= wait; step++) {
                    final int remaining = wait - step;
                    overlayHandler.postDelayed(() -> {
                        if (!"pause".equals(overlayKind)) return;
                        if (remaining <= 0) {
                            countLabel.setVisibility(View.GONE);
                            keep.setText(keepLabel);
                            unlock.run();
                        } else {
                            countLabel.setVisibility(View.VISIBLE);
                            countLabel.setText(String.valueOf(remaining));
                            keep.setText("Warte " + remaining + " s …");
                        }
                    }, step * 1000L);
                }
            }, hold * 1000L);
        }
        // Twenty seconds without a tap: carry on to the intent question, or
        // straight back to the app when the question is switched off.
        overlayHandler.postDelayed(() -> {
            if (!"pause".equals(overlayKind)) return;
            if (askIntent) {
                dismiss.run();
                showIntentPause(group, left, foreground);
            } else {
                removeOverlay();
            }
        }, (hold + wait + 20) * 1000L);
    }

    /**
     * The intent question on its own. It is shown at every fresh opening when
     * the mini limit is on, independent of the chosen opening pause; a chip
     * sets the visit's own limit, "Langeweile" opens the alternatives.
     */
    private void showIntentPause(Group group, int left, String foreground) {
        removeOverlay();
        pauseVideoOnce();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(Color.parseColor("#FA0A0A0B"));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Warum öffnest du " + group.name + "?", 26, Color.WHITE, true));

        final boolean withLimit = prefs.getBoolean("intentLimit", true);
        final TextView keep = text("Weiter zu " + group.name, 14, Color.parseColor("#B9B9C2"), false);
        final Runnable unlock = () -> {
            keep.setEnabled(true);
            keep.setAlpha(1f);
        };
        final Runnable dismiss = () -> {
            removeOverlay();
            lastPauseAt = System.currentTimeMillis();
            pauseShownForEntry = true;
        };
        keep.setOnClickListener(v -> dismiss.run());

        String[][] chips = new String[][]{
                {"5 Min Pause", "5"},
                {"Nachricht von Freund", "10"},
                {"Etwas Bestimmtes", "15"},
                {"Langeweile", "0"}};
        LinearLayout chipRow = new LinearLayout(this);
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setGravity(Gravity.CENTER);
        for (String[] chip : chips) {
            TextView item = text(chip[0], 10, Color.parseColor("#0A0A0B"), true);
            GradientDrawable pill = new GradientDrawable();
            pill.setCornerRadius(dp(20));
            pill.setColor(Color.parseColor("#EDEDF2"));
            item.setBackground(pill);
            item.setPadding(dp(10), dp(10), dp(10), dp(10));
            LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(0,
                    LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            chipParams.rightMargin = dp(6);
            item.setOnClickListener(v -> {
                int minutes = Integer.parseInt(chip[1]);
                if (minutes <= 0) {
                    showAlternativeOverlay(group);
                    return;
                }
                if (withLimit) {
                    long chosenAt = System.currentTimeMillis();
                    prefs.edit()
                            .putLong("visitLimitUntil", chosenAt + minutes * 60_000L)
                            .putString("visitGroup", group.id)
                            .putInt("visitMinutes", minutes)
                            .apply();
                }
                unlock.run();
            });
            chipRow.addView(item, chipParams);
        }
        LinearLayout.LayoutParams chipRowParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        chipRowParams.topMargin = dp(18);
        content.addView(chipRow, chipRowParams);

        EditText own = new EditText(this);
        own.setHint("Eigener Grund");
        own.setHintTextColor(Color.parseColor("#6E6E78"));
        own.setTextColor(Color.WHITE);
        own.setTextSize(16);
        own.setSingleLine(true);
        own.addTextChangedListener(new android.text.TextWatcher() {
            @Override
            public void beforeTextChanged(CharSequence s, int start, int count, int after) {
            }

            @Override
            public void onTextChanged(CharSequence s, int start, int before, int count) {
                if (s != null && s.toString().trim().length() > 2) unlock.run();
            }

            @Override
            public void afterTextChanged(android.text.Editable s) {
            }
        });
        LinearLayout.LayoutParams ownParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        ownParams.topMargin = dp(14);
        content.addView(own, ownParams);

        String why = prefs.getString("reason", "");
        if (!why.isEmpty()) {
            TextView quote = text("„" + why + "“", 15, Color.parseColor("#C8FA4B"), false);
            quote.setPadding(0, dp(16), 0, 0);
            content.addView(quote);
        }

        LinearLayout footer = new LinearLayout(this);
        footer.setOrientation(LinearLayout.VERTICAL);
        footer.setGravity(Gravity.BOTTOM);
        footer.setPadding(dp(24), 0, dp(24), dp(30));

        int opens = foreground == null ? 0 : opensToday(prefs, foreground);
        int rate = Math.max(1, prefs.getInt("pushupRate", 5));
        int owed = debtLeft();
        String accountLine = owed > 0
                ? "Schulden: " + owed + " Min · " + repsLabel(repsFor(owed, rate))
                : "Noch " + left + " Min übrig";
        TextView meta = text(accountLine + " · heute " + opens + "x geöffnet", 13,
                Color.parseColor("#9A9AA4"), false);
        footer.addView(meta, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        Button stop = button("Doch nicht", Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        stop.setTextSize(18);
        LinearLayout.LayoutParams stopParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        stopParams.topMargin = dp(16);
        footer.addView(stop, stopParams);

        keep.setEnabled(false);
        keep.setAlpha(0.35f);
        keep.setPadding(0, dp(18), 0, dp(6));
        footer.addView(keep, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        stop.setOnClickListener(v -> {
            dismiss.run();
            if (foreground != null) recordStat(foreground, labelOf(foreground), "resisted");
            exitToHome(group);
        });

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER));
        root.addView(footer, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));

        addOverlay(root, "pause", group.id, true);
        // Waiting it out carries on without a limit, as before.
        overlayHandler.postDelayed(() -> {
            if ("pause".equals(overlayKind)) removeOverlay();
        }, 20_000L);
    }

    /** The small lime pill near the bottom: five and one minute left. */
    private void showHint(String message) {
        if (overlay != null) return;
        FrameLayout root = new FrameLayout(this);
        TextView pill = text(message, 14, Color.parseColor("#0A0A0B"), true);
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(18));
        shape.setColor(Color.parseColor("#C8FA4B"));
        pill.setBackground(shape);
        pill.setPadding(dp(16), dp(8), dp(16), dp(8));
        FrameLayout.LayoutParams pillParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.BOTTOM | Gravity.CENTER_HORIZONTAL);
        pillParams.bottomMargin = dp(120);
        root.addView(pill, pillParams);
        addOverlay(root, "hint", null);
        overlayHandler.postDelayed(() -> {
            if ("hint".equals(overlayKind)) removeOverlay();
        }, 4000L);
    }

    /* ------------------------------------------------------ mirror camera */

    private void startMirror(TextureView view) {
        try {
            Camera.CameraInfo info = new Camera.CameraInfo();
            int index = -1;
            for (int i = 0; i < Camera.getNumberOfCameras(); i++) {
                Camera.getCameraInfo(i, info);
                if (info.facing == Camera.CameraInfo.CAMERA_FACING_FRONT) {
                    index = i;
                    break;
                }
            }
            if (index < 0) index = 0;
            stopMirror();
            mirrorCamera = Camera.open(index);
            if (mirrorCamera == null) return;
            mirrorCamera.setDisplayOrientation(90);
            mirrorCamera.setPreviewTexture(view.getSurfaceTexture());
            mirrorCamera.startPreview();
        } catch (Exception error) {
            stopMirror();
        }
    }

    private void stopMirror() {
        Camera camera = mirrorCamera;
        mirrorCamera = null;
        if (camera == null) return;
        try {
            camera.stopPreview();
        } catch (Exception ignored) {
            // already stopped
        }
        try {
            camera.release();
        } catch (Exception ignored) {
            // already released
        }
    }

    private void openApp() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(intent);
    }
}
