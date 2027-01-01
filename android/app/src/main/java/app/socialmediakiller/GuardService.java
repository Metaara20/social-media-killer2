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
import android.content.res.Configuration;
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
import android.net.ConnectivityManager;
import android.net.Network;
import android.net.NetworkCapabilities;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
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
    /** One breath: four seconds in, six seconds out. */
    private static final int BREATH_INHALE_SECONDS = 4;
    private static final int BREATH_CYCLE_SECONDS = 10;

    /*
     * Semantic colours, the same tokens as the web app (src/styles.css).
     *   accent  lime     only the primary action and a "done" mark
     *   warn    amber    attention, approaching a limit
     *   danger  red      debt, lock, destructive
     *   info    blue-grey neutral info and secondary actions
     * Everything else is ink (text), muted (captions) or a surface.
     */
    private static final String C_BG = "#07070A";
    private static final String C_SCRIM = "#FA0A0A0B";
    private static final String C_SURFACE = "#17171B";
    private static final String C_SURFACE_2 = "#1B1B20";
    private static final String C_OVERLAY = "#33111115";
    private static final String C_BORDER = "#3A3A44";
    private static final String C_INK = "#F6F6F1";
    private static final String C_INK_2 = "#DCDCE4";
    private static final String C_MUTED = "#9A9AA4";
    private static final String C_DISABLED = "#6E6E78";
    private static final String C_ON_ACCENT = "#0A0A0B";
    private static final String C_ACCENT = "#C8FA4B";
    private static final String C_ACCENT_SOFT = "#14C8FA4B";
    private static final String C_WARN = "#FFC247";
    private static final String C_DANGER = "#FF5A45";
    private static final String C_INFO = "#9FB4CC";
    private static final String C_INFO_SOFT = "#149FB4CC";

    private static int c(String hex) {
        return Color.parseColor(hex);
    }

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
    private long lastPauseAt = 0;
    private boolean hintFiveShown = false;
    private boolean hintOneShown = false;
    private long lastPresenceAt = 0;
    private long lastUseTouchAt = 0;
    /** When the screen went off, so a short flicker does not drop a pause. */
    private long screenOffAt = 0;
    private Camera mirrorCamera;
    /** The lock screen the person came from, so an alternative can go back. */
    private Group lastBlockGroup = null;
    private int lastBlockUsed = 0;
    private int lastBlockAllowed = 0;
    private String lastBlockForeground = "";
    private String lastBlockReason = null;
    /** One running breath: its start, its length and the phase already drawn. */
    private long breathStartedAt = 0;
    private String breathPhaseShown = "";
    private TextToSpeech tts = null;
    private boolean ttsReady = false;
    private String statsJson = "";
    /** The last shade line, so the notification is only rebuilt when it changes. */
    private String notificationKey = "";
    /** The 700 ms check after the last digit of a longer answer. */
    private Runnable pendingCheck = null;
    /** Orientation the current overlay was built for. */
    private int overlayOrientation = 0;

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
                                  String openPause, int pauseOpenSeconds, int pauseBaseSeconds,
                                  int pauseStepSeconds, int pauseMaxSeconds, int pauseResetMinutes,
                                  int pauseSkipMinutes,
                                  boolean quietEnabled, int quietStart, int quietStartMinute,
                                  int quietEnd, int quietEndMinute,
                                  boolean schoolEnabled, int schoolStart, int schoolStartMinute,
                                  int schoolEnd, int schoolEndMinute,
                                  boolean intentLimit, String reason,
                                  String vocab, int altBonus, String learnVocab, String learnOptions,
                                  int learnTtsRatePct, boolean learnVocabAlt,
                                  String mathKinds, String mathDifficulty, int mathSeconds,
                                  int mathPerCorrect, int mathMaxMinutes,
                                  int borrowWaitSeconds, String afterBreath,
                                  int sessionMinutes, boolean whyEnabled,
                                  boolean mathRepeatWrong, String gmailClientId,
                                  int mailCount, String mailFilter,
                                  boolean wayBreath, boolean wayMath, boolean wayVocab, boolean wayMail,
                                  boolean jokerEnabled) {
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
                .putInt("pauseOpenSeconds", Math.min(15, Math.max(3, pauseOpenSeconds)))
                .putInt("pauseBaseSeconds", Math.min(60, Math.max(5, pauseBaseSeconds)))
                .putInt("pauseStepSeconds", Math.min(15, Math.max(0, pauseStepSeconds)))
                .putInt("pauseMaxSeconds", Math.min(90, Math.max(15, pauseMaxSeconds)))
                .putInt("pauseResetMinutes", Math.min(240, Math.max(15, pauseResetMinutes)))
                .putInt("pauseSkipMinutes", Math.max(0, pauseSkipMinutes))
                .putBoolean("quietEnabled", quietEnabled)
                .putInt("quietStart", Math.max(0, Math.min(23, quietStart)))
                .putInt("quietStartMinute", Math.max(0, Math.min(59, quietStartMinute)))
                .putInt("quietEnd", Math.max(0, Math.min(23, quietEnd)))
                .putInt("quietEndMinute", Math.max(0, Math.min(59, quietEndMinute)))
                .putBoolean("schoolEnabled", schoolEnabled)
                .putInt("schoolStart", Math.max(0, Math.min(23, schoolStart)))
                .putInt("schoolStartMinute", Math.max(0, Math.min(59, schoolStartMinute)))
                .putInt("schoolEnd", Math.max(0, Math.min(23, schoolEnd)))
                .putInt("schoolEndMinute", Math.max(0, Math.min(59, schoolEndMinute)))
                .putBoolean("intentLimit", intentLimit)
                .putString("reason", reason == null ? "" : reason.substring(0, Math.min(120, reason.length())))
                .putString("vocab", vocab == null ? "[]" : vocab)
                .putInt("altBonus", Math.max(0, Math.min(5, altBonus)))
                .putString("learnVocab", learnVocab == null ? "[]" : learnVocab)
                .putString("learnOptions", learnOptions == null ? "[]" : learnOptions)
                .putInt("learnTtsRate", Math.max(60, Math.min(100, learnTtsRatePct)))
                .putBoolean("learnVocabAlt", learnVocabAlt)
                .putString("mathKinds", mathKinds == null ? "[]" : mathKinds)
                .putString("mathDifficulty", mathDifficulty == null ? "normal" : mathDifficulty)
                .putInt("mathSeconds", Math.max(30, Math.min(180, mathSeconds)))
                .putInt("mathPerCorrect", Math.max(1, Math.min(20, mathPerCorrect)))
                .putInt("mathMaxMinutes", Math.max(0, Math.min(60, mathMaxMinutes)))
                .putInt("borrowWaitSeconds", Math.max(0, Math.min(120, borrowWaitSeconds)))
                .putString("afterBreath", afterBreath == null ? "auto" : afterBreath)
                .putInt("sessionMinutes", Math.max(1, Math.min(120, sessionMinutes)))
                .putBoolean("whyEnabled", whyEnabled)
                .putBoolean("mathRepeatWrong", mathRepeatWrong)
                .putInt("mailCount", Math.max(3, Math.min(10, mailCount)))
                .putString("mailFilter", mailFilter == null ? "inbox" : mailFilter)
                .putBoolean("wayBreath", wayBreath)
                .putBoolean("wayMath", wayMath)
                .putBoolean("wayVocab", wayVocab)
                .putBoolean("wayMail", wayMail)
                .putBoolean("jokerEnabled", jokerEnabled)
                .apply();
        // The one place that knows whether a client ID exists.
        GmailAuth.setClientId(context, gmailClientId);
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

    /**
     * The cached Daily Plan and its credit settings from the app. The Notion
     * token stays on this device and is never logged.
     */
    public static void savePlanConfig(Context context, String token, String tasksJson,
                                      int bonus, int maxMinutes, boolean way) {
        SharedPreferences store = prefs(context);
        store.edit()
                .putString("notionToken", token == null ? "" : token.trim())
                .putString("planTasks", tasksJson == null ? "[]" : tasksJson)
                .putInt("planBonus", Math.max(0, Math.min(15, bonus)))
                .putInt("planMaxMinutes", Math.max(0, Math.min(60, maxMinutes)))
                .putBoolean("planWay", way)
                .apply();
        overlayDirty = true;
        refresh(context);
    }

    /**
     * Credits one Daily Plan task after the app already got Notion's
     * confirmation. Same rules as the lock screen flow: own or global bonus,
     * daily cap, each task pays once a day, and the minutes go to freeCredit
     * (debt first). The task leaves the guard's open list, so the lock screen
     * cannot pay it a second time.
     */
    public static JSObject creditPlanTask(Context context, String taskId, int bonus) {
        SharedPreferences store = prefs(context);
        JSObject result = new JSObject();
        result.put("ok", false);
        result.put("minutes", 0);
        String id = taskId == null ? "" : taskId.trim();
        if (id.isEmpty()) return result;
        int b = bonus >= 0
                ? Math.max(0, Math.min(30, bonus))
                : Math.max(0, Math.min(15, store.getInt("planBonus", PlanCredit.BONUS_DEFAULT)));
        int cap = Math.max(0, Math.min(60, store.getInt("planMaxMinutes", PlanCredit.MAX_MINUTES_PER_DAY_DEFAULT)));
        String today = dayKey();
        int already = 0;
        List<String> paid = new ArrayList<>();
        if (today.equals(store.getString("planPaidDay", ""))) {
            already = Math.max(0, store.getInt("planCreditToday", 0));
            try {
                JSONArray array = new JSONArray(store.getString("planPaidIds", "[]"));
                for (int index = 0; index < array.length(); index++) {
                    String paidId = array.optString(index, "");
                    if (!paidId.isEmpty()) paid.add(paidId);
                }
            } catch (Exception ignored) {
                paid.clear();
            }
        }
        PlanCredit.Result plan = PlanCredit.plan(id, paid, already, b, cap);
        int give = plan.minutes;
        // Where the minutes go, with the guard's own rule: debt first, then
        // free time. The rule itself stays in budgetRows/debtShares.
        int debtBefore = debtPoolWithFreeCredit(store);
        SharedPreferences.Editor editor = store.edit()
                .putString("planPaidDay", today)
                .putInt("planCreditToday", already + give)
                .putString("planPaidIds", new JSONArray(plan.paidIds).toString());
        if (give > 0) {
            editor.putInt("freeCredit", Math.max(0, store.getInt("freeCredit", 0)) + give);
        }
        // A ticked task is done, so the lock screen should not offer it again.
        JSONArray keep = new JSONArray();
        try {
            JSONArray array = new JSONArray(store.getString("planTasks", "[]"));
            for (int index = 0; index < array.length(); index++) {
                JSONObject item = array.optJSONObject(index);
                if (item == null) continue;
                if (id.equals(item.optString("id", "").trim())) continue;
                keep.put(item);
            }
            editor.putString("planTasks", keep.toString());
        } catch (Exception ignored) {
            // a broken cache stays as it is
        }
        editor.apply();
        int debtPaid = Math.max(0, Math.min(give, debtBefore - debtPoolWithFreeCredit(store)));
        if (give > 0) recordAlternative(store, "plan", give);
        overlayDirty = true;
        refresh(context);
        result.put("ok", true);
        result.put("minutes", give);
        result.put("debtMinutes", debtPaid);
        result.put("accountMinutes", Math.max(0, give - debtPaid));
        result.put("paidToday", already + give);
        result.put("cap", cap);
        return result;
    }

    /**
     * Open debt with the same pool budgetRows uses: earned minutes, carry,
     * borrows, free credit and yesterday's debt.
     */
    private static int debtPoolWithFreeCredit(SharedPreferences store) {
        int pool = store.getInt("bonus", 0)
                + store.getInt("carry", 0)
                + store.getInt("borrowTotal", 0)
                + store.getInt("freeCredit", 0)
                - Math.max(0, store.getInt("debtCarry", 0));
        return Math.max(0, -pool);
    }

    /** What the Daily Plan task credit has paid today, for the badges in the app. */
    public static JSObject planCreditState(Context context) {
        SharedPreferences store = prefs(context);
        String today = dayKey();
        int paid = 0;
        JSArray ids = new JSArray();
        if (today.equals(store.getString("planPaidDay", ""))) {
            paid = Math.max(0, store.getInt("planCreditToday", 0));
            try {
                JSONArray array = new JSONArray(store.getString("planPaidIds", "[]"));
                for (int index = 0; index < array.length(); index++) {
                    String paidId = array.optString(index, "").trim();
                    if (!paidId.isEmpty()) ids.put(paidId);
                }
            } catch (Exception ignored) {
                // no ids this time
            }
        }
        int cap = Math.max(0, Math.min(60, store.getInt("planMaxMinutes", PlanCredit.MAX_MINUTES_PER_DAY_DEFAULT)));
        JSObject result = new JSObject();
        result.put("day", today);
        result.put("paid", paid);
        result.put("cap", cap);
        result.put("ids", ids);
        return result;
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
                    .putInt("borrowCount", Math.max(0, store.getInt("borrowCount", 0)) + 1)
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
        int added = Math.min(delta, Math.max(0, minutes));
        int credit = Math.max(0, store.getInt("freeCredit", 0)) + added;
        // The statistics keep the credited minutes, not the party's length:
        // 60 minutes of party with 20 minutes of use only credits 20.
        recordParty(store, minutes, dayKey(), added);
        store.edit()
                .putInt("freeCredit", credit)
                .putLong("partyStart", 0)
                .putLong("partyEnd", 0)
                .putInt("partyStartUsed", 0)
                .putBoolean("partyWarned", false)
                .apply();
        overlayDirty = true;
    }

    private static void recordParty(SharedPreferences store, int minutes, String day, int credit) {
        try {
            JSONObject all = statsAll(store);
            JSONObject record = statsDay(all, day);
            record.put("party", Math.max(0, record.optInt("party", 0)) + Math.max(0, minutes));
            if (credit > 0) {
                record.put("partyCredit", Math.max(0, record.optInt("partyCredit", 0)) + credit);
            }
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

    /**
     * Answers from the lock-screen vocabulary card, handed over once. The app
     * turns them into Leitner boxes; the guard does not grade a word itself.
     */
    public static JSObject takeLearnAnswers(Context context) {
        SharedPreferences store = prefs(context);
        JSArray answers = new JSArray();
        try {
            JSONArray array = new JSONArray(store.getString("learnAnswers", "[]"));
            for (int index = 0; index < array.length(); index++) {
                JSONObject row = array.optJSONObject(index);
                if (row == null) continue;
                String id = row.optString("id", "");
                if (id.isEmpty()) continue;
                JSObject answer = new JSObject();
                answer.put("id", id);
                answer.put("correct", row.optBoolean("correct", false));
                answers.put(answer);
            }
        } catch (Exception ignored) {
            // an unreadable queue only costs one round of answers
        }
        store.edit().putString("learnAnswers", "[]").apply();
        JSObject result = new JSObject();
        result.put("answers", answers);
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
        result.put("gateStep", store.getString("gateStep", ""));
        result.put("flow", flowLine(store));
        // True when the last text field in an overlay really took the keyboard.
        result.put("imeAttached", store.getBoolean("imeAttached", false));
        result.put("sessionMinutes", Math.max(1, store.getInt("sessionMinutes", 10)));
        result.put("whyEnabled", store.getBoolean("whyEnabled", true));
        result.put("gmailConnected", GmailAuth.configured(context) && GmailAuth.connected(context));
        result.put("gmailConfigured", GmailAuth.configured(context));
        result.put("gmailEmail", GmailAuth.email(context));
        result.put("mailCount", Math.max(3, Math.min(10, store.getInt("mailCount", 5))));
        result.put("mailFilter", store.getString("mailFilter", "inbox"));
        // Daily Plan: how many open tasks the guard holds and whether a token is there.
        int planCount = 0;
        try {
            planCount = new JSONArray(store.getString("planTasks", "[]")).length();
        } catch (Exception ignored) {
            planCount = 0;
        }
        result.put("planTasks", planCount);
        result.put("planHasToken", !store.getString("notionToken", "").trim().isEmpty());

        // The pause stage the next pause uses, and the window right now.
        result.put("breathStage", breathPlan(store, "breath")[0]);
        result.put("breathLastEnd", Math.max(0L, store.getLong("breathLastEnd", 0L)));
        result.put("breathNextSeconds", nextBreathSeconds(store));
        result.put("window", windowState(store));
        int queued = 0;
        try {
            queued = new JSONArray(store.getString("learnAnswers", "[]")).length();
        } catch (Exception ignored) {
            queued = 0;
        }
        result.put("learnQueued", queued);
        // Last German speech recognition error, empty when none happened yet.
        result.put("voiceError", VoiceListener.lastError());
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

    /** Monday of the week a yyyy-mm-dd day belongs to, as yyyy-mm-dd. */
    private static String weekKeyOf(String day) {
        try {
            String[] parts = day.split("-");
            Calendar cal = Calendar.getInstance();
            cal.clear();
            cal.set(Integer.parseInt(parts[0]), Integer.parseInt(parts[1]) - 1, Integer.parseInt(parts[2]));
            int dow = cal.get(Calendar.DAY_OF_WEEK);
            int back = dow == Calendar.SUNDAY ? 6 : dow - 2;
            cal.add(Calendar.DAY_OF_MONTH, -back);
            return dayKeyOf(cal.get(Calendar.YEAR), cal.get(Calendar.MONTH) + 1, cal.get(Calendar.DAY_OF_MONTH));
        } catch (Exception error) {
            return day;
        }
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

    /**
     * A real rotation rebuilds the overlay instead of stretching it; the next
     * tick then shows the same card again. A keyboard opening is no rotation
     * and leaves the window alone.
     */
    @Override
    public void onConfigurationChanged(Configuration newConfig) {
        super.onConfigurationChanged(newConfig);
        if (overlay != null && newConfig.orientation != overlayOrientation) {
            removeOverlay();
            overlayDirty = true;
        }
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
        stopTts();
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
        // One joker per Monday-based week: a single missed day keeps the
        // series alive (without adding a day), a second miss ends it.
        StreakRule.Result series = StreakRule.nextDay(store.getBoolean("streakUnder", false),
                store.getInt("streakCount", 0), store.getInt("streakBest", 0),
                store.getBoolean("jokerEnabled", true), weekKeyOf(previousDayKey()),
                store.getString("jokerWeek", ""));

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
                // The credit for a party is booked where the party ends; the
                // part before midnight only keeps its minutes in the stats.
                recordParty(store, (int) Math.max(0, (segmentEnd - partyStart) / 60_000L), previousDayKey(), 0);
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
                .putInt("mathCredit", 0)
                .putInt("mailCredit", 0)
                .putString("mailDone", "[]")
                .putInt("borrowCount", 0)
                // Midnight starts the pause stage at the base again.
                .putInt("breathStage", 0)
                .putString("breathLastDay", today)
                .putLong("partyStart", partyContinues ? dayStart : 0)
                .putLong("partyEnd", partyContinues ? partyEnd : 0)
                .putInt("partyStartUsed", 0)
                .putBoolean("partyWarned", partyWarned)
                .putInt("streakCount", series.count)
                .putInt("streakBest", series.best)
                .putBoolean("streakUnder", true)
                .putString("jokerWeek", series.jokerWeek)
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

    /* ------------------------------------------------------------ why log */

    /** At most this many reasons are kept; older ones fall off the start. */
    private static final int WHY_MAX = 200;
    /** A free text reason is cut at this length. */
    private static final int WHY_TEXT_MAX = 140;

    /**
     * One answer to "Warum öffnest du …?": the chip, or the free text.
     * Stored on the phone only, in the same store as the rest of the guard.
     */
    private void recordReason(String chip, String text, String groupName) {
        String cleanChip = chip == null ? "" : chip.trim();
        String cleanText = text == null ? "" : text.replaceAll("\\s+", " ").trim();
        if (cleanText.length() > WHY_TEXT_MAX) cleanText = cleanText.substring(0, WHY_TEXT_MAX);
        if (cleanChip.isEmpty() && cleanText.isEmpty()) return;
        try {
            JSONArray log = new JSONArray(prefs.getString("whyLog", "[]"));
            JSONObject row = new JSONObject();
            row.put("at", System.currentTimeMillis());
            row.put("group", groupName == null ? "" : groupName);
            row.put("chip", cleanChip);
            row.put("text", cleanText);
            log.put(row);
            JSONArray kept = new JSONArray();
            for (int index = Math.max(0, log.length() - WHY_MAX); index < log.length(); index++) {
                kept.put(log.get(index));
            }
            prefs.edit().putString("whyLog", kept.toString()).apply();
        } catch (Exception ignored) {
            // a lost reason never breaks the pause
        }
    }

    /** The stored reasons, oldest first, for the statistics screen. */
    static JSObject whySnapshot(Context context) {
        SharedPreferences store = prefs(context);
        JSArray entries = new JSArray();
        try {
            JSONArray log = new JSONArray(store.getString("whyLog", "[]"));
            for (int index = 0; index < log.length(); index++) {
                JSONObject row = log.optJSONObject(index);
                if (row == null) continue;
                JSObject item = new JSObject();
                item.put("at", row.optLong("at", 0));
                item.put("group", row.optString("group", ""));
                item.put("chip", row.optString("chip", ""));
                item.put("text", row.optString("text", ""));
                entries.put(item);
            }
        } catch (Exception ignored) {
            // an empty list is better than a crash
        }
        JSObject result = new JSObject();
        result.put("entries", entries);
        return result;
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

    /**
     * What the day allowed, plus the parts it was made of: limit, carry,
     * borrows and debt. The statistics screen reads them back so one day can
     * be explained in one line instead of guessing.
     */
    private void recordAllowed(List<BudgetRow> rows) {
        int allowed = 0;
        for (BudgetRow row : rows) allowed += Math.max(0, row.allowed);
        int limit = totalLimits(prefs);
        int carry = Math.max(0, prefs.getInt("carry", 0));
        int borrowed = Math.max(0, prefs.getInt("borrowTotal", 0));
        int debt = Math.max(0, prefs.getInt("debtCarry", 0));
        try {
            JSONObject all = statsAll(prefs);
            JSONObject day = statsDay(all, dayKey());
            if (day.optInt("allowed", -1) == allowed
                    && day.optInt("limit", -1) == limit
                    && day.optInt("carry", -1) == carry
                    && day.optInt("borrowed", -1) == borrowed
                    && day.optInt("debt", -1) == debt) return;
            day.put("allowed", Math.max(0, allowed));
            day.put("limit", Math.max(0, limit));
            day.put("carry", carry);
            day.put("borrowed", borrowed);
            day.put("debt", debt);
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
            int earnedAlt = 0;
            int allowed = 0;
            int limit = 0;
            int carry = 0;
            int borrowed = 0;
            int partyCredit = 0;
            int debt = 0;
            int night = 0;
            int party = 0;
            String late = "";
            if (raw != null) {
                used = Math.max(0, raw.optInt("used", 0));
                earned = Math.max(0, raw.optInt("earned", 0));
                earnedAlt = Math.max(0, raw.optInt("altMinutes", 0));
                allowed = Math.max(0, raw.optInt("allowed", 0));
                limit = Math.max(0, raw.optInt("limit", 0));
                carry = Math.max(0, raw.optInt("carry", 0));
                borrowed = Math.max(0, raw.optInt("borrowed", 0));
                partyCredit = Math.max(0, raw.optInt("partyCredit", 0));
                debt = Math.max(0, raw.optInt("debt", 0));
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
            // Only a day the guard really stored has data; empty rows from the
            // fixed 14-day window stay "no data" in the calendar and strip.
            day.put("recorded", raw != null);
            day.put("earned", earned);
            day.put("earnedAlt", earnedAlt);
            day.put("used", used);
            day.put("allowed", allowed);
            day.put("limit", limit);
            day.put("carry", carry);
            day.put("borrowed", borrowed);
            day.put("partyCredit", partyCredit);
            day.put("debt", debt);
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
            if (screenOffAt == 0) screenOffAt = now;
            // A short flicker — the shade, a redraw, the keyguard blinking —
            // must not throw away a running pause and its timer.
            if (overlay != null && now - screenOffAt < 5_000L) {
                dbgOverlay = overlayKind;
                return;
            }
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
        screenOffAt = 0;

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

        // What is left right now becomes tomorrow's carry. Written only when
        // it changes, so the disk is not touched every two seconds.
        int leftSum = 0;
        for (BudgetRow row : rows) leftSum += Math.max(0, row.allowed - row.used);
        if (leftSum != prefs.getInt("dayLeft", -1)) prefs.edit().putInt("dayLeft", leftSum).apply();
        updateNotification(leftSum);
        recordAllowed(rows);
        // Under the limit is the goal; the value is what the next midnight
        // turns into one more day of the series. The rule itself is in
        // StreakRule, so the JVM test checks it: at or under the own limit
        // counts, borrowed minutes never do.
        int usedSum = 0;
        int allowedSum = 0;
        for (BudgetRow row : rows) {
            usedSum += Math.max(0, row.used);
            allowedSum += Math.max(0, row.allowed);
        }
        boolean under = StreakRule.underLimit(usedSum, allowedSum,
                prefs.getInt("borrowTotal", 0));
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
            hintFiveShown = false;
            hintOneShown = false;
            lastBreakAt = now;
            prefs.edit()
                    .remove("visitLimitUntil")
                    .remove("visitGroup")
                    .remove("visitMinutes")
                    .putLong("visitStart", now)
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

        // A locked window beats everything — the account, the pause and the
        // alternatives. It opens in the middle of a visit too, because this
        // check runs on every tick, not only when an app is opened.
        String locked = lockedReason();
        if (locked != null) {
            showBlockOverlay(group, used, allowed, foreground, locked);
            dbgOverlay = overlayKind;
            return;
        }

        // A pause or an alternative that is open stays until it is answered.
        // The old tick rebuilt the lock screen over the vocabulary card every
        // two seconds, which looked like the card closing itself.
        if (!entered && isAnswerScreen(overlayKind)) {
            // The person is answering a card, not using the app: the reset
            // clock must keep running while the gate or a pause is open.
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
            boolean gateEnabled = !"off".equals(prefs.getString("openPause", "breath"));
            int skip = Math.max(0, prefs.getInt("pauseSkipMinutes", 5));
            if (gateEnabled && now - lastPauseAt >= skip * 60_000L) {
                showGateOverlay(group, left, foreground);
                dbgOverlay = overlayKind;
                return;
            }
        }

        // A long visit passes the same gate again after the session minutes.
        // A running step and a short screen flicker are left alone.
        int sessionMinutes = Math.max(1, prefs.getInt("sessionMinutes", 10));
        long sessionStart = prefs.getLong("visitStart", 0);
        if (!entered && overlay == null && sessionStart > 0
                && now - sessionStart >= sessionMinutes * 60_000L) {
            showGateOverlay(group, left, foreground);
            dbgOverlay = overlayKind;
            return;
        }

        // The breathing pause during use: after the configured minutes.
        if (overlay == null) {
            int every = prefs.getInt("breakEvery", 0);
            if (every > 0 && now - lastBreakAt >= every * 60_000L) {
                lastBreakAt = now;
                showBreathOverlay(group);
            } else if (left <= 1 && !hintOneShown) {
                hintOneShown = true;
                showHint("Noch 1 Minute");
            } else if (left <= 5 && !hintFiveShown) {
                hintFiveShown = true;
                showHint("Noch 5 Minuten");
            }
        }
        touchBreathUse();
        dbgOverlay = overlayKind;
    }

    /** Minutes since midnight. */
    private static int minutesOfDay(Calendar clock) {
        return clock.get(Calendar.HOUR_OF_DAY) * 60 + clock.get(Calendar.MINUTE);
    }

    /**
     * Is `at` inside [from, to)? A window over midnight wraps: 23:00–07:00
     * contains 00:09 and 06:59, but not 22:59 or 07:00. Minutes count, so a
     * window can be 22:00–22:30. Start equals end is an empty window.
     */
    private static boolean inWindow(int at, int from, int to) {
        int start = ((from % 1440) + 1440) % 1440;
        int end = ((to % 1440) + 1440) % 1440;
        int now = ((at % 1440) + 1440) % 1440;
        if (start == end) return false;
        if (start < end) return now >= start && now < end;
        return now >= start || now < end;
    }

    /** The locked window at this moment, or "" when nothing is locked. */
    private static String windowState(SharedPreferences store) {
        int at = minutesOfDay(Calendar.getInstance());
        if (store.getBoolean("quietEnabled", true)
                && inWindow(at,
                        store.getInt("quietStart", 23) * 60 + store.getInt("quietStartMinute", 0),
                        store.getInt("quietEnd", 7) * 60 + store.getInt("quietEndMinute", 0))) {
            return "quiet";
        }
        if (store.getBoolean("schoolEnabled", false)
                && inWindow(at,
                        store.getInt("schoolStart", 8) * 60 + store.getInt("schoolStartMinute", 0),
                        store.getInt("schoolEnd", 14) * 60 + store.getInt("schoolEndMinute", 0))) {
            return "school";
        }
        return "";
    }

    /** The locked windows, as a reason for the lock screen, or null. */
    private String lockedReason() {
        String state = windowState(prefs);
        return state.isEmpty() ? null : state;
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

    /* ------------------------------------------------------- pause stages */

    /**
     * The pause that starts now: {stage, seconds}. The stage stays while the
     * last use is recent, and starts at zero after `pauseResetMinutes`
     * without a watched app or at midnight (rollover writes that). The length
     * is base + stage * step, never above the cap. All values are seconds.
     */
    private static int[] breathPlan(SharedPreferences store, String kind) {
        long now = System.currentTimeMillis();
        int stage = Math.max(0, store.getInt("breathStage", 0));
        long lastEnd = Math.max(0L, store.getLong("breathLastEnd", 0L));
        String lastDay = normalizeDay(store.getString("breathLastDay", ""));
        int resetMinutes = Math.max(15, Math.min(240, store.getInt("pauseResetMinutes", 30)));
        // A reset is written back at once. Otherwise the old stage comes back
        // as soon as a watched app moves the reset clock again: the gate is
        // shown with the base, the next tick refreshes breathLastEnd, and the
        // long pause from the last visit returns (morning short, evening 30 s).
        if (!lastDay.isEmpty() && !lastDay.equals(dayKey())) {
            stage = 0;
            store.edit().putInt("breathStage", 0).putString("breathLastDay", dayKey()).apply();
        } else if (lastEnd > 0 && now - lastEnd >= resetMinutes * 60_000L) {
            stage = 0;
            store.edit().putInt("breathStage", 0).apply();
        }
        int step = Math.max(0, store.getInt("pauseStepSeconds", 5));
        int base = "open".equals(kind)
                ? Math.max(1, store.getInt("pauseOpenSeconds", 5))
                : Math.max(1, store.getInt("pauseBaseSeconds", 10));
        int cap = Math.max(base, store.getInt("pauseMaxSeconds", 60));
        int seconds = (int) Math.min((long) cap, (long) base + (long) stage * step);
        return new int[]{stage, seconds};
    }

    /** The one stage counter, written back after every answer. */
    private void rememberBreath(int stage) {
        prefs.edit()
                .putInt("breathStage", Math.max(0, Math.min(999, stage)))
                .putLong("breathLastEnd", System.currentTimeMillis())
                .putString("breathLastDay", dayKey())
                .apply();
    }

    /** Only "Weiterschauen" raises the stage. "Doch nicht" keeps it. */
    private void raiseBreathStage(int stage) {
        rememberBreath(stage + 1);
    }

    /** Using a watched app moves the reset clock; at most every thirty seconds. */
    private void touchBreathUse() {
        long now = System.currentTimeMillis();
        if (now - lastUseTouchAt < 30_000L) return;
        lastUseTouchAt = now;
        prefs.edit()
                .putLong("breathLastEnd", now)
                .putString("breathLastDay", dayKey())
                .apply();
    }

    /** What the next breathing pause holds, for the debug card. */
    private static int nextBreathSeconds(SharedPreferences store) {
        return breathPlan(store, "breath")[1];
    }

    /** A pause or a card the person is answering: the tick leaves it alone. */
    private static boolean isAnswerScreen(String kind) {
        // The gate, its steps and the why question are answered by the person,
        // never rebuilt by the tick.
        return "gate".equals(kind) || "math".equals(kind) || "breath".equals(kind)
                || "alternative".equals(kind);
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
        shape.setColor(c(C_OVERLAY));
        shape.setCornerRadius(dp(16));
        shape.setStroke(dp(1), c(C_BORDER));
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
        // Remembered so an alternative can return to exactly this screen.
        lastBlockGroup = group;
        lastBlockUsed = used;
        lastBlockAllowed = allowed;
        lastBlockForeground = foreground == null ? "" : foreground;
        lastBlockReason = reason;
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
        root.setBackgroundColor(c(C_BG));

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
            titleText = "school".equals(reason) ? "Schulzeit" : "Schlafenszeit";
            ruleText = "school".equals(reason)
                    ? "In der Schulzeit ist " + group.name + " komplett gesperrt."
                    : "Von " + clockText(prefs, "quietStart", "quietStartMinute", 23)
                            + " bis " + clockText(prefs, "quietEnd", "quietEndMinute", 7)
                            + " Uhr ist Pause. Atmen hilft, scrollen nicht.";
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
                c(C_INK_2), false);
        rule.setGravity(Gravity.START);
        LinearLayout.LayoutParams ruleParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        ruleParams.topMargin = dp(8);
        content.addView(rule, ruleParams);

        String why = prefs.getString("reason", "");
        if (!why.isEmpty()) {
            TextView quote = text("„" + why + "“", 18, c(C_INK_2), false);
            quote.setGravity(Gravity.START);
            LinearLayout.LayoutParams quoteParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
            quoteParams.topMargin = dp(16);
            content.addView(quote, quoteParams);
        }

        // A time window cannot be bought or trained away.
        if (!windowLock) {
        Button train = button("💪 Trainieren", c(C_ACCENT), c(C_ON_ACCENT));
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
                canBorrow ? c(C_INFO) : c(C_DISABLED));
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

        // The Notion tasks are one tap away on the lock screen itself.
        if (prefs.getBoolean("planWay", true)) {
            addPlanButton(content, group);
        }
        }

        addAlternatives(content, group, reason);

        TextView exit = text("Zum Startbildschirm", 14, c(C_MUTED), false);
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

    /**
     * Small cards under the lock screen's buttons. A night or school window
     * keeps only the breath: a card there must not lift the lock.
     */
    private void addAlternatives(LinearLayout content, Group group, String reason) {
        boolean windowLock = reason != null;
        if (windowLock) {
            // A night or school window keeps only the breath; no minutes can be
            // earned there, so a choice screen would be a dead end.
            TextView air = text("💧 Atmen", 13, c(C_INK_2), false);
            air.setPadding(0, dp(16), 0, dp(4));
            air.setOnClickListener(v -> awardAlternative(0, "breath", group));
            content.addView(air, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
            return;
        }
        addFullAltButton(content, "⏱ Zeit zurückholen", () -> showAlternativeOverlay(group));
    }

    /** 23:00, 7:30 — a window's edge as text. */
    private static String clockText(SharedPreferences store, String hourKey, String minuteKey, int fallback) {
        return String.format(java.util.Locale.ROOT, "%02d:%02d",
                store.getInt(hourKey, fallback), Math.max(0, Math.min(59, store.getInt(minuteKey, 0))));
    }

    private void addAltButton(LinearLayout row, String label, Runnable run) {
        Button view = outlineButton(label, c(C_INFO));
        view.setTextSize(12);
        view.setOnClickListener(v -> run.run());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(46), 1f);
        params.rightMargin = dp(6);
        row.addView(view, params);
    }

    private void addFullAltButton(LinearLayout content, String label, Runnable run) {
        Button view = outlineButton(label, c(C_INFO));
        view.setTextSize(16);
        view.setOnClickListener(v -> run.run());
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(54));
        params.topMargin = dp(10);
        content.addView(view, params);
    }

    /* ----------------------------------------------------------- math game */

    /** "15 Min borgen" with the wait that starts at the third borrow of the day. */
    private void borrowWithWait(final Button view, final Group group) {
        int wait = Math.max(0, Math.min(120, prefs.getInt("borrowWaitSeconds", 10)));
        int count = Math.max(0, prefs.getInt("borrowCount", 0));
        if (count < 2 || wait <= 0) {
            if (borrow(this, BORROW_MINUTES)) {
                removeOverlay();
                Toast.makeText(this, BORROW_MINUTES + " Min geliehen – fehlen morgen",
                        Toast.LENGTH_SHORT).show();
            } else {
                Toast.makeText(this, "Schuldenlimit erreicht", Toast.LENGTH_SHORT).show();
            }
            return;
        }
        view.setEnabled(false);
        final int[] left = {wait};
        final Runnable[] tick = new Runnable[1];
        tick[0] = () -> {
            if (left[0] <= 0) {
                if (borrow(this, BORROW_MINUTES)) {
                    removeOverlay();
                    Toast.makeText(this, BORROW_MINUTES + " Min geliehen – fehlen morgen",
                            Toast.LENGTH_SHORT).show();
                }
                return;
            }
            view.setText("Noch " + left[0] + " s · " + BORROW_MINUTES + " Min borgen");
            left[0] -= 1;
            overlayHandler.postDelayed(tick[0], 1000L);
        };
        tick[0].run();
    }

    /* ----------------------------------------------------------- math game */

    /** A round with minutes, from the "Zeit zurückholen" screen. */
    private void showMathOverlay(Group group) {
        startMathRound(group, 0, null);
    }

    /**
     * Countdown and tasks in one window: the overlay is built once, so the
     * keyboard stays when 3-2-1 becomes the first task. `gateTasks > 0` is
     * the gate way (no minutes, five tasks); 0 is the credit round.
     */
    private void startMathRound(final Group group, final int gateTasks, final String foreground) {
        removeOverlay();
        final boolean gate = gateTasks > 0;
        if (gate) setGateStep("math");

        final int per = Math.max(1, prefs.getInt("mathPerCorrect", 8));
        final int cap = Math.max(0, prefs.getInt("mathMaxMinutes", 15));
        final int length = Math.max(30, prefs.getInt("mathSeconds", 120));
        final long endAt = System.currentTimeMillis() + length * 1000L;
        final int[] right = {0};
        final int[] minutes = {0};

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.setVisibility(View.INVISIBLE);
        content.addView(text("Kopfrechnen", 13, c(C_MUTED), false));

        final TextView timer = text(gate ? "1 / " + gateTasks : String.valueOf(length), 32,
                c(C_INK), true);
        content.addView(timer);
        final TextView score = text("0 richtig", 14, c(C_MUTED), false);
        content.addView(score);
        final TextView task = text("", 52, Color.WHITE, true);
        task.setPadding(0, dp(18), 0, dp(14));
        content.addView(task);

        // The answer is a plain TextView, not an EditText: this overlay stays
        // NOT focusable and never asks for the system keyboard. Every digit
        // comes from the in-overlay pad right below it.
        final StringBuilder typed = new StringBuilder();
        final TextView answerView = text("", 30, c(C_INK), true);
        answerView.setGravity(Gravity.CENTER);
        GradientDrawable answerShape = new GradientDrawable();
        answerShape.setCornerRadius(dp(14));
        answerShape.setColor(c(C_SURFACE_2));
        answerView.setBackground(answerShape);
        content.addView(answerView, new LinearLayout.LayoutParams(dp(230), dp(56)));

        final Runnable[] next = new Runnable[1];
        final Runnable[] submit = new Runnable[1];
        final Runnable paint = () -> answerView.setText(typed.toString());
        final Runnable onKey = () -> {
            paint.run();
            Object answerNow = task.getTag();
            // Auto-submit as soon as the typed answer has the answer's length.
            if (answerNow != null && typed.length() >= answerNow.toString().length()) submit[0].run();
        };
        content.addView(numberPad(typed, onKey, () -> submit[0].run()));

        TextView quit = text("Aufhören", 13, c(C_INK_2), false);
        quit.setPadding(0, dp(16), 0, 0);
        quit.setOnClickListener(v -> {
            if (gate) {
                showGateOverlay(group, accountLeft(), foreground);
            } else {
                finishMathRound(group, right[0], minutes[0]);
            }
        });
        content.addView(quit, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // 120 sp in the middle; the window is the same one the tasks use.
        final TextView count = text("3", 120, c(C_INK), true);
        FrameLayout.LayoutParams countParams = new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
                Gravity.CENTER);
        root.addView(count, countParams);
        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "math", group == null ? null : group.id);

        next[0] = () -> {
            String[] item = mathTask();
            task.setText(item[0]);
            task.setTag(item[1]);
            typed.setLength(0);
            paint.run();
            if (gate) timer.setText(Math.min(gateTasks, right[0] + 1) + " / " + gateTasks);
        };

        submit[0] = () -> {
            if (!"math".equals(overlayKind)) return;
            Object answer = task.getTag();
            if (answer == null) return;
            String value = typed.toString().trim();
            if (value.isEmpty()) return;
            if (pendingCheck != null) handler.removeCallbacks(pendingCheck);
            if (value.equals(answer.toString())) {
                vibrate(25);
                right[0] += 1;
                score.setText(gate ? right[0] + " geschafft" : right[0] + " richtig");
                if (gate) {
                    if (right[0] >= gateTasks) {
                        gatePassed(group, "Rechnen", foreground);
                        return;
                    }
                } else if (right[0] % per == 0 && awardMathMinute(cap)) {
                    minutes[0] += 1;
                }
                next[0].run();
                return;
            }
            shake(answerView);
            vibrate(110);
            if (prefs.getBoolean("mathRepeatWrong", false)) {
                // The same task stays; only the answer is cleared.
                typed.setLength(0);
                paint.run();
            } else {
                next[0].run();
            }
        };

        if (!gate) {
            final Runnable[] tick = new Runnable[1];
            tick[0] = () -> {
                if (!"math".equals(overlayKind)) return;
                long left = Math.max(0, endAt - System.currentTimeMillis());
                timer.setText(String.valueOf((left + 999) / 1000));
                if (left <= 0) {
                    finishMathRound(group, right[0], minutes[0]);
                    return;
                }
                overlayHandler.postDelayed(tick[0], 500L);
            };
            tick[0].run();
        }

        final int[] left = {3};
        final Runnable[] tick = new Runnable[1];
        tick[0] = () -> {
            if (!"math".equals(overlayKind)) return;
            if (left[0] > 0) {
                count.setText(String.valueOf(left[0]));
                popIn(count);
                vibrate(60);
                left[0] -= 1;
                overlayHandler.postDelayed(tick[0], 800L);
                return;
            }
            count.setText("Los");
            popIn(count);
            vibrate(90);
            overlayHandler.postDelayed(() -> {
                if (!"math".equals(overlayKind)) return;
                count.setVisibility(View.GONE);
                content.setVisibility(View.VISIBLE);
                next[0].run();
            }, 450L);
        };
        tick[0].run();
    }

    /**
     * One task, mixed from the kinds that are switched on, in the chosen
     * difficulty. Mirrors `makeTask` in src/lib/math.ts: no negative result,
     * no division by zero, every division is whole.
     */
    private String[] mathTask() {
        String[] kinds = {"plus", "minus", "times", "divide"};
        try {
            JSONArray raw = new JSONArray(prefs.getString("mathKinds", "[]"));
            List<String> chosen = new ArrayList<>();
            for (int index = 0; index < raw.length(); index++) {
                String kind = raw.optString(index, "");
                if (kind.equals("plus") || kind.equals("minus") || kind.equals("times") || kind.equals("divide")) {
                    chosen.add(kind);
                }
            }
            if (!chosen.isEmpty()) kinds = chosen.toArray(new String[0]);
        } catch (Exception ignored) {
            // the four default kinds are fine
        }
        String difficulty = prefs.getString("mathDifficulty", "normal");
        int sum = "easy".equals(difficulty) ? 50 : "hard".equals(difficulty) ? 500 : 100;
        int factor = "easy".equals(difficulty) ? 10 : "hard".equals(difficulty) ? 20 : 12;
        java.util.Random rng = new java.util.Random();
        String kind = kinds[rng.nextInt(kinds.length)];
        if ("times".equals(kind)) {
            int a = 1 + rng.nextInt(factor);
            int b = 1 + rng.nextInt(factor);
            return new String[]{a + " × " + b, String.valueOf(a * b)};
        }
        if ("divide".equals(kind)) {
            int divisor = 2 + rng.nextInt(Math.max(2, factor - 1));
            int quotient = 1 + rng.nextInt(factor);
            return new String[]{(divisor * quotient) + " ÷ " + divisor, String.valueOf(quotient)};
        }
        int a = 1 + rng.nextInt(Math.max(2, sum - 1));
        if ("minus".equals(kind)) {
            int b = 1 + rng.nextInt(sum);
            int big = Math.max(a, b);
            int small = Math.min(a, b);
            return new String[]{big + " − " + small, String.valueOf(big - small)};
        }
        // The sum itself stays inside the range, not just each number.
        int b = 1 + rng.nextInt(Math.max(1, sum - a));
        return new String[]{a + " + " + b, String.valueOf(a + b)};
    }

    /** One minute for the maths game, never above the daily cap. */
    private boolean awardMathMinute(int cap) {
        int used = Math.max(0, prefs.getInt("mathCredit", 0));
        if (used >= Math.max(0, cap)) return false;
        prefs.edit()
                .putInt("mathCredit", used + 1)
                .putInt("freeCredit", Math.max(0, prefs.getInt("freeCredit", 0)) + 1)
                .apply();
        recordAlternative("math", 1);
        overlayDirty = true;
        return true;
    }

    /** The system's "remove animations" switch, honoured by every overlay. */
    private boolean animationsOff() {
        try {
            float scale = Settings.Global.getFloat(
                    getContentResolver(), Settings.Global.ANIMATOR_DURATION_SCALE, 1f);
            return scale == 0f;
        } catch (Exception error) {
            return false;
        }
    }

    /** Zoom from 1.4 to 1.0 in 200 ms, as the start gates do. */
    private void popIn(View view) {
        if (animationsOff()) {
            view.setScaleX(1f);
            view.setScaleY(1f);
            view.setAlpha(1f);
            return;
        }
        view.setScaleX(1.4f);
        view.setScaleY(1.4f);
        view.setAlpha(0f);
        view.animate()
                .scaleX(1f)
                .scaleY(1f)
                .alpha(1f)
                .setDuration(200L)
                .setInterpolator(new DecelerateInterpolator())
                .start();
    }

    private void finishMathRound(final Group group, int correct, int minutes) {
        removeOverlay();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Zeit um", 13, c(C_MUTED), false));
        content.addView(text(correct + " richtig", 42, Color.WHITE, true));
        content.addView(text(minutes > 0 ? "+" + minutes + " Min" : "keine Minuten", 22,
                c(C_ACCENT), true));

        addFullAltButton(content, "Noch eine Runde", () -> showMathOverlay(group));
        TextView done = text("Weiter", 14, c(C_INK_2), false);
        done.setPadding(0, dp(18), 0, dp(4));
        done.setOnClickListener(v -> {
            removeOverlay();
            lastPauseAt = System.currentTimeMillis();
            refresh(this);
        });
        content.addView(done, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group == null ? null : group.id);
    }

    /** The "bored" answer: things to do instead of scrolling. */
    private void showAlternativeOverlay(Group group) {
        removeOverlay();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));

        content.addView(text("Zeit zurückholen", 28, Color.WHITE, true));
        TextView sub = text("Jeder Weg gibt dir Minuten. „Doch nicht“ ist immer da.", 14,
                c(C_MUTED), false);
        sub.setPadding(0, dp(10), 0, dp(8));
        content.addView(sub);

        addFullAltButton(content, "📚 Vietnamesisch · 3 Karten", () -> showVocabOverlay(group));
        int seconds = Math.max(30, prefs.getInt("mathSeconds", 120));
        addFullAltButton(content, "🧮 Kopfrechnen · " + Math.max(1, seconds / 60) + " Min",
                () -> showMathOverlay(group));
        if (mailReady()) {
            addFullAltButton(content, "E-Mails aufräumen · " + mailCount() + " Mails · je 20 s",
                    () -> showMailFlow(group, null, true));
        }
        if (prefs.getBoolean("planWay", true)) {
            addPlanButton(content, group);
        }
        addFullAltButton(content, "💪 Trainieren", () -> {
            requestTab(this, "train");
            openApp();
        });

        int maxDebt = Math.max(0, prefs.getInt("maxDebt", 90));
        int borrowed = Math.max(0, prefs.getInt("borrowTotal", 0));
        boolean canBorrow = borrowed + BORROW_MINUTES <= maxDebt;
        final Button borrowButton = outlineButton(
                canBorrow ? "⏳ " + BORROW_MINUTES + " Min borgen" : "Schuldenlimit erreicht",
                canBorrow ? c(C_INFO) : c(C_DISABLED));
        borrowButton.setTextSize(15);
        borrowButton.setEnabled(canBorrow);
        borrowButton.setAlpha(canBorrow ? 1f : 0.5f);
        borrowButton.setOnClickListener(v -> borrowWithWait(borrowButton, group));
        LinearLayout.LayoutParams borrowParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(52));
        borrowParams.topMargin = dp(10);
        content.addView(borrowButton, borrowParams);

        TextView debt = text(canBorrow
                        ? "Heute schon " + borrowed + " von " + maxDebt + " Min geborgt."
                        : "Du hast heute schon " + borrowed + " Minuten geborgt.",
                12, c(C_MUTED), false);
        debt.setPadding(0, dp(6), 0, 0);
        content.addView(debt);

        TextView air = text("💧 Atmen", 13, c(C_INK_2), false);
        air.setPadding(0, dp(14), 0, dp(2));
        air.setOnClickListener(v -> awardAlternative(0, "breath", group));
        content.addView(air, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        TextView back = text("Doch nicht", 14, c(C_INK_2), false);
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
        if (prefs.getBoolean("learnVocabAlt", false)) {
            // No due words is a message, not a reason to close the card.
            if (learnVocabItems().isEmpty()) {
                showVocabEmpty(group);
                return;
            }
            showLearnVocabStep(group, 0, 0);
            return;
        }
        removeOverlay();

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("5 Vokabeln", 28, Color.WHITE, true));

        for (String word : vocabWords()) {
            TextView line = text(word, 24, c(C_INK), true);
            line.setPadding(0, dp(6), 0, dp(6));
            content.addView(line);
        }

        TextView hint = text("Sag jedes Wort einmal laut. Dann bist du fertig.", 13,
                c(C_MUTED), false);
        hint.setPadding(0, dp(12), 0, dp(4));
        content.addView(hint);

        int bonus = Math.max(0, prefs.getInt("altBonus", 2));
        Button done = button(bonus > 0 ? "Gelernt · +" + bonus + " Min" : "Gelernt",
                c(C_ACCENT), c(C_ON_ACCENT));
        done.setTextSize(18);
        done.setOnClickListener(v -> awardAlternative(bonus, "vocab", group));
        LinearLayout.LayoutParams doneParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        doneParams.topMargin = dp(24);
        content.addView(done, doneParams);

        TextView back = text("Zurück zum Sperrbild", 14, c(C_INK_2), false);
        back.setPadding(0, dp(16), 0, dp(6));
        back.setOnClickListener(v -> returnToBlock(group));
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
                if (!vi.isEmpty() && !deutsch.isEmpty()) items.add(new String[]{row.optString("id", ""), vi, deutsch});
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
            showVocabEmpty(group);
            return;
        }
        int spot = Math.max(0, Math.min(index, items.size() - 1));
        String[] item = items.get(spot);
        final String itemId = item[0];
        final String viText = item[1];
        final String meaning = item[2];

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Vietnamesisch · " + (spot + 1) + "/" + items.size(), 13,
                c(C_MUTED), false));
        content.addView(text("Was heißt das?", 26, Color.WHITE, true));
        TextView word = text(viText, 32, c(C_INK), true);
        word.setPadding(0, dp(14), 0, dp(10));
        content.addView(word);

        // The overlay cannot open the microphone. Speaking is checked in the
        // Learn tab, so this is the one path that hands the task over.
        TextView speakLink = text("🎙 Nachsprechen in der App", 13, c(C_INK_2), false);
        speakLink.setPadding(0, 0, 0, dp(4));
        speakLink.setOnClickListener(v -> {
            requestTab(this, "learn");
            openApp();
        });
        content.addView(speakLink, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        // Four choices: the right meaning and three from the course pool.
        List<String> options = new ArrayList<>();
        options.add(meaning);
        for (String other : learnOptions()) {
            if (options.size() >= 4) break;
            if (!other.equals(meaning) && !options.contains(other)) options.add(other);
        }
        for (String[] other : items) {
            if (options.size() >= 4) break;
            if (!other[2].equals(meaning) && !options.contains(other[2])) options.add(other[2]);
        }
        Collections.shuffle(options);

        for (String option : options) {
            Button choice = outlineButton(option, c(C_INFO));
            choice.setTextSize(16);
            final boolean right = option.equals(meaning);
            final int nextCorrect = correct + (right ? 1 : 0);
            choice.setOnClickListener(v -> {
                // The answer goes back to the app, which owns the Leitner boxes.
                queueLearnAnswer(itemId, right);
                if (right) {
                    speak(viText);
                } else {
                    Toast.makeText(this, "Richtig wäre: " + meaning, Toast.LENGTH_SHORT).show();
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

        TextView back = text("Zurück zum Sperrbild", 14, c(C_INK_2), false);
        back.setPadding(0, dp(16), 0, dp(6));
        back.setOnClickListener(v -> returnToBlock(group));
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
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Fast", 28, Color.WHITE, true));
        content.addView(text("Die Wörter kommen morgen wieder. Gutschrift gibt es nur, wenn alle drei sitzen.",
                14, c(C_MUTED), false));

        Button done = button("Weiter ohne Gutschrift", c(C_ACCENT), c(C_ON_ACCENT));
        done.setTextSize(17);
        done.setOnClickListener(v -> awardAlternative(0, "vocab", group));
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(56));
        params.topMargin = dp(22);
        content.addView(done, params);

        TextView retry = text("Noch einmal", 14, c(C_INK_2), false);
        retry.setPadding(0, dp(16), 0, dp(6));
        retry.setOnClickListener(v -> showLearnVocabStep(group, 0, 0));
        content.addView(retry);

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group.id);
    }

    /**
     * Nothing due: say so and stay. Closing here would look like the card
     * broke, which is exactly what the old code did.
     */
    private void showVocabEmpty(Group group) {
        removeOverlay();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Gerade keine Vokabeln fällig", 24, Color.WHITE, true));
        TextView note = text("Morgen sind wieder drei Wörter dran. Bis dahin: atmen oder zurück.",
                14, c(C_MUTED), false);
        note.setPadding(0, dp(10), 0, dp(20));
        content.addView(note);
        addFullAltButton(content, "💧 Atmen", () -> awardAlternative(0, "breath", group));
        TextView back = text("Zurück zum Sperrbild", 14, c(C_INK_2), false);
        back.setPadding(0, dp(20), 0, dp(6));
        back.setOnClickListener(v -> returnToBlock(group));
        content.addView(back, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group == null ? "" : group.id);
    }

    /** Back to the lock screen the card came from, not to the home screen. */
    private void returnToBlock(Group group) {
        if (lastBlockGroup == null) {
            // The card was reached through "Langeweile", not through the lock.
            if (group != null) showAlternativeOverlay(group);
            else removeOverlay();
            return;
        }
        // Forget what is on screen, so the lock is built again instead of
        // being skipped as "already there".
        overlayKind = null;
        overlayReason = null;
        overlayGroupId = null;
        showBlockOverlay(lastBlockGroup, lastBlockUsed, lastBlockAllowed, lastBlockForeground, lastBlockReason);
    }

    /** German meanings for the wrong choices, sent by the app. */
    private List<String> learnOptions() {
        List<String> meanings = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(prefs.getString("learnOptions", "[]"));
            for (int index = 0; index < array.length() && meanings.size() < 12; index++) {
                String meaning = array.optString(index, "").trim();
                if (!meaning.isEmpty() && !meanings.contains(meaning)) meanings.add(meaning);
            }
        } catch (Exception ignored) {
            // no pool, the other due words still fill the choices
        }
        return meanings;
    }

    /** One answer from the lock screen, waiting for the app to grade it. */
    private void queueLearnAnswer(String id, boolean correct) {
        if (id == null || id.isEmpty()) return;
        try {
            JSONArray array;
            try {
                array = new JSONArray(prefs.getString("learnAnswers", "[]"));
            } catch (Exception error) {
                array = new JSONArray();
            }
            JSONObject row = new JSONObject();
            row.put("id", id);
            row.put("correct", correct);
            array.put(row);
            JSONArray trimmed = new JSONArray();
            int start = Math.max(0, array.length() - 200);
            for (int index = start; index < array.length(); index++) trimmed.put(array.opt(index));
            prefs.edit().putString("learnAnswers", trimmed.toString()).apply();
        } catch (Exception ignored) {
            // one lost answer is better than a broken card
        }
    }

    /**
     * The word after a right answer. A phone without a Vietnamese voice stays
     * silent; nothing is thrown, nothing blocks the card.
     */
    private void speak(String text) {
        if (text == null || text.isEmpty()) return;
        try {
            if (tts == null) {
                tts = new TextToSpeech(this, status -> {
                    if (status != TextToSpeech.SUCCESS) {
                        stopTts();
                        return;
                    }
                    try {
                        int ready = tts.setLanguage(new java.util.Locale("vi", "VN"));
                        ttsReady = ready != TextToSpeech.LANG_MISSING_DATA
                                && ready != TextToSpeech.LANG_NOT_SUPPORTED;
                    } catch (Exception error) {
                        ttsReady = false;
                    }
                });
                return;
            }
            if (!ttsReady) return;
            float rate = Math.max(0.6f, Math.min(1f, prefs.getInt("learnTtsRate", 80) / 100f));
            tts.setSpeechRate(rate);
            tts.speak(text, TextToSpeech.QUEUE_FLUSH, null, "learn-vocab");
        } catch (Exception error) {
            stopTts();
        }
    }

    private void stopTts() {
        ttsReady = false;
        TextToSpeech engine = tts;
        tts = null;
        if (engine == null) return;
        try {
            engine.stop();
            engine.shutdown();
        } catch (Exception ignored) {
            // already gone
        }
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

    /* ----------------------------------------------------------- daily plan */

    /** One open Daily Plan task from the cached plan. */
    private static final class PlanTask {
        final String id;
        final String text;
        /** "block" for a page to-do, "page" for a database task row, "habit" for a habit tracker row. */
        final String mode;
        final String doneProp;
        final String doneType;
        /** Habit mode: records database and its relation and date columns. */
        final String recordDb;
        final String relationProp;
        final String dateProp;
        /** Own minutes for this task; -1 means the global planBonus setting. */
        final int bonus;

        PlanTask(String id, String text, String mode, String doneProp, String doneType,
                 String recordDb, String relationProp, String dateProp, int bonus) {
            this.id = id;
            this.text = text;
            this.mode = mode;
            this.doneProp = doneProp;
            this.doneType = doneType;
            this.recordDb = recordDb;
            this.relationProp = relationProp;
            this.dateProp = dateProp;
            this.bonus = Math.max(-1, Math.min(30, bonus));
        }
    }

    private List<PlanTask> planTasks() {
        List<PlanTask> tasks = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(prefs.getString("planTasks", "[]"));
            for (int index = 0; index < array.length(); index++) {
                JSONObject item = array.optJSONObject(index);
                if (item == null) continue;
                String id = item.optString("id", "").trim();
                if (id.isEmpty()) continue;
                String rawMode = item.optString("mode", "block");
                String mode = "habit".equals(rawMode) ? "habit" : ("page".equals(rawMode) ? "page" : "block");
                tasks.add(new PlanTask(
                        id,
                        item.optString("text", "Aufgabe"),
                        mode,
                        item.optString("doneProp", ""),
                        "status".equals(item.optString("doneType", "checkbox")) ? "status" : "checkbox",
                        item.optString("recordDb", ""),
                        item.optString("relationProp", ""),
                        item.optString("dateProp", ""),
                        item.has("bonus") ? item.optInt("bonus", -1) : -1));
            }
        } catch (Exception ignored) {
            // a broken cache means no tasks, never a crash
        }
        return tasks;
    }

    /** Minutes one task pays: its own value, else the global setting. */
    private int planTaskBonus(PlanTask task) {
        if (task != null && task.bonus >= 0) return Math.max(0, Math.min(30, task.bonus));
        return Math.max(0, Math.min(15, prefs.getInt("planBonus", PlanCredit.BONUS_DEFAULT)));
    }

    private String planTasksJsonWithout(String doneId) {
        JSONArray keep = new JSONArray();
        for (PlanTask task : planTasks()) {
            if (task.id.equals(doneId)) continue;
            try {
                keep.put(new JSONObject()
                        .put("id", task.id)
                        .put("text", task.text)
                        .put("mode", task.mode)
                        .put("doneProp", task.doneProp)
                        .put("doneType", task.doneType)
                        .put("recordDb", task.recordDb)
                        .put("relationProp", task.relationProp)
                        .put("dateProp", task.dateProp)
                        .put("bonus", task.bonus));
            } catch (Exception ignored) {
                // skip one unreadable task
            }
        }
        return keep.toString();
    }

    /** True when Android reports a usable internet connection right now. */
    private boolean isOnline() {
        try {
            ConnectivityManager manager = (ConnectivityManager) getSystemService(Context.CONNECTIVITY_SERVICE);
            if (manager == null) return true;
            Network network = manager.getActiveNetwork();
            if (network == null) return false;
            NetworkCapabilities caps = manager.getNetworkCapabilities(network);
            return caps != null && caps.hasCapability(NetworkCapabilities.NET_CAPABILITY_INTERNET);
        } catch (Exception error) {
            return true;
        }
    }

    /**
     * "Aufgabe aus Notion erledigen" on the "Zeit zurückholen" screen.
     * Disabled with a short reason when offline, without token or without
     * open tasks. Never credits minutes for only opening the Notion app.
     */
    private void addPlanButton(LinearLayout content, final Group group) {
        List<PlanTask> open = planTasks();
        boolean online = isOnline();
        boolean hasToken = !prefs.getString("notionToken", "").trim().isEmpty();
        final boolean ready = online && hasToken && !open.isEmpty();
        Button plan = outlineButton("🗒️ Aufgabe aus Notion erledigen", c(C_INFO));
        plan.setTextSize(15);
        plan.setEnabled(ready);
        plan.setAlpha(ready ? 1f : 0.5f);
        if (ready) plan.setOnClickListener(v -> showPlanTasksOverlay(group));
        LinearLayout.LayoutParams planParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(52));
        planParams.topMargin = dp(10);
        content.addView(plan, planParams);
        if (!ready) {
            String why = !online
                    ? "Offline – Notion-Aufgaben brauchen Internet."
                    : (!hasToken ? "Kein Notion-Token eingetragen." : "Keine offenen Notion-Aufgaben.");
            TextView reason = text(why, 12, c(C_MUTED), false);
            reason.setPadding(0, dp(6), 0, 0);
            content.addView(reason, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
        }
    }

    /** Lists the cached open Notion tasks; a tap writes the tick to Notion. */
    private void showPlanTasksOverlay(final Group group) {
        removeOverlay();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Aufgabe aus Notion", 24, Color.WHITE, true));
        TextView sub = text("Tippe eine Aufgabe an. Minuten gibt es erst, wenn Notion sie bestätigt.", 13,
                c(C_MUTED), false);
        sub.setPadding(0, dp(8), 0, dp(8));
        content.addView(sub);

        List<PlanTask> open = planTasks();
        int shown = 0;
        for (final PlanTask task : open) {
            if (shown >= 8) break;
            String name = task.text.length() > 44 ? task.text.substring(0, 43) + "…" : task.text;
            String label = name + " · " + planTaskBonus(task) + " Min";
            Button item = outlineButton(label, c(C_INFO));
            item.setTextSize(14);
            item.setAllCaps(false);
            item.setOnClickListener(v -> confirmPlanTask(group, task));
            LinearLayout.LayoutParams itemParams = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(50));
            itemParams.topMargin = dp(8);
            content.addView(item, itemParams);
            shown += 1;
        }

        TextView back = text("Zurück", 14, c(C_INK_2), false);
        back.setPadding(0, dp(16), 0, dp(6));
        back.setOnClickListener(v -> showAlternativeOverlay(group));
        content.addView(back, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group == null ? null : group.id);
    }

    /** Writes the tick to Notion off the main thread; credits only on 2xx. */
    private void confirmPlanTask(final Group group, final PlanTask task) {
        removeOverlay();
        showPlanMessage("Wird gespeichert …", "Notion wird gefragt. Bitte kurz warten.", "", null);
        final String token = prefs.getString("notionToken", "").trim();
        new Thread(() -> {
            String failure = null;
            try {
                NotionClient.tick(token, task.id, task.mode, task.doneProp, task.doneType,
                        task.recordDb, task.relationProp, task.dateProp);
            } catch (NotionClient.Error error) {
                failure = error.getMessage();
            } catch (Exception error) {
                failure = "Keine Verbindung zu Notion.";
            }
            final String message = failure;
            ui(() -> {
                if (message != null) {
                    showPlanMessage("Nicht bestätigt", message + " Keine Minuten gutgeschrieben.",
                            "Zurück", () -> showPlanTasksOverlay(group));
                    return;
                }
                int bonus = planTaskBonus(task);
                int cap = Math.max(0, Math.min(60, prefs.getInt("planMaxMinutes", PlanCredit.MAX_MINUTES_PER_DAY_DEFAULT)));
                String today = dayKey();
                int already = 0;
                List<String> paid = new ArrayList<>();
                if (today.equals(prefs.getString("planPaidDay", ""))) {
                    already = Math.max(0, prefs.getInt("planCreditToday", 0));
                    try {
                        JSONArray array = new JSONArray(prefs.getString("planPaidIds", "[]"));
                        for (int index = 0; index < array.length(); index++) {
                            String id = array.optString(index, "");
                            if (!id.isEmpty()) paid.add(id);
                        }
                    } catch (Exception ignored) {
                        paid.clear();
                    }
                }
                PlanCredit.Result plan = PlanCredit.plan(task.id, paid, already, bonus, cap);
                int give = plan.minutes;
                int paidDebt = 0;
                SharedPreferences.Editor editor = prefs.edit()
                        .putString("planTasks", planTasksJsonWithout(task.id))
                        .putString("planPaidDay", today)
                        .putInt("planCreditToday", already + give)
                        .putString("planPaidIds", new JSONArray(plan.paidIds).toString());
                if (give > 0) {
                    int debtBefore = debtLeft();
                    editor.putInt("freeCredit", Math.max(0, prefs.getInt("freeCredit", 0)) + give);
                    editor.apply();
                    paidDebt = Math.max(0, debtBefore - debtLeft());
                    recordAlternative("plan", give);
                } else {
                    editor.apply();
                }
                overlayDirty = true;
                String headline = give > 0 ? "+" + give + " Min" : "Erledigt";
                String line;
                if (give > 0) {
                    line = paidDebt > 0
                            ? "Notion hat bestätigt · davon " + paidDebt + " Min für Schulden."
                            : "Notion hat das Abhaken bestätigt.";
                } else {
                    line = "Tageslimit erreicht. Heute gibt es keine weiteren Minuten dafür.";
                }
                showPlanMessage(headline, line, "Weiter", () -> {
                    removeOverlay();
                    lastPauseAt = System.currentTimeMillis();
                    refresh(this);
                    if (group != null && !planTasks().isEmpty()) showAlternativeOverlay(group);
                });
            });
        }, "notion-plan-tick").start();
    }

    /** One calm card for the Daily Plan result with a single button. */
    private void showPlanMessage(String title, String line, String buttonLabel, final Runnable action) {
        removeOverlay();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Aufgabe aus Notion", 13, c(C_MUTED), false));
        content.addView(text(title, 34, Color.WHITE, true));
        TextView detail = text(line, 15, c(C_INK_2), false);
        detail.setPadding(0, dp(10), 0, dp(10));
        content.addView(detail);
        if (buttonLabel != null && !buttonLabel.isEmpty() && action != null) {
            Button next = button(buttonLabel, c(C_ACCENT), c(C_ON_ACCENT));
            next.setTextSize(17);
            next.setOnClickListener(v -> action.run());
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(56));
            params.topMargin = dp(20);
            content.addView(next, params);
        }
        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", lastBlockGroup == null ? null : lastBlockGroup.id);
    }

    /** A finished alternative credits its minutes and sends you home. */
    private void awardAlternative(int minutes, String kind, Group group) {
        int bonus = Math.max(0, minutes);
        int debtBefore = debtLeft();
        if (bonus > 0) {
            prefs.edit().putInt("freeCredit", Math.max(0, prefs.getInt("freeCredit", 0)) + bonus).apply();
        }
        int paid = Math.max(0, debtBefore - debtLeft());
        recordAlternative(kind, bonus);
        removeOverlay();
        // Say where the minutes went: debt first, then free time.
        String message;
        if (bonus <= 0) message = "Gut gemacht.";
        else if (paid > 0) message = bonus + " Min gutgeschrieben, davon " + paid + " für Schulden.";
        else message = bonus + " Min gutgeschrieben, nichts für Schulden.";
        Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
        overlayDirty = true;
        if (group != null) exitToHome(group);
        refresh(this);
    }

    private void recordAlternative(String kind, int minutes) {
        recordAlternative(prefs, kind, minutes);
    }

    private static void recordAlternative(SharedPreferences store, String kind, int minutes) {
        try {
            JSONObject all = statsAll(store);
            JSONObject day = statsDay(all, dayKey());
            day.put("alt", Math.max(0, day.optInt("alt", 0)) + 1);
            if (minutes > 0) {
                day.put("altMinutes", Math.max(0, day.optInt("altMinutes", 0)) + minutes);
            }
            store.edit().putString("stats", all.toString()).apply();
        } catch (Exception ignored) {
            // an alternative without a statistic still helped
        }
    }

    /** True when the choice comes right after the breathing pause. */
    private boolean askTaskAfterBreath() {
        String choice = prefs.getString("afterBreath", "auto");
        if ("direct".equals(choice)) return false;
        if ("task".equals(choice)) return true;
        return prefs.getInt("dayLeft", 0) < 10;
    }

    /**
     * The breathing pause during use. Inhale and exhale, the seconds run down,
     * and "Weiterschauen" only works when it is over. It raises the shared
     * stage, so the next pause is one step longer. "Ich hör auf" keeps the
     * stage as it is.
     */
    private void showBreathOverlay(final Group group) {
        removeOverlay();
        pauseVideoOnce();

        final int[] plan = breathPlan(prefs, "breath");
        final int stage = plan[0];
        final int hold = plan[1];

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));

        content.addView(text("Pause " + (stage + 1) + ": " + hold + " s", 12,
                c(C_MUTED), false));

        final BreathParts parts = addBreath(content, hold);

        final LinearLayout actions = new LinearLayout(this);
        actions.setOrientation(LinearLayout.VERTICAL);
        actions.setVisibility(View.INVISIBLE);

        Button stop = button("Ich hör auf", c(C_ACCENT), c(C_ON_ACCENT));
        stop.setTextSize(18);
        stop.setOnClickListener(v -> {
            rememberBreath(stage);
            removeOverlay();
            exitToHome(null);
        });
        LinearLayout.LayoutParams stopParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        stopParams.topMargin = dp(30);
        actions.addView(stop, stopParams);

        TextView keep = text("Weiterschauen", 14, c(C_INK_2), false);
        keep.setPadding(0, dp(20), 0, dp(6));
        keep.setOnClickListener(v -> {
            raiseBreathStage(stage);
            // After the breath, the choice can come first. On "auto" it does
            // when less than ten minutes are left.
            if (askTaskAfterBreath()) {
                showAlternativeOverlay(group);
                return;
            }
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
        startBreath(parts, hold);

        // The buttons come only when the breath is over.
        overlayHandler.postDelayed(() -> {
            if (!"breath".equals(overlayKind)) return;
            // After the breath, the choice can come first. On "auto" it does
            // when less than ten minutes are left.
            if (askTaskAfterBreath()) {
                showAlternativeOverlay(group);
                return;
            }
            parts.count.setVisibility(View.GONE);
            parts.title.setText("Und?");
            parts.sub.setText("Willst du wirklich weiterschauen?");
            actions.setVisibility(View.VISIBLE);
        }, hold * 1000L);
    }

    /** The parts of one breathing circle, shared by both pause kinds. */
    private static final class BreathParts {
        View circle;
        TextView count;
        TextView title;
        TextView sub;
    }

    /** Circle, phase text and countdown in one block. */
    private BreathParts addBreath(LinearLayout content, int seconds) {
        BreathParts parts = new BreathParts();
        FrameLayout wrap = new FrameLayout(this);
        View circle = new View(this);
        GradientDrawable ring = new GradientDrawable();
        ring.setShape(GradientDrawable.OVAL);
        ring.setColor(c(C_INFO_SOFT));
        ring.setStroke(dp(2), c(C_INFO));
        circle.setBackground(ring);
        circle.setScaleX(0.8f);
        circle.setScaleY(0.8f);
        wrap.addView(circle, new FrameLayout.LayoutParams(dp(150), dp(150), Gravity.CENTER));

        TextView count = text(String.valueOf(seconds), 40, c(C_INFO), true);
        wrap.addView(count, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT,
                Gravity.CENTER));
        content.addView(wrap, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(200)));

        TextView title = text("Einatmen", 30, Color.WHITE, true);
        title.setPadding(0, dp(8), 0, dp(8));
        content.addView(title);

        TextView sub = text("Vier Sekunden ein, sechs Sekunden aus.", 15,
                c(C_MUTED), false);
        content.addView(sub);

        parts.circle = circle;
        parts.count = count;
        parts.title = title;
        parts.sub = sub;
        return parts;
    }

    /**
     * One clock for the whole pause. The seconds come from the start time, so
     * a late callback or a redraw cannot stall or restart the countdown, and
     * the text switches with the circle: in for four seconds, out for six.
     */
    private void startBreath(final BreathParts parts, final int seconds) {
        breathStartedAt = System.currentTimeMillis();
        breathPhaseShown = "";
        final long started = breathStartedAt;
        final Runnable[] tick = new Runnable[1];
        tick[0] = () -> {
            if (overlay == null) return;
            int elapsed = (int) ((System.currentTimeMillis() - started) / 1000L);
            int left = Math.max(0, seconds - elapsed);
            parts.count.setText(String.valueOf(left));
            boolean inhale = (elapsed % BREATH_CYCLE_SECONDS) < BREATH_INHALE_SECONDS;
            String phase = inhale ? "in" : "out";
            if (!phase.equals(breathPhaseShown)) {
                breathPhaseShown = phase;
                parts.title.setText(inhale ? "Einatmen" : "Ausatmen");
                parts.sub.setText(inhale
                        ? "Vier Sekunden, langsam durch die Nase."
                        : "Sechs Sekunden, langsam aus dem Mund.");
                parts.circle.animate()
                        .scaleX(inhale ? 1.4f : 0.8f)
                        .scaleY(inhale ? 1.4f : 0.8f)
                        .setDuration((inhale
                                ? BREATH_INHALE_SECONDS
                                : BREATH_CYCLE_SECONDS - BREATH_INHALE_SECONDS) * 1000L)
                        .setInterpolator(new DecelerateInterpolator())
                        .start();
            }
            if (left > 0) overlayHandler.postDelayed(tick[0], 500L);
        };
        tick[0].run();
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
        // A focusable overlay needs neither FLAG_NOT_FOCUSABLE nor
        // FLAG_ALT_FOCUSABLE_IM: both make the window no input-method target,
        // so the keyboard could never attach to the answer or reason field.
        if (!focusable) flags |= WindowManager.LayoutParams.FLAG_NOT_FOCUSABLE;
        if ("hint".equals(kind)) flags |= WindowManager.LayoutParams.FLAG_NOT_TOUCHABLE;
        WindowManager.LayoutParams params = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                type,
                flags,
                PixelFormat.TRANSLUCENT);
        params.gravity = Gravity.CENTER;
        if (focusable) {
            params.softInputMode = WindowManager.LayoutParams.SOFT_INPUT_ADJUST_RESIZE
                    | WindowManager.LayoutParams.SOFT_INPUT_STATE_ALWAYS_VISIBLE;
        }
        try {
            windowManager.addView(view, params);
            overlay = view;
            overlayOrientation = getResources().getConfiguration().orientation;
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
        // The keyboard belongs to this window; close it before the window goes.
        if (overlay != null) {
            try {
                InputMethodManager keyboard =
                        (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (keyboard != null) keyboard.hideSoftInputFromWindow(overlay.getWindowToken(), 0);
            } catch (Exception ignored) {
                // no keyboard, nothing to close
            }
        }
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

    /* --------------------------------------------------------- gate flow */
    /*
     * One flow for every visit. The table lives here and in docs/flow.md:
     *
     *   app opens, or the session runs N minutes  ->  gate card
     *        |                                            |
     *        |  night / school / empty account            |  "Doch nicht"
     *        v                                            v
     *   lock screen (no way through)                leave the app
     *        |
     *   "Bevor du <App> öffnest"
     *        |-- Tief atmen .......... breathe --+
     *        |-- 5 Rechenaufgaben .... maths   ---+--> why question --> app
     *        +-- 5 E-Mails .......... mail    ---+    (optional)
     *
     * The step is written to "gateStep" so the debug card can show it, and a
     * running step is never rebuilt by the two-second tick.
     */

    private void setGateStep(String step) {
        prefs.edit().putString("gateStep", step == null ? "" : step).apply();
    }

    /** "Ablauf: Tor → Atmen → Warum → App · jetzt: …" for the debug card. */
    static String flowLine(SharedPreferences store) {
        String step = store.getString("gateStep", "");
        String now;
        if ("breathe".equals(step)) now = "Atmen";
        else if ("math".equals(step)) now = "Rechnen";
        else if ("vocab".equals(step)) now = "Vokabeln";
        else if ("mail".equals(step)) now = "Mails";
        else if ("why".equals(step)) now = "Warum";
        else if ("done".equals(step)) now = "App";
        else now = "Tor";
        return "Ablauf: Tor → Atmen → Warum → App · jetzt: " + now;
    }

    private String accountLine(int left) {
        int rate = Math.max(1, prefs.getInt("pushupRate", 5));
        int owed = debtLeft();
        return owed > 0
                ? "Schulden: " + owed + " Min · " + repsLabel(repsFor(owed, rate))
                : "Noch " + left + " Min übrig";
    }

    /**
     * The one gate card: same screen, same order, same button positions on
     * every visit. It never grants minutes — it is only the way through.
     */
    private void showGateOverlay(Group group, int left, String foreground) {
        if ("gate".equals(overlayKind) && group.id.equals(overlayGroupId) && !overlayDirty) return;
        overlayDirty = false;
        removeOverlay();
        pauseVideoOnce();
        setGateStep("gate");

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));

        content.addView(text("Bevor du", 14, c(C_MUTED), false));
        TextView name = text(group.name, 34, Color.WHITE, true);
        name.setPadding(0, dp(4), 0, dp(6));
        content.addView(name);
        content.addView(text("öffnest", 14, c(C_MUTED), false));

        TextView rest = text(accountLine(left), 17, c(C_INK_2), false);
        rest.setPadding(0, dp(18), 0, dp(4));
        content.addView(rest);

        String why = prefs.getString("reason", "");
        if (!why.isEmpty()) {
            TextView quote = text("„" + why + "“", 15, c(C_INK_2), false);
            quote.setPadding(0, dp(10), 0, 0);
            content.addView(quote);
        }

        // Same order on every visit: Atmen, Mathe, Vietnamesisch, Mails.
        // A switched-off way is skipped; the vocabulary way stays in place as
        // "Heute erledigt" when nothing is due, so the buttons never jump.
        boolean wayBreath = prefs.getBoolean("wayBreath", true);
        boolean wayMath = prefs.getBoolean("wayMath", true);
        boolean wayVocab = prefs.getBoolean("wayVocab", true);
        boolean wayMail = prefs.getBoolean("wayMail", true);

        // Positions never change; one way only gets the small tag
        // "Heute vorgeschlagen": the way chosen least recently.
        final String suggested = suggestedWay();

        if (wayBreath) {
            int[] plan = breathPlan(prefs, "open");
            final Button breathe = button("Tief atmen · " + plan[1] + " s",
                    c(C_ACCENT), c(C_ON_ACCENT));
            breathe.setTextSize(18);
            breathe.setOnClickListener(v -> {
                noteWayUsed("breath");
                startGateBreath(group, foreground);
            });
            addWayButton(content, breathe, "breath".equals(suggested), 62, 26, c(C_ON_ACCENT));
        }

        if (wayMath) {
            final Button maths = outlineButton("5 Rechenaufgaben", c(C_INFO));
            maths.setTextSize(16);
            maths.setOnClickListener(v -> {
                noteWayUsed("math");
                showGateMath(group, foreground);
            });
            addWayButton(content, maths, "math".equals(suggested), 54, 10, c(C_INFO));
        }

        if (wayVocab) {
            boolean vocabReady = !learnVocabItems().isEmpty();
            final Button vocab = outlineButton(vocabReady ? "Vietnamesisch (3 Wörter)" : "Vietnamesisch · Heute erledigt",
                    c(C_INFO));
            vocab.setTextSize(16);
            vocab.setEnabled(vocabReady);
            vocab.setAlpha(vocabReady ? 1f : 0.4f);
            if (vocabReady) {
                vocab.setOnClickListener(v -> {
                    noteWayUsed("vocab");
                    showGateVocab(group, foreground);
                });
            }
            addWayButton(content, vocab, vocabReady && "vocab".equals(suggested), 54, 10,
                    c(C_INFO));
        }

        // The mail way exists only with a client ID and a connected account.
        if (wayMail && mailReady()) {
            final Button mail = outlineButton(mailCountLabel(), c(C_INFO));
            mail.setTextSize(16);
            mail.setOnClickListener(v -> {
                noteWayUsed("mail");
                showMailFlow(group, foreground, false);
            });
            addWayButton(content, mail, "mail".equals(suggested), 54, 10, c(C_INFO));
        }

        TextView leave = text("Doch nicht", 14, c(C_INK_2), false);
        leave.setPadding(0, dp(20), 0, dp(6));
        leave.setOnClickListener(v -> {
            lastPauseAt = System.currentTimeMillis();
            if (foreground != null) recordStat(foreground, labelOf(foreground), "resisted");
            removeOverlay();
            setGateStep("");
            exitToHome(group);
        });
        content.addView(leave, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "gate", group.id);
    }

    /** Adds a way button; the suggested one gets a small tag inside its corner. */
    private void addWayButton(LinearLayout content, View way, boolean suggested, int height, int topMargin,
                              int tagColor) {
        LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(height));
        params.topMargin = dp(topMargin);
        if (!suggested) {
            content.addView(way, params);
            return;
        }
        FrameLayout box = new FrameLayout(this);
        box.addView(way, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        TextView tag = text("Heute vorgeschlagen", 10, tagColor, true);
        tag.setPadding(0, dp(5), dp(12), 0);
        // The button below is a real Button and draws with its own elevation;
        // a higher elevation keeps the tag on top of it.
        tag.setElevation(dp(8));
        box.addView(tag, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.WRAP_CONTENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.TOP | Gravity.END));
        content.addView(box, params);
    }

    private static final String[] WAY_KEYS = {"breath", "math", "vocab", "mail"};

    /** Remembers when a way was chosen, for the "Heute vorgeschlagen" tag. */
    private void noteWayUsed(String way) {
        prefs.edit().putLong("wayUsed_" + way, System.currentTimeMillis()).apply();
    }

    /**
     * The way chosen least recently; ties follow the fixed order Atmen, Mathe,
     * Vietnamesisch, Mails. Only ways that can be chosen right now count.
     */
    private String suggestedWay() {
        boolean vocabReady = prefs.getBoolean("wayVocab", true) && !learnVocabItems().isEmpty();
        boolean mailOk = prefs.getBoolean("wayMail", true) && mailReady();
        boolean[] usable = {
                prefs.getBoolean("wayBreath", true),
                prefs.getBoolean("wayMath", true),
                vocabReady,
                mailOk
        };
        String best = null;
        long bestAt = Long.MAX_VALUE;
        for (int index = 0; index < WAY_KEYS.length; index++) {
            if (!usable[index]) continue;
            long at = prefs.getLong("wayUsed_" + WAY_KEYS[index], 0L);
            if (at < bestAt) {
                bestAt = at;
                best = WAY_KEYS[index];
            }
        }
        return best;
    }

    /** Way one: the breathing pause. "Weiter" unlocks only after the time. */
    private void startGateBreath(final Group group, final String foreground) {
        removeOverlay();
        pauseVideoOnce();
        setGateStep("breathe");

        final int[] plan = breathPlan(prefs, "open");
        final int stage = plan[0];
        final int hold = plan[1];

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Tief atmen · " + hold + " s", 13,
                c(C_MUTED), false));

        final BreathParts parts = addBreath(content, hold);

        final Button go = button("Weiter", c(C_ACCENT), c(C_ON_ACCENT));
        go.setTextSize(18);
        go.setEnabled(false);
        go.setAlpha(0.35f);
        go.setOnClickListener(v -> {
            raiseBreathStage(stage);
            showWhyOverlay(group, foreground);
        });
        LinearLayout.LayoutParams goParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        goParams.topMargin = dp(26);
        content.addView(go, goParams);

        TextView quit = text("Doch nicht", 14, c(C_INK_2), false);
        quit.setPadding(0, dp(16), 0, dp(6));
        quit.setOnClickListener(v -> {
            rememberBreath(stage);
            lastPauseAt = System.currentTimeMillis();
            removeOverlay();
            setGateStep("");
            exitToHome(group);
        });
        content.addView(quit, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "gate", group.id);
        startBreath(parts, hold);

        // The button appears when the breath is over. No timer closes the card.
        overlayHandler.postDelayed(() -> {
            if (!"gate".equals(overlayKind) || !"breathe".equals(prefs.getString("gateStep", ""))) return;
            parts.count.setVisibility(View.GONE);
            parts.title.setText("Und?");
            parts.sub.setText("Willst du wirklich weiterschauen?");
            go.setEnabled(true);
            go.animate().alpha(1f).setDuration(180L).start();
        }, hold * 1000L);
    }

    /** Way two: five mixed tasks from the same generator. No minutes here. */
    private void showGateMath(Group group, String foreground) {
        startMathRound(group, 5, foreground);
    }

    /** Way three: three due Vietnamese words as multiple choice. No minutes. */
    private void showGateVocab(Group group, String foreground) {
        showGateVocabStep(group, foreground, 0);
    }

    private void showGateVocabStep(final Group group, final String foreground, final int index) {
        removeOverlay();
        pauseVideoOnce();
        setGateStep("vocab");
        final List<String[]> items = learnVocabItems();
        if (items.isEmpty()) {
            showGateOverlay(group, accountLeft(), foreground);
            return;
        }
        final int spot = Math.max(0, Math.min(index, items.size() - 1));
        final String[] item = items.get(spot);
        final String itemId = item[0];
        final String viText = item[1];
        final String meaning = item[2];

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Vietnamesisch · " + (spot + 1) + "/" + items.size(), 13,
                c(C_MUTED), false));
        content.addView(text("Was heißt das?", 26, Color.WHITE, true));
        TextView word = text(viText, 32, c(C_INK), true);
        word.setPadding(0, dp(14), 0, dp(10));
        content.addView(word);

        // Four choices: the right meaning and three from the course pool.
        List<String> options = new ArrayList<>();
        options.add(meaning);
        for (String other : learnOptions()) {
            if (options.size() >= 4) break;
            if (!other.equals(meaning) && !options.contains(other)) options.add(other);
        }
        for (String[] other : items) {
            if (options.size() >= 4) break;
            if (!other[2].equals(meaning) && !options.contains(other[2])) options.add(other[2]);
        }
        Collections.shuffle(options);

        for (final String option : options) {
            Button choice = outlineButton(option, c(C_INFO));
            choice.setTextSize(16);
            choice.setOnClickListener(v -> {
                // The app owns the Leitner boxes; the guard only queues answers.
                boolean right = option.equals(meaning);
                queueLearnAnswer(itemId, right);
                if (right) {
                    vibrate(20);
                    speak(viText);
                } else {
                    shake(choice);
                    Toast.makeText(this, "Richtig wäre: " + meaning, Toast.LENGTH_SHORT).show();
                }
                if (spot + 1 < items.size()) {
                    showGateVocabStep(group, foreground, spot + 1);
                } else {
                    gatePassed(group, "Vokabeln", foreground);
                }
            });
            LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, dp(52));
            params.topMargin = dp(8);
            content.addView(choice, params);
        }

        TextView back = text("Zurück zum Tor", 14, c(C_INK_2), false);
        back.setPadding(0, dp(16), 0, dp(6));
        back.setOnClickListener(v -> showGateOverlay(group, accountLeft(), foreground));
        content.addView(back, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "gate", group == null ? null : group.id);
    }

    /* -------------------------------------------------------------- gmail */

    /** The mail way needs a client ID and a connected account. */
    private boolean mailReady() {
        return GmailAuth.configured(this) && GmailAuth.connected(this);
    }

    /** How many mails one way asks for, 3 to 10. */
    private int mailCount() {
        return Math.max(3, Math.min(10, prefs.getInt("mailCount", 5)));
    }

    private String mailCountLabel() {
        return mailCount() + " E-Mails aufräumen";
    }

    /** The chosen filter: inbox, only ads, or older than 30 days. */
    private String mailQuery() {
        String filter = prefs.getString("mailFilter", "inbox");
        if ("promotions".equals(filter)) return "category:promotions in:inbox";
        if ("old30".equals(filter)) return "older_than:30d in:inbox";
        return "in:inbox";
    }

    /** The state of one mail run while the cards are shown. */
    private static final class MailRun {
        final List<GmailClient.Mail> mails;
        /** Mails handled in this run with their action; undo drops the last one. */
        final List<MailCredit.Handled> handled = new ArrayList<>();
        int index = 0;
        int done = 0;
        String lastId = "";
        String lastKind = "";

        MailRun(List<GmailClient.Mail> mails) {
            this.mails = mails;
        }
    }

    /** One short line on the mail card. */
    private TextView mailLine(String message, int size, int color, boolean bold) {
        TextView view = text(message, size, color, bold);
        view.setGravity(Gravity.START);
        return view;
    }

    /** Starts a mail run: loading card, then the first mail. */
    private void showMailFlow(final Group group, final String foreground, final boolean credit) {
        removeOverlay();
        setGateStep("mail");
        showMailLoading();

        final int wanted = mailCount();
        new Thread(() -> {
            String failure = null;
            List<GmailClient.Mail> loaded = new ArrayList<>();
            try {
                String token = GmailAuth.freshToken(this);
                if (token == null) {
                    failure = "Bitte in den Einstellungen neu mit Google verbinden.";
                } else {
                    List<GmailClient.Mail> all = GmailClient.list(token, mailQuery(), wanted + 3);
                    if (credit) all = withoutDone(all);
                    loaded = new ArrayList<>(all.subList(0, Math.min(all.size(), wanted)));
                }
            } catch (GmailClient.Error error) {
                failure = error.getMessage();
            } catch (Exception error) {
                failure = "Keine Verbindung zu Google.";
            }
            final String message = failure;
            final List<GmailClient.Mail> mails = loaded;
            ui(() -> {
                if (message != null) {
                    showMailError(group, foreground, credit, message);
                    return;
                }
                if (mails.isEmpty()) {
                    showMailEmpty(group, foreground, credit);
                    return;
                }
                showMailCard(group, foreground, credit, new MailRun(mails));
            });
        }, "gmail-list").start();
    }

    /** Loading is a card too, so the gate never looks frozen. */
    private void showMailLoading() {
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("E-Mails aufräumen", 13, c(C_MUTED), false));
        content.addView(text("Einen Moment …", 24, Color.WHITE, true));
        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "gate", null);
    }

    /** One mail at a time: sender, subject, one preview line, date. */
    private void showMailCard(final Group group, final String foreground,
                              final boolean credit, final MailRun run) {
        removeOverlay();
        setGateStep("mail");
        if (run.index >= run.mails.size()) {
            finishMailRun(group, foreground, credit, run);
            return;
        }
        final GmailClient.Mail mail = run.mails.get(run.index);

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(24), dp(24), dp(24), dp(24));

        content.addView(text((credit ? "Zeit zurückholen · " : "E-Mails aufräumen · ")
                + (run.index + 1) + " / " + run.mails.size(), 12,
                c(C_MUTED), false));

        String from = mail.from.isEmpty() ? "Unbekannter Absender" : mail.from;
        if (from.length() > 48) from = from.substring(0, 47) + "…";
        TextView sender = mailLine(from, 17, c(C_INK), true);
        sender.setPadding(0, dp(14), 0, dp(4));
        content.addView(sender);

        String subject = mail.subject.isEmpty() ? "(ohne Betreff)" : mail.subject;
        if (subject.length() > 90) subject = subject.substring(0, 89) + "…";
        TextView subjectView = mailLine(subject, 22, Color.WHITE, true);
        subjectView.setPadding(0, 0, 0, dp(8));
        content.addView(subjectView);

        String snippet = mail.snippet.length() > 130
                ? mail.snippet.substring(0, 129) + "…" : mail.snippet;
        TextView preview = mailLine(snippet, 14, c(C_INK_2), false);
        preview.setPadding(0, 0, 0, dp(10));
        content.addView(preview);

        String date = mail.date.length() > 24 ? mail.date.substring(0, 24) : mail.date;
        content.addView(mailLine(date, 11, c(C_MUTED), false));

        final Button trash = button("Löschen (Papierkorb)", c(C_DANGER),
                c(C_ON_ACCENT));
        trash.setTextSize(16);
        trash.setOnClickListener(v -> runMailAction(group, foreground, credit, run, "trash", 1));
        LinearLayout.LayoutParams trashParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(54));
        trashParams.topMargin = dp(20);
        content.addView(trash, trashParams);

        final Button archive = outlineButton("Archivieren", c(C_INFO));
        archive.setTextSize(16);
        archive.setOnClickListener(v -> runMailAction(group, foreground, credit, run, "archive", 1));
        LinearLayout.LayoutParams archiveParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(50));
        archiveParams.topMargin = dp(8);
        content.addView(archive, archiveParams);

        final Button keep = outlineButton("Behalten", c(C_INK_2));
        keep.setTextSize(15);
        keep.setOnClickListener(v -> runMailAction(group, foreground, credit, run, "keep", 1));
        LinearLayout.LayoutParams keepParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(48));
        keepParams.topMargin = dp(8);
        content.addView(keep, keepParams);

        content.addView(mailLine(run.done + " von " + run.mails.size()
                        + " gelöscht oder archiviert", 12,
                c(C_MUTED), false));

        if (!run.lastId.isEmpty()) {
            final TextView undo = text("Rückgängig", 13, c(C_INFO), false);
            undo.setPadding(0, dp(12), 0, dp(2));
            undo.setOnClickListener(v -> undoMailAction(group, foreground, credit, run));
            content.addView(undo, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));
            // Five seconds, then it is gone with the next card.
            overlayHandler.postDelayed(() -> undo.setVisibility(View.GONE), 5_000L);
        }

        final TextView stop = text(credit ? "Fertig für jetzt" : "Zurück zum Tor", 13,
                c(C_INK_2), false);
        stop.setPadding(0, dp(14), 0, dp(2));
        stop.setOnClickListener(v -> {
            if (credit) finishMailCredit(group, run.handled);
            else showGateOverlay(group, accountLeft(), foreground);
        });
        content.addView(stop, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER));
        addOverlay(root, "gate", group == null ? null : group.id);
    }

    /**
     * One action on one mail, off the main thread. Only a real answer from
     * Gmail counts; an error keeps the same mail and says why.
     */
    private void runMailAction(final Group group, final String foreground, final boolean credit,
                               final MailRun run, final String action, final int progress) {
        final GmailClient.Mail mail = run.mails.get(run.index);
        showMailLoading();
        new Thread(() -> {
            String failure = null;
            try {
                String token = GmailAuth.freshToken(this);
                if (token == null) {
                    failure = "Bitte in den Einstellungen neu mit Google verbinden.";
                } else {
                    if ("trash".equals(action)) GmailClient.trash(token, mail.id);
                    else if ("archive".equals(action)) GmailClient.archive(token, mail.id);
                }
            } catch (GmailClient.Error error) {
                failure = error.getMessage();
            } catch (Exception error) {
                failure = "Keine Verbindung zu Google.";
            }
            final String message = failure;
            ui(() -> {
                if (message != null) {
                    showMailError(group, foreground, credit, message);
                    return;
                }
                run.handled.add(new MailCredit.Handled(mail.id, action));
                if (MailCredit.pays(action)) run.done += 1;
                run.lastId = MailCredit.pays(action) ? mail.id : "";
                run.lastKind = action;
                run.index += progress;
                showMailCard(group, foreground, credit, run);
            });
        }, "gmail-action").start();
    }

    /** Undo the last trash or archive, then show that mail again. */
    private void undoMailAction(final Group group, final String foreground,
                                final boolean credit, final MailRun run) {
        final String id = run.lastId;
        final String kind = run.lastKind;
        if (id.isEmpty()) return;
        showMailLoading();
        new Thread(() -> {
            String failure = null;
            try {
                String token = GmailAuth.freshToken(this);
                if (token == null) {
                    failure = "Bitte in den Einstellungen neu mit Google verbinden.";
                } else if ("trash".equals(kind)) {
                    GmailClient.untrash(token, id);
                } else if ("archive".equals(kind)) {
                    GmailClient.restore(token, id);
                }
            } catch (GmailClient.Error error) {
                failure = error.getMessage();
            } catch (Exception error) {
                failure = "Keine Verbindung zu Google.";
            }
            final String message = failure;
            ui(() -> {
                if (message != null) {
                    showMailError(group, foreground, credit, message);
                    return;
                }
                if (!run.handled.isEmpty()) {
                    MailCredit.Handled last = run.handled.remove(run.handled.size() - 1);
                    if (MailCredit.pays(last.action)) run.done = Math.max(0, run.done - 1);
                }
                run.index = Math.max(0, run.index - 1);
                run.lastId = "";
                run.lastKind = "";
                showMailCard(group, foreground, credit, run);
            });
        }, "gmail-undo").start();
    }

    /** Gate mode: the way is done, ask why. Credit mode: pay out. */
    private void finishMailRun(final Group group, final String foreground,
                               final boolean credit, final MailRun run) {
        if (credit) {
            finishMailCredit(group, run.handled);
            return;
        }
        // "Behalten" is not a finished mail, so the way needs real actions.
        if (run.done < Math.min(mailCount(), run.mails.size())) {
            showMailNotEnough(group, foreground);
            return;
        }
        gatePassed(group, "Mails", foreground);
    }

    /**
     * Pays the finished mails. The rule itself is in {@link MailCredit}, so the
     * JVM test checks it: 20 s per mail, whole minutes, ten minutes a day, no
     * mail pays twice, and only trash and archive count. "Behalten" pays
     * nothing and is not saved.
     */
    private void finishMailCredit(final Group group, List<MailCredit.Handled> finished) {
        removeOverlay();
        int processed = 0;
        if (finished != null) {
            for (MailCredit.Handled mail : finished) {
                if (mail != null && MailCredit.pays(mail.action)) processed++;
            }
        }
        MailCredit.Result plan = MailCredit.plan(finished, mailDoneIds(),
                prefs.getInt("mailCredit", 0));
        saveMailDone(plan.doneIds);
        int give = plan.minutes;
        int paid = 0;
        if (give > 0) {
            int debtBefore = debtLeft();
            prefs.edit()
                    .putInt("mailCredit", Math.max(0, prefs.getInt("mailCredit", 0)) + give)
                    .putInt("freeCredit", Math.max(0, prefs.getInt("freeCredit", 0)) + give)
                    .apply();
            paid = Math.max(0, debtBefore - debtLeft());
            recordAlternative("mail", give);
            overlayDirty = true;
        }

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Mails aufgeräumt", 13, c(C_MUTED), false));
        content.addView(text(processed + (processed == 1 ? " Mail" : " Mails"), 38, Color.WHITE, true));
        String line;
        if (give <= 0) line = "Keine Minuten diesmal.";
        else if (paid > 0) line = give + " Min gutgeschrieben, davon " + paid + " für Schulden.";
        else line = give + " Min gutgeschrieben, nichts für Schulden.";
        content.addView(text(line, 17, c(C_ACCENT), true));

        addFullAltButton(content, "Noch einmal", () -> showMailFlow(group, null, true));
        TextView done = text("Weiter", 14, c(C_INK_2), false);
        done.setPadding(0, dp(18), 0, dp(4));
        done.setOnClickListener(v -> {
            removeOverlay();
            setGateStep("");
            refresh(this);
        });
        content.addView(done, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "alternative", group == null ? null : group.id);
    }

    /** A calm error card with a way on; nothing is stuck. */
    private void showMailError(final Group group, final String foreground,
                               final boolean credit, String message) {
        removeOverlay();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Mails gerade nicht", 24, Color.WHITE, true));
        content.addView(text(message == null ? "Keine Verbindung zu Google." : message, 15,
                c(C_INK_2), false));

        addFullAltButton(content, "Noch einmal", () -> showMailFlow(group, foreground, credit));
        addFullAltButton(content, "Andere Wege", () -> {
            if (credit && group != null) showAlternativeOverlay(group);
            else if (group != null) showGateOverlay(group, accountLeft(), foreground);
            else removeOverlay();
        });
        TextView done = text(credit ? "Fertig" : "Doch nicht", 13,
                c(C_INK_2), false);
        done.setPadding(0, dp(14), 0, dp(2));
        done.setOnClickListener(v -> {
            removeOverlay();
            setGateStep("");
            if (!credit && group != null) exitToHome(group);
            else refresh(this);
        });
        content.addView(done, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "gate", group == null ? null : group.id);
    }

    /** Nothing left to do: say it and offer the other ways. */
    private void showMailEmpty(final Group group, final String foreground, final boolean credit) {
        removeOverlay();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Nichts zu tun", 26, Color.WHITE, true));
        content.addView(text("In diesem Filter liegt keine Mail mehr. Nimm einen anderen Weg.", 15,
                c(C_INK_2), false));

        addFullAltButton(content, "Andere Wege", () -> {
            if (credit && group != null) showAlternativeOverlay(group);
            else if (group != null) showGateOverlay(group, accountLeft(), foreground);
            else removeOverlay();
        });
        TextView done = text(credit ? "Fertig" : "Doch nicht", 13,
                c(C_INK_2), false);
        done.setPadding(0, dp(14), 0, dp(2));
        done.setOnClickListener(v -> {
            removeOverlay();
            setGateStep("");
            if (!credit && group != null) exitToHome(group);
            else refresh(this);
        });
        content.addView(done, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "gate", group == null ? null : group.id);
    }

    /** All cards seen but no mail left the inbox: the way is not done yet. */
    private void showMailNotEnough(final Group group, final String foreground) {
        removeOverlay();
        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));
        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Noch nichts erledigt", 26, Color.WHITE, true));
        content.addView(text("\"Behalten\" zählt nicht. Lösche oder archiviere "
                + mailCount() + " Mails, damit der Weg gilt.", 15,
                c(C_INK_2), false));

        addFullAltButton(content, "Weiter aufräumen", () -> showMailFlow(group, foreground, false));
        addFullAltButton(content, "Andere Wege", () -> showGateOverlay(group, accountLeft(), foreground));
        TextView done = text("Doch nicht", 13, c(C_INK_2), false);
        done.setPadding(0, dp(14), 0, dp(2));
        done.setOnClickListener(v -> {
            removeOverlay();
            setGateStep("");
            exitToHome(group);
        });
        content.addView(done, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT, FrameLayout.LayoutParams.MATCH_PARENT));
        addOverlay(root, "gate", group == null ? null : group.id);
    }

    /** Mails that already paid today, so nothing is counted twice. */
    private List<GmailClient.Mail> withoutDone(List<GmailClient.Mail> mails) {
        List<String> done = mailDoneIds();
        List<GmailClient.Mail> open = new ArrayList<>();
        for (GmailClient.Mail mail : mails) {
            if (!done.contains(mail.id)) open.add(mail);
        }
        return open;
    }

    private List<String> mailDoneIds() {
        List<String> ids = new ArrayList<>();
        try {
            JSONArray array = new JSONArray(prefs.getString("mailDone", "[]"));
            for (int index = 0; index < array.length(); index++) {
                String id = array.optString(index, "");
                if (!id.isEmpty()) ids.add(id);
            }
        } catch (Exception ignored) {
            // an empty list means nothing was counted yet
        }
        return ids;
    }

    private void saveMailDone(List<String> ids) {
        JSONArray array = new JSONArray();
        for (String row : ids) array.put(row);
        prefs.edit().putString("mailDone", array.toString()).apply();
    }

    /** Run a UI change on the overlay thread, after the background call. */
    private void ui(Runnable run) {
        overlayHandler.post(run);
    }

    /** A step is done: ask why, then let the person through. */
    private void gatePassed(Group group, String label, String foreground) {
        Toast.makeText(this, label + " geschafft.", Toast.LENGTH_SHORT).show();
        showWhyOverlay(group, foreground);
    }

    /**
     * Step four: "Warum öffnest du …?". Chips and an own sentence are stored
     * in the why log, then "Weiter zur App" unlocks. The question can be
     * switched off in the settings.
     */
    private void showWhyOverlay(final Group group, final String foreground) {
        removeOverlay();
        if (!prefs.getBoolean("whyEnabled", true)) {
            finishGate(group);
            return;
        }
        setGateStep("why");

        FrameLayout root = new FrameLayout(this);
        root.setBackgroundColor(c(C_SCRIM));

        LinearLayout content = new LinearLayout(this);
        content.setOrientation(LinearLayout.VERTICAL);
        content.setGravity(Gravity.CENTER);
        content.setPadding(dp(26), dp(26), dp(26), dp(26));
        content.addView(text("Warum öffnest du " + group.name + "?", 26, Color.WHITE, true));

        String[][] chips = new String[][]{
                {"5 Min Pause", "5"},
                {"Nachricht", "10"},
                {"Etwas Bestimmtes", "15"},
                {"Langeweile", "0"}};
        LinearLayout chipRow = new LinearLayout(this);
        chipRow.setOrientation(LinearLayout.HORIZONTAL);
        chipRow.setGravity(Gravity.CENTER);
        for (String[] chip : chips) {
            TextView item = text(chip[0], 10, c(C_ON_ACCENT), true);
            GradientDrawable pill = new GradientDrawable();
            pill.setCornerRadius(dp(20));
            pill.setColor(c(C_INK_2));
            item.setBackground(pill);
            item.setPadding(dp(8), dp(10), dp(8), dp(10));
            LinearLayout.LayoutParams chipParams = new LinearLayout.LayoutParams(0,
                    LinearLayout.LayoutParams.WRAP_CONTENT, 1f);
            chipParams.rightMargin = dp(6);
            item.setOnClickListener(v -> {
                recordReason(chip[0], "", group.name);
                int minutes = Integer.parseInt(chip[1]);
                if (minutes > 0 && prefs.getBoolean("intentLimit", true)) {
                    prefs.edit()
                            .putLong("visitLimitUntil", System.currentTimeMillis() + minutes * 60_000L)
                            .putString("visitGroup", group.id)
                            .putInt("visitMinutes", minutes)
                            .apply();
                }
                finishGate(group);
            });
            chipRow.addView(item, chipParams);
        }
        LinearLayout.LayoutParams chipRowParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        chipRowParams.topMargin = dp(20);
        content.addView(chipRow, chipRowParams);

        final EditText own = new EditText(this);
        own.setHint("Eigener Grund");
        own.setHintTextColor(c(C_DISABLED));
        own.setTextColor(Color.WHITE);
        own.setTextSize(16);
        own.setSingleLine(true);
        own.setFilters(new android.text.InputFilter[]{
                new android.text.InputFilter.LengthFilter(WHY_TEXT_MAX)});
        LinearLayout.LayoutParams ownParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT);
        ownParams.topMargin = dp(14);
        content.addView(own, ownParams);
        final TextView whyImeHint = text("Tippe auf das Feld", 13, c(C_INK_2), false);
        whyImeHint.setPadding(0, dp(8), 0, 0);
        whyImeHint.setVisibility(View.GONE);
        content.addView(whyImeHint);

        final Button go = button("Weiter zur App", c(C_ACCENT), c(C_ON_ACCENT));
        go.setTextSize(18);
        go.setOnClickListener(v -> {
            recordReason("", own.getText().toString(), group.name);
            finishGate(group);
        });
        LinearLayout.LayoutParams goParams = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, dp(58));
        goParams.topMargin = dp(16);
        content.addView(go, goParams);

        TextView skip = text("Ohne Antwort weiter", 13, c(C_MUTED), false);
        skip.setPadding(0, dp(16), 0, dp(6));
        skip.setOnClickListener(v -> finishGate(group));
        content.addView(skip, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT));

        root.addView(content, new FrameLayout.LayoutParams(
                FrameLayout.LayoutParams.MATCH_PARENT,
                FrameLayout.LayoutParams.WRAP_CONTENT,
                Gravity.CENTER));
        addOverlay(root, "gate", group.id, true);
        focusAndType(own, root, whyImeHint);
    }

    /** The flow ends here: the app is usable, the session clock starts again. */
    private void finishGate(Group group) {
        setGateStep("done");
        lastPauseAt = System.currentTimeMillis();
        prefs.edit()
                .putLong("visitStart", System.currentTimeMillis())
                .apply();
        removeOverlay();
        if (group == null) exitToHome(null);
        else refresh(this);
    }

    /** One short buzz for a wrong answer or a countdown step. */
    private void vibrate(int millis) {
        try {
            Vibrator vibrator = (Vibrator) getSystemService(VIBRATOR_SERVICE);
            if (vibrator == null || !vibrator.hasVibrator()) return;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                vibrator.vibrate(VibrationEffect.createOneShot(
                        Math.max(10, millis), VibrationEffect.DEFAULT_AMPLITUDE));
            } else {
                vibrator.vibrate(Math.max(10, millis));
            }
        } catch (Exception ignored) {
            // no vibrator, no problem
        }
    }

    /** A short left-right shake for a wrong answer. */
    private void shake(View view) {
        if (animationsOff()) return;
        final int step = dp(8);
        view.animate().translationX(step).setDuration(50L)
                .withEndAction(() -> view.animate().translationX(-step).setDuration(50L)
                        .withEndAction(() -> view.animate().translationX(0).setDuration(50L).start())
                        .start())
                .start();
    }

    /**
     * The 3×4 number pad for answers in overlays: 1–9, ⌫, 0, OK. Big keys
     * (64 dp), a light haptic tick and a small press animation. No minus key:
     * maths tasks never have a negative answer.
     */
    private LinearLayout numberPad(final StringBuilder typed, final Runnable onKey, final Runnable onOk) {
        LinearLayout pad = new LinearLayout(this);
        pad.setOrientation(LinearLayout.VERTICAL);
        String[][] rows = {{"1", "2", "3"}, {"4", "5", "6"}, {"7", "8", "9"}, {"⌫", "0", "OK"}};
        for (String[] row : rows) {
            LinearLayout line = new LinearLayout(this);
            line.setOrientation(LinearLayout.HORIZONTAL);
            for (final String label : row) {
                Button key = padKey(label);
                key.setOnClickListener(v -> {
                    vibrate(12);
                    if ("OK".equals(label)) {
                        onOk.run();
                        return;
                    }
                    if ("⌫".equals(label)) {
                        if (typed.length() > 0) typed.deleteCharAt(typed.length() - 1);
                    } else if (typed.length() < 4) {
                        typed.append(label);
                    }
                    onKey.run();
                });
                LinearLayout.LayoutParams params = new LinearLayout.LayoutParams(0, dp(64), 1f);
                params.setMargins(dp(4), dp(4), dp(4), dp(4));
                line.addView(key, params);
            }
            pad.addView(line);
        }
        return pad;
    }

    /** One key of the number pad: 64 dp high, bold label, press scale 0.96. */
    private Button padKey(String label) {
        Button key = new Button(this);
        key.setText(label);
        key.setTextSize("OK".equals(label) ? 20 : 24);
        key.setAllCaps(false);
        key.setTypeface(android.graphics.Typeface.DEFAULT_BOLD);
        key.setTextColor(c("OK".equals(label) ? C_ON_ACCENT : C_INK));
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(14));
        shape.setColor(c("OK".equals(label) ? C_ACCENT : C_SURFACE_2));
        key.setBackground(shape);
        key.setPadding(0, 0, 0, 0);
        key.setMinimumHeight(dp(64));
        key.setMinimumWidth(dp(64));
        key.setStateListAnimator(null);
        key.setOnTouchListener((view, event) -> {
            int action = event.getAction();
            if (action == android.view.MotionEvent.ACTION_DOWN) {
                view.animate().scaleX(0.96f).scaleY(0.96f).setDuration(60L).start();
            } else if (action == android.view.MotionEvent.ACTION_UP
                    || action == android.view.MotionEvent.ACTION_CANCEL) {
                view.animate().scaleX(1f).scaleY(1f).setDuration(80L).start();
            }
            return false;
        });
        return key;
    }

    /**
     * Request the field and the keyboard after the window exists. Wait while
     * the overlay has no window token. If the field has no focus after 800 ms,
     * ask once more; if that fails too, show
     * a quiet line ("Tippe auf das Feld") and record imeAttached=false for
     * the debug card.
     */
    private void focusAndType(final EditText input, final View root, final TextView fallback) {
        prefs.edit().putBoolean("imeAttached", false).apply();
        final Runnable show = () -> {
            if (overlay == null) return;
            try {
                input.requestFocus();
                InputMethodManager keyboard =
                        (InputMethodManager) getSystemService(Context.INPUT_METHOD_SERVICE);
                if (keyboard != null) keyboard.showSoftInput(input, InputMethodManager.SHOW_IMPLICIT);
            } catch (Exception ignored) {
                // the field still works with a tap
            }
        };
        final Runnable check = () -> {
            if (overlay == null) return;
            boolean attached = input.hasFocus() && input.getWindowToken() != null;
            prefs.edit().putBoolean("imeAttached", attached).apply();
            if (!attached && fallback != null) fallback.setVisibility(View.VISIBLE);
        };
        // The overlay can be added before its window has a token. Retry every
        // 100 ms until the token is there (max 1.5 s), then keep the old flow.
        final int[] waits = {0};
        final Runnable attach = new Runnable() {
            @Override
            public void run() {
                if (overlay == null) return;
                if (overlay.getWindowToken() == null && waits[0] < 15) {
                    waits[0] += 1;
                    root.postDelayed(this, 100L);
                    return;
                }
                show.run();
                // First try after the window is added; Samsung sometimes needs a second one.
                root.postDelayed(() -> {
                    if (overlay == null) return;
                    if (input.hasFocus() && input.getWindowToken() != null) {
                        prefs.edit().putBoolean("imeAttached", true).apply();
                        return;
                    }
                    show.run();
                    root.postDelayed(check, 400L);
                }, 800L);
            }
        };
        root.postDelayed(attach, 150L);
    }

    /** The small amber pill near the bottom: five and one minute left. */
    private void showHint(String message) {
        if (overlay != null) return;
        FrameLayout root = new FrameLayout(this);
        TextView pill = text(message, 14, c(C_ON_ACCENT), true);
        GradientDrawable shape = new GradientDrawable();
        shape.setCornerRadius(dp(18));
        shape.setColor(c(C_WARN));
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
