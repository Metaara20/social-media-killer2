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
import android.content.pm.ServiceInfo;
import android.graphics.Color;
import android.graphics.PixelFormat;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.app.NotificationCompat;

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

    /** Minutes the apps of one group were in the foreground today. */
    private int usedMinutesToday(Group group) {
        UsageStatsManager manager = usageManager();
        if (manager == null) return 0;
        Map<String, UsageStats> stats =
                manager.queryAndAggregateUsageStats(startOfDay(), System.currentTimeMillis());
        if (stats == null) return 0;
        long total = 0;
        for (String packageName : group.packages) {
            UsageStats entry = stats.get(packageName);
            if (entry != null) total += entry.getTotalTimeInForeground();
        }
        return (int) (total / 60000L);
    }

    /* ------------------------------------------------------------ decide */

    private void evaluate() {
        if (!screenAwake()) {
            removeOverlay();
            lastGroupId = null;
            return;
        }

        List<Group> groups = groups();
        Group group = groupFor(foregroundPackage(), groups);

        if (group == null) {
            // Not one of the watched apps: never cover anything here.
            removeOverlay();
            lastGroupId = null;
            return;
        }

        long now = System.currentTimeMillis();
        if (!group.id.equals(lastGroupId)) {
            // Fresh entry into a watched app: the pause clock starts here.
            lastGroupId = group.id;
            lastBreakAt = now;
            if ("block".equals(overlayKind) && !group.id.equals(overlayGroupId)) removeOverlay();
        }

        int bonus = prefs.getInt("bonus", 0);
        int allowed = group.minutes + bonus + extraFor(group.id);
        int used = usedMinutesToday(group);

        if (used >= allowed) {
            showBlockOverlay(group, used, allowed);
            return;
        }
        if ("block".equals(overlayKind)) removeOverlay();

        int every = prefs.getInt("breakEvery", 0);
        if (every > 0 && overlay == null && now - lastBreakAt >= every * 60000L) {
            lastBreakAt = now;
            showBreathOverlay();
        }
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

    private void showBlockOverlay(Group group, int used, int allowed) {
        if ("block".equals(overlayKind) && group.id.equals(overlayGroupId)) return;
        removeOverlay();

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#F20A0A0B"));
        root.setPadding(dp(28), dp(28), dp(28), dp(28));

        root.addView(text("Time's up", 32, Color.parseColor("#C8FA4B"), true));
        root.addView(text(group.name + " · " + used + " of " + allowed + " minutes today", 15,
                Color.parseColor("#8B8B95"), false));

        Button train = button("Train for more", Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        train.setOnClickListener(v -> {
            removeOverlay();
            openApp();
        });
        root.addView(train, buttonParams());

        Button borrow = button("Borrow 15 min", Color.parseColor("#1C1C22"), Color.parseColor("#F2F2F5"));
        borrow.setOnClickListener(v -> {
            addExtra(group.id, 15);
            prefs.edit().putInt("reported", prefs.getInt("reported", 0) + 15).apply();
            removeOverlay();
        });
        root.addView(borrow, buttonParams());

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
