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
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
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
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;
import android.widget.Toast;

import androidx.core.app.NotificationCompat;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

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

    private static boolean running = false;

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

    public static void saveConfig(Context context, String groupsJson, int bonus, int breakEvery) {
        SharedPreferences store = prefs(context);
        SharedPreferences.Editor editor = store.edit();
        if (!dayKey().equals(store.getString("day", ""))) {
            // A new day: today's borrows are gone, and so is the report back.
            editor.putString("extra", "{}").putInt("reported", 0).putString("day", dayKey());
        }
        editor.putString("groups", groupsJson == null ? "[]" : groupsJson)
                .putInt("bonus", Math.max(0, bonus))
                .putInt("breakEvery", Math.max(0, breakEvery))
                .apply();
    }

    public static int takeBorrowed(Context context) {
        SharedPreferences store = prefs(context);
        int borrowed = store.getInt("reported", 0);
        if (borrowed > 0) store.edit().putInt("reported", 0).apply();
        return borrowed;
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

    private static String dayKey() {
        Calendar now = Calendar.getInstance();
        return now.get(Calendar.YEAR) + "-" + (now.get(Calendar.MONTH) + 1) + "-" + now.get(Calendar.DAY_OF_MONTH);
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
                        CHANNEL, "Screen time guard", NotificationManager.IMPORTANCE_LOW);
                channel.setDescription("Counts the time you spend in the blocked apps.");
                manager.createNotificationChannel(channel);
            }
        }

        Intent open = new Intent(this, MainActivity.class);
        PendingIntent pending = PendingIntent.getActivity(
                this, 0, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);

        Notification notification = new NotificationCompat.Builder(this, CHANNEL)
                .setContentTitle("Guard is on")
                .setContentText("Counting your scroll time")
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

    private JSONObject extras() {
        try {
            return new JSONObject(prefs.getString("extra", "{}"));
        } catch (Exception error) {
            return new JSONObject();
        }
    }

    private int extraFor(String groupId) {
        return Math.max(0, extras().optInt(groupId, 0));
    }

    private void addExtra(String groupId, int minutes) {
        try {
            JSONObject map = extras();
            map.put(groupId, Math.max(0, map.optInt(groupId, 0)) + minutes);
            prefs.edit().putString("extra", map.toString()).apply();
        } catch (Exception ignored) {
            // borrowing is a bonus: failing it must not break the guard
        }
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

    /** Every group with what it has used and what it is allowed today. */
    private String groupStatusJson(List<Group> groups, Map<String, UsageStats> stats) {
        JSONArray array = new JSONArray();
        int bonus = prefs.getInt("bonus", 0);
        for (Group group : groups) {
            int used = usedMinutes(stats, group);
            int allowed = group.minutes + bonus + extraFor(group.id);
            try {
                JSONObject item = new JSONObject();
                item.put("id", group.id);
                item.put("name", group.name);
                item.put("minutes", group.minutes);
                item.put("used", used);
                item.put("allowed", allowed);
                item.put("left", Math.max(0, allowed - used));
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
        String foreground = foregroundPackage();
        Group group = groupFor(foreground, groups);

        dbgForeground = foreground;
        dbgGroups = groupStatusJson(groups, stats);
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

        int bonus = prefs.getInt("bonus", 0);
        int allowed = group.minutes + bonus + extraFor(group.id);
        int used = usedMinutes(stats, group);
        dbgGroupId = group.id;
        dbgGroupName = group.name;
        dbgUsed = used;
        dbgAllowed = allowed;

        if (used >= allowed) {
            showBlockOverlay(group, used, allowed);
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
            Toast.makeText(this,
                    "You are on the home screen. " + group.name + " stays locked until you train.",
                    Toast.LENGTH_LONG).show();
        } catch (Exception error) {
            Toast.makeText(this, "Could not open the home screen", Toast.LENGTH_SHORT).show();
        }
    }

    private void showBlockOverlay(Group group, int used, int allowed) {
        if ("block".equals(overlayKind) && group.id.equals(overlayGroupId)) return;
        removeOverlay();
        // The clip behind the lock would keep playing otherwise.
        pauseVideoOnce();

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#FC07070A"));
        root.setPadding(dp(26), dp(26), dp(26), dp(26));

        TextView kicker = text("SOCIAL MEDIA KILLER", 11, Color.parseColor("#C8FA4B"), true);
        kicker.setLetterSpacing(0.2f);
        root.addView(kicker);

        TextView title = text("Time's up", 42, Color.WHITE, true);
        title.setPadding(0, dp(8), 0, dp(6));
        root.addView(title);

        root.addView(text(group.name + " · " + used + " of " + allowed + " minutes used today", 16,
                Color.parseColor("#DCDCE4"), false));

        TextView hint = text("Video paused. Pick one:", 14, Color.parseColor("#9A9AA4"), false);
        hint.setPadding(0, dp(12), 0, dp(4));
        root.addView(hint);

        Button train = button("Train now", Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        train.setOnClickListener(v -> {
            removeOverlay();
            // Leaves the blocked app and opens the training screen in our app.
            requestTab(this, "train");
            openApp();
        });
        root.addView(train, buttonParams());

        Button borrow = button("Borrow 50 minutes", Color.parseColor("#1C1C22"), Color.parseColor("#F2F2F5"));
        borrow.setOnClickListener(v -> {
            addExtra(group.id, 50);
            prefs.edit().putInt("reported", prefs.getInt("reported", 0) + 50).apply();
            removeOverlay();
            Toast.makeText(this, "50 minutes added to " + group.name, Toast.LENGTH_SHORT).show();
        });
        root.addView(borrow, buttonParams());

        Button exit = button("Exit", Color.parseColor("#14141A"), Color.parseColor("#C9C9D2"));
        exit.setOnClickListener(v -> {
            removeOverlay();
            exitToHome(group);
        });
        root.addView(exit, buttonParams());

        addOverlay(root, "block", group.id);
    }

    private void showBreathOverlay() {
        removeOverlay();
        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#FA0A0A0B"));
        root.setPadding(dp(28), dp(28), dp(28), dp(28));

        root.addView(text("Breathe in", 30, Color.parseColor("#C8FA4B"), true));
        root.addView(text("Three seconds. Then decide if you still want to scroll.", 15,
                Color.parseColor("#8B8B95"), false));

        Button done = button("Done", Color.parseColor("#1C1C22"), Color.parseColor("#F2F2F5"));
        done.setOnClickListener(v -> {
            removeOverlay();
            lastBreakAt = System.currentTimeMillis();
        });
        root.addView(done, buttonParams());

        addOverlay(root, "breath", null);
        handler.postDelayed(() -> {
            if ("breath".equals(overlayKind)) removeOverlay();
        }, 9000);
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
                WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE,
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
