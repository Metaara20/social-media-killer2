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
import android.graphics.Typeface;
import android.graphics.drawable.BitmapDrawable;
import android.graphics.drawable.Drawable;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioManager;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.view.KeyEvent;
import android.view.View;
import android.view.WindowManager;
import android.view.animation.DecelerateInterpolator;
import android.widget.Button;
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

    private static boolean running = false;
    /** Set when the wallpaper changed, so an open lock screen is rebuilt. */
    private static volatile boolean overlayDirty = false;

    /* Snapshot of the last tick, so the app can show what the guard sees. */
    private static volatile String dbgForeground = null;
    private static volatile String dbgGroupId = null;
    private static volatile String dbgGroupName = null;
    private static volatile int dbgUsed = 0;
    private static volatile int dbgAllowed = 0;
    private static volatile String dbgOverlay = null;
    private static volatile String dbgGroups = "[]";
    private static volatile long dbgAt = 0;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Handler overlayHandler = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private WindowManager windowManager;
    private View overlay;
    private String overlayKind;
    private String overlayGroupId;
    private long lastBreakAt = 0;
    private String lastGroupId = null;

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
     * The ledger's view: the watched groups, today's earned minutes and the
     * carry from yesterday (negative = debt). The borrows the app hands over
     * are already booked by the time this arrives, so its carry is the better
     * book and the guard's own debtCarry is dropped.
     */
    public static void saveConfig(Context context, String groupsJson, int bonus, int carry,
                                  int breakEvery, int maxDebt, int pushupRate) {
        SharedPreferences store = prefs(context);
        // Also rolling over here: a config that arrives after midnight must
        // still remember yesterday's borrows before it replaces the numbers.
        rollover(store);
        store.edit()
                .putString("groups", groupsJson == null ? "[]" : groupsJson)
                .putInt("bonus", Math.max(0, bonus))
                .putInt("carry", carry)
                .putInt("debtCarry", 0)
                .putInt("breakEvery", Math.max(0, breakEvery))
                .putInt("maxDebt", Math.max(0, maxDebt))
                .putInt("pushupRate", Math.max(1, pushupRate))
                .apply();
    }

    /** Called when the custom lock wallpaper is picked or removed. */
    public static void markDirty() {
        overlayDirty = true;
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

        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pending = PendingIntent.getActivity(
                this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification notification = new NotificationCompat.Builder(this, CHANNEL)
                .setContentTitle("Wächter ist an")
                .setContentText("Deine Scroll-Zeit läuft")
                .setSmallIcon(android.R.drawable.ic_lock_idle_alarm)
                .setOngoing(true)
                .setContentIntent(pending)
                .build();

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.UPSIDE_DOWN_CAKE) {
            startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
        } else {
            startForeground(NOTIFICATION_ID, notification);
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
        store.edit()
                .putString("day", today)
                .putInt("debtCarry", Math.max(0, store.getInt("debtCarry", 0)) + borrowed)
                .putInt("borrowTotal", 0)
                .putInt("bonus", 0)
                .putInt("carry", 0)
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

    /* ------------------------------------------------------------ decide */

    private void evaluate() {
        long now = System.currentTimeMillis();
        dbgAt = now;

        // Midnight can pass with the guard running and the app closed.
        rollover(prefs);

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
        dbgGroupId = null;
        dbgGroupName = null;
        dbgUsed = 0;
        dbgAllowed = 0;

        if (group == null) {
            // Not one of the watched apps: never cover anything here.
            removeOverlay();
            dbgOverlay = null;
            lastGroupId = null;
            return;
        }

        if (!group.id.equals(lastGroupId)) {
            // Fresh entry into a watched app: the pause clock starts here.
            lastGroupId = group.id;
            lastBreakAt = now;
            if ("block".equals(overlayKind) && !group.id.equals(overlayGroupId)) removeOverlay();
        }

        BudgetRow row = rows.get(groups.indexOf(group));
        int allowed = row.allowed;
        int used = row.used;
        dbgGroupId = group.id;
        dbgGroupName = group.name;
        dbgUsed = used;
        dbgAllowed = allowed;

        if (used >= allowed) {
            showBlockOverlay(group, used, allowed, foreground);
            dbgOverlay = overlayKind;
            return;
        }
        if ("block".equals(overlayKind)) removeOverlay();

        int every = prefs.getInt("breakEvery", 0);
        if (every > 0 && overlay == null && now - lastBreakAt >= every * 60000L) {
            lastBreakAt = now;
            showBreathOverlay();
        }
        dbgOverlay = overlayKind;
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
            File file = new File(getFilesDir(), "lock.jpg");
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
    private void showBlockOverlay(Group group, int used, int allowed, String foreground) {
        if ("block".equals(overlayKind) && group.id.equals(overlayGroupId) && !overlayDirty) return;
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

        TextView title = text("Zeit ist um", 44, Color.WHITE, true);
        title.setGravity(Gravity.START);
        title.setLetterSpacing(-0.03f);
        content.addView(title);

        int rate = Math.max(1, prefs.getInt("pushupRate", 5));
        int minutes = Math.max(5, group.minutes);
        int reps = (int) Math.ceil(minutes / (double) rate);
        TextView rule = text(reps + " Liegestütze = " + minutes + " Min", 17,
                Color.parseColor("#DCDCE4"), false);
        rule.setGravity(Gravity.START);
        LinearLayout.LayoutParams ruleParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        ruleParams.topMargin = dp(8);
        content.addView(rule, ruleParams);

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

        addOverlay(root, "block", group.id);
    }

    /**
     * The breathing pause: a ring grows for three seconds with a countdown,
     * the player behind is paused, and only then do the two choices appear.
     * Fifteen seconds of doing nothing and the scroll continues by itself.
     */
    private void showBreathOverlay() {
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

        TextView count = text("3", 40, Color.parseColor("#C8FA4B"), true);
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

        TextView sub = text("Drei Sekunden. Dann entscheidest du.", 15,
                Color.parseColor("#9A9AA4"), false);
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
                .setDuration(3000)
                .setInterpolator(new DecelerateInterpolator())
                .start();

        overlayHandler.postDelayed(() -> {
            if ("breath".equals(overlayKind)) count.setText("2");
        }, 1000);
        overlayHandler.postDelayed(() -> {
            if ("breath".equals(overlayKind)) count.setText("1");
        }, 2000);
        overlayHandler.postDelayed(() -> {
            if (!"breath".equals(overlayKind)) return;
            count.setVisibility(View.GONE);
            title.setText("Und?");
            sub.setText("Willst du wirklich weiterschauen?");
            actions.setVisibility(View.VISIBLE);
        }, 3000);
        // Fifteen seconds without a tap: carry on.
        overlayHandler.postDelayed(() -> {
            if ("breath".equals(overlayKind)) removeOverlay();
        }, 18000);
    }

    private void addOverlay(View view, String kind, String groupId) {
        if (!Settings.canDrawOverlays(this)) return;
        int type = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                type,
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE
                        | WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.CENTER;
        try {
            windowManager.addView(view, params);
            overlay = view;
            overlayKind = kind;
            overlayGroupId = groupId;
        } catch (Exception ignored) {
            overlay = null;
            overlayKind = null;
            overlayGroupId = null;
        }
    }

    private void removeOverlay() {
        overlayHandler.removeCallbacksAndMessages(null);
        if (overlay == null) {
            overlayKind = null;
            overlayGroupId = null;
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
    }

    private void openApp() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(intent);
    }
}
