package app.socialmediakiller;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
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
import android.provider.Settings;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.Button;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.core.app.NotificationCompat;

import java.util.Calendar;
import java.util.Map;

/**
 * Runs while the phone is unlocked, counts how long the blocked apps were in
 * the foreground today and covers them once the earned minutes are gone.
 */
public class GuardService extends Service {

    private static final String CHANNEL = "guard";
    private static final int NOTIFICATION_ID = 4711;
    private static final String PREFS = "guard";

    private static boolean running = false;

    private final Handler handler = new Handler(Looper.getMainLooper());
    private SharedPreferences prefs;
    private WindowManager windowManager;
    private View overlay;
    private String overlayKind;
    private long lastBreakAt = 0;

    public static boolean isRunning() {
        return running;
    }

    private static SharedPreferences prefs(Context context) {
        return context.getSharedPreferences(PREFS, Context.MODE_PRIVATE);
    }

    public static void saveConfig(Context context, int allowedMinutes, int breakEvery, String packages) {
        SharedPreferences store = prefs(context);
        String day = store.getString("day", "");
        String today = dayKey();
        if (!today.equals(day)) {
            store.edit().putInt("borrowed", 0).putString("day", today).apply();
        }
        store.edit()
                .putInt("allowed", Math.max(0, allowedMinutes))
                .putInt("breakEvery", Math.max(0, breakEvery))
                .putString("packages", packages)
                .apply();
    }

    public static int takeBorrowed(Context context) {
        SharedPreferences store = prefs(context);
        int borrowed = store.getInt("borrowed", 0);
        if (borrowed > 0) store.edit().putInt("borrowed", 0).apply();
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
            handler.postDelayed(this, 10000);
        }
    };

    /** Minutes the blocked apps were in the foreground today. */
    private int usedMinutesToday() {
        String packages = prefs.getString("packages", "");
        if (packages == null || packages.trim().isEmpty()) return 0;
        UsageStatsManager manager = (UsageStatsManager) getSystemService(Context.USAGE_STATS_SERVICE);
        if (manager == null) return 0;

        long now = System.currentTimeMillis();
        Map<String, UsageStats> stats = manager.queryAndAggregateUsageStats(startOfDay(), now);
        if (stats == null) return 0;

        long total = 0;
        for (String raw : packages.split(",")) {
            UsageStats entry = stats.get(raw.trim());
            if (entry != null) total += entry.getTotalTimeInForeground();
        }
        return (int) (total / 60000L);
    }

    private void evaluate() {
        int allowed = prefs.getInt("allowed", 0);
        int used = usedMinutesToday();

        if (used >= allowed) {
            showBlockOverlay(used, allowed);
            return;
        }
        if ("block".equals(overlayKind)) removeOverlay();

        int every = prefs.getInt("breakEvery", 0);
        long now = System.currentTimeMillis();
        if (every > 0 && now - lastBreakAt >= every * 60000L) {
            lastBreakAt = now;
            if (overlay == null) showBreathOverlay();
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

    private void showBlockOverlay(int used, int allowed) {
        if ("block".equals(overlayKind)) return;
        removeOverlay();

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER);
        root.setBackgroundColor(Color.parseColor("#F20A0A0B"));
        root.setPadding(dp(28), dp(28), dp(28), dp(28));

        root.addView(text("Time's up", 32, Color.parseColor("#C8FA4B"), true));
        root.addView(text(used + " of " + allowed + " minutes used today.", 15, Color.parseColor("#8B8B95"), false));

        Button train = button("Train for more", Color.parseColor("#C8FA4B"), Color.parseColor("#0A0A0B"));
        train.setOnClickListener(v -> {
            removeOverlay();
            openApp();
        });
        root.addView(train, buttonParams());

        Button borrow = button("Borrow 15 min", Color.parseColor("#1C1C22"), Color.parseColor("#F2F2F5"));
        borrow.setOnClickListener(v -> {
            int next = prefs.getInt("allowed", 0) + 15;
            prefs.edit()
                    .putInt("allowed", next)
                    .putInt("borrowed", prefs.getInt("borrowed", 0) + 15)
                    .apply();
            removeOverlay();
        });
        root.addView(borrow, buttonParams());

        addOverlay(root, "block");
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
        done.setOnClickListener(v -> removeOverlay());
        root.addView(done, buttonParams());

        addOverlay(root, "breath");
        handler.postDelayed(() -> {
            if ("breath".equals(overlayKind)) removeOverlay();
        }, 9000);
    }

    private void addOverlay(View view, String kind) {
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
        } catch (Exception ignored) {
            overlay = null;
            overlayKind = null;
        }
    }

    private void removeOverlay() {
        if (overlay == null) return;
        try {
            windowManager.removeView(overlay);
        } catch (Exception ignored) {
            // already detached
        }
        overlay = null;
        overlayKind = null;
    }

    private void openApp() {
        Intent intent = new Intent(this, MainActivity.class);
        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(intent);
    }
}
