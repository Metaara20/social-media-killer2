package app.socialmediakiller;

import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.MediaMetadata;
import android.media.MediaPlayer;
import android.media.session.MediaSession;
import android.media.session.PlaybackState;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.util.Base64;

import com.getcapacitor.JSObject;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileOutputStream;
import java.util.ArrayList;
import java.util.List;

/**
 * Plays sounds from the sound area in a foreground service, so the music
 * keeps running when the screen is off or the app is in the background.
 * The web player stays the controller for the list; this service owns the
 * audio, the lock screen line and the notification buttons.
 *
 * It does not touch the guard account, timers, gates or limits.
 */
public class SoundService extends Service {
    static final String ACTION_PLAY = "app.socialmediakiller.sound.PLAY";
    static final String ACTION_PAUSE = "app.socialmediakiller.sound.PAUSE";
    static final String ACTION_RESUME = "app.socialmediakiller.sound.RESUME";
    static final String ACTION_TOGGLE = "app.socialmediakiller.sound.TOGGLE";
    static final String ACTION_NEXT = "app.socialmediakiller.sound.NEXT";
    static final String ACTION_PREV = "app.socialmediakiller.sound.PREV";
    static final String ACTION_STOP = "app.socialmediakiller.sound.STOP";

    private static final String CHANNEL = "sound";
    private static final int NOTIFICATION_ID = 4712;
    private static final long TICK_MS = 40;

    /** One sound in the queue, as the app sent it. */
    private static final class Track {
        String id = "";
        String name = "Sound";
        String type = "audio/mpeg";
        int startMs = 0;
        int endMs = 0;
        File file;
    }

    private static volatile SoundService instance;

    // Snapshot the app reads through soundStatus(); kept small and lock-free.
    private static volatile boolean sActive = false;
    private static volatile boolean sPaused = false;
    private static volatile int sIndex = -1;
    private static volatile long sPositionMs = 0;
    private static volatile String sTitle = "";
    private static volatile String sLabel = "";
    private static volatile boolean sLoop = false;

    private final List<Track> tracks = new ArrayList<>();
    private int index = 0;
    private boolean loop = false;
    private String label = "Sounds";
    private MediaPlayer player;
    private MediaSession session;
    private boolean paused = false;
    private boolean finishing = false;
    private int startMs = 0;
    private int endMs = 0;
    private final Handler handler = new Handler(Looper.getMainLooper());

    private final Runnable tick = new Runnable() {
        @Override
        public void run() {
            MediaPlayer mp = player;
            if (mp == null) return;
            try {
                if (!paused) {
                    int pos = mp.getCurrentPosition();
                    sPositionMs = Math.max(0, pos);
                    if (pos >= endMs && endMs > 0) {
                        onTrackEnd();
                    }
                }
            } catch (Exception ignored) {
                // the player was released while this tick ran
            }
            if (!finishing) handler.postDelayed(this, TICK_MS);
        }
    };

    /* ------------------------------------------------------------ static API */

    /** Starts (or replaces) playback of the given tracks. */
    public static void play(Context context, String tracksJson, int startIndex, boolean loopOne, String queueLabel) {
        Intent intent = new Intent(context, SoundService.class);
        intent.setAction(ACTION_PLAY);
        intent.putExtra("tracks", tracksJson == null ? "[]" : tracksJson);
        intent.putExtra("index", startIndex);
        intent.putExtra("loop", loopOne);
        intent.putExtra("label", queueLabel == null ? "Sounds" : queueLabel);
        start(context, intent);
    }

    public static void pause(Context context) {
        control(context, ACTION_PAUSE);
    }

    public static void resume(Context context) {
        control(context, ACTION_RESUME);
    }

    public static void stop(Context context) {
        control(context, ACTION_STOP);
    }

    private static void control(Context context, String action) {
        Intent intent = new Intent(context, SoundService.class);
        intent.setAction(action);
        start(context, intent);
    }

    private static void start(Context context, Intent intent) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                context.startForegroundService(intent);
            } else {
                context.startService(intent);
            }
        } catch (Exception ignored) {
            // nothing to do: the app will show "lässt sich nicht abspielen"
        }
    }

    /** What plays right now; the app polls this for the position and the end. */
    public static JSObject status() {
        JSObject result = new JSObject();
        result.put("active", sActive);
        result.put("paused", sPaused);
        result.put("index", sIndex);
        result.put("positionMs", sPositionMs);
        result.put("title", sTitle == null ? "" : sTitle);
        result.put("label", sLabel == null ? "" : sLabel);
        result.put("loop", sLoop);
        return result;
    }

    /* --------------------------------------------------------------- service */

    @Override
    public void onCreate() {
        super.onCreate();
        instance = this;
        createChannel();
        createSession();
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        String action = intent == null ? null : intent.getAction();
        if (ACTION_PLAY.equals(action)) {
            boolean ok = intent != null && startFromIntent(intent);
            if (!ok) {
                stopEverything();
            }
            return START_NOT_STICKY;
        }
        if (player == null) {
            // A button from an old notification, or a stop after the service
            // already ended. Satisfy the foreground start, then go away.
            startForegroundCompat(minimalNotification());
            stopEverything();
            return START_NOT_STICKY;
        }
        if (ACTION_PAUSE.equals(action)) {
            pausePlayback();
        } else if (ACTION_RESUME.equals(action)) {
            resumePlayback();
        } else if (ACTION_TOGGLE.equals(action)) {
            if (paused) resumePlayback();
            else pausePlayback();
        } else if (ACTION_NEXT.equals(action)) {
            skip(1);
        } else if (ACTION_PREV.equals(action)) {
            skip(-1);
        } else if (ACTION_STOP.equals(action)) {
            stopEverything();
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacksAndMessages(null);
        finishing = true;
        releasePlayer();
        if (session != null) {
            try {
                session.setActive(false);
                session.release();
            } catch (Exception ignored) {
                // session already gone
            }
            session = null;
        }
        sActive = false;
        sPaused = false;
        sIndex = -1;
        sPositionMs = 0;
        sTitle = "";
        sLabel = "";
        sLoop = false;
        instance = null;
        super.onDestroy();
    }

    /* ---------------------------------------------------------------- play */

    private boolean startFromIntent(Intent intent) {
        finishing = false;
        String json = intent.getStringExtra("tracks");
        int requested = intent.getIntExtra("index", 0);
        boolean loopOne = intent.getBooleanExtra("loop", false);
        String queueLabel = intent.getStringExtra("label");
        tracks.clear();
        try {
            JSONArray rows = new JSONArray(json == null ? "[]" : json);
            for (int i = 0; i < rows.length(); i++) {
                JSONObject row = rows.optJSONObject(i);
                if (row == null) continue;
                Track track = new Track();
                track.id = row.optString("id", "");
                track.name = row.optString("name", "Sound");
                track.type = row.optString("type", "audio/mpeg");
                track.startMs = Math.max(0, row.optInt("startMs", 0));
                track.endMs = Math.max(0, row.optInt("endMs", 0));
                track.file = writeTrack(track.id, row.optString("data", ""));
                if (track.file != null) tracks.add(track);
            }
        } catch (Exception ignored) {
            tracks.clear();
        }
        if (tracks.isEmpty()) return false;
        index = Math.min(Math.max(0, requested), tracks.size() - 1);
        loop = loopOne;
        label = queueLabel == null || queueLabel.isEmpty() ? "Sounds" : queueLabel;
        paused = false;
        return playTrack(index);
    }

    /** Writes one track to the cache folder; a known id is reused. */
    private File writeTrack(String id, String data) {
        try {
            if (id.isEmpty() || data == null || data.isEmpty()) return null;
            String safe = id.replaceAll("[^A-Za-z0-9_-]", "");
            if (safe.isEmpty()) return null;
            File dir = new File(getCacheDir(), "sound-player");
            //noinspection ResultOfMethodCallIgnored
            dir.mkdirs();
            File target = new File(dir, safe + ".bin");
            if (target.exists() && target.length() > 0) return target;
            byte[] bytes = Base64.decode(data, Base64.DEFAULT);
            if (bytes.length == 0) return null;
            try (FileOutputStream out = new FileOutputStream(target)) {
                out.write(bytes);
            }
            return target;
        } catch (Exception error) {
            return null;
        }
    }

    private boolean playTrack(int nextIndex) {
        if (nextIndex < 0 || nextIndex >= tracks.size()) return false;
        releasePlayer();
        Track track = tracks.get(nextIndex);
        try {
            MediaPlayer mp = new MediaPlayer();
            mp.setAudioAttributes(new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_MEDIA)
                    .setContentType(AudioAttributes.CONTENT_TYPE_MUSIC)
                    .build());
            try {
                mp.setWakeMode(getApplicationContext(), PowerManager.PARTIAL_WAKE_LOCK);
            } catch (Exception ignored) {
                // wake lock is a bonus; playback still works
            }
            mp.setDataSource(track.file.getAbsolutePath());
            mp.prepare();
            int duration = Math.max(0, mp.getDuration());
            startMs = duration > 0 ? Math.min(track.startMs, duration) : track.startMs;
            endMs = track.endMs > startMs ? (duration > 0 ? Math.min(track.endMs, duration) : track.endMs) : duration;
            if (endMs <= startMs) endMs = duration;
            mp.seekTo(startMs);
            mp.setOnCompletionListener(new MediaPlayer.OnCompletionListener() {
                @Override
                public void onCompletion(MediaPlayer mediaPlayer) {
                    onTrackEnd();
                }
            });
            player = mp;
            index = nextIndex;
            paused = false;
            mp.start();
            sActive = true;
            sPaused = false;
            sIndex = index;
            sPositionMs = startMs;
            sTitle = track.name;
            sLabel = label;
            sLoop = loop && tracks.size() == 1;
            updateSession(track);
            handler.removeCallbacks(tick);
            handler.postDelayed(tick, TICK_MS);
            startForegroundCompat(buildNotification(track));
            return true;
        } catch (Exception error) {
            releasePlayer();
            return false;
        }
    }

    private void onTrackEnd() {
        if (finishing) return;
        MediaPlayer mp = player;
        if (mp == null) return;
        if (tracks.size() == 1 && loop) {
            try {
                mp.seekTo(startMs);
                mp.start();
                sPositionMs = startMs;
            } catch (Exception ignored) {
                stopEverything();
            }
            return;
        }
        int next = index + 1;
        if (next < tracks.size()) {
            if (!playTrack(next)) stopEverything();
        } else {
            stopEverything();
        }
    }

    private void pausePlayback() {
        MediaPlayer mp = player;
        if (mp == null || paused) return;
        try {
            mp.pause();
        } catch (Exception ignored) {
            // already stopped
        }
        paused = true;
        sPaused = true;
        updateSession(tracks.get(Math.min(index, tracks.size() - 1)));
    }

    private void resumePlayback() {
        MediaPlayer mp = player;
        if (mp == null || !paused) return;
        try {
            mp.start();
        } catch (Exception ignored) {
            stopEverything();
            return;
        }
        paused = false;
        sPaused = false;
        updateSession(tracks.get(Math.min(index, tracks.size() - 1)));
    }

    private void skip(int delta) {
        if (tracks.isEmpty()) return;
        int target = index + delta;
        if (target < 0) return;
        if (target >= tracks.size()) {
            stopEverything();
            return;
        }
        playTrack(target);
    }

    private void stopEverything() {
        finishing = true;
        handler.removeCallbacksAndMessages(null);
        releasePlayer();
        sActive = false;
        sPaused = false;
        sIndex = -1;
        sPositionMs = 0;
        sTitle = "";
        sLabel = "";
        sLoop = false;
        if (session != null) {
            try {
                session.setActive(false);
                session.setPlaybackState(new PlaybackState.Builder()
                        .setState(PlaybackState.STATE_NONE, 0, 1f)
                        .build());
            } catch (Exception ignored) {
                // session already gone
            }
        }
        try {
            stopForeground(true);
        } catch (Exception ignored) {
            // not in foreground
        }
        stopSelf();
    }

    private void releasePlayer() {
        MediaPlayer mp = player;
        player = null;
        if (mp == null) return;
        try {
            mp.stop();
        } catch (Exception ignored) {
            // not started
        }
        try {
            mp.release();
        } catch (Exception ignored) {
            // already released
        }
    }

    /* ---------------------------------------------------- notification/session */

    private void createChannel() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        NotificationManager manager = (NotificationManager) getSystemService(NOTIFICATION_SERVICE);
        if (manager == null) return;
        if (manager.getNotificationChannel(CHANNEL) != null) return;
        NotificationChannel channel = new NotificationChannel(CHANNEL, "Sound-Wiedergabe", NotificationManager.IMPORTANCE_LOW);
        channel.setShowBadge(false);
        channel.setSound(null, null);
        manager.createNotificationChannel(channel);
    }

    private void createSession() {
        try {
            session = new MediaSession(this, "smk-sound");
            session.setCallback(new MediaSession.Callback() {
                @Override
                public void onPlay() {
                    resumePlayback();
                }

                @Override
                public void onPause() {
                    pausePlayback();
                }

                @Override
                public void onStop() {
                    stopEverything();
                }

                @Override
                public void onSkipToNext() {
                    skip(1);
                }

                @Override
                public void onSkipToPrevious() {
                    skip(-1);
                }
            });
            session.setActive(true);
        } catch (Exception error) {
            session = null;
        }
    }

    private void updateSession(Track track) {
        if (session == null || track == null) return;
        try {
            session.setMetadata(new MediaMetadata.Builder()
                    .putString(MediaMetadata.METADATA_KEY_TITLE, track.name)
                    .putString(MediaMetadata.METADATA_KEY_ARTIST, label)
                    .putString(MediaMetadata.METADATA_KEY_ALBUM, "Social Media Killer")
                    .build());
            long actions = PlaybackState.ACTION_PLAY | PlaybackState.ACTION_PAUSE
                    | PlaybackState.ACTION_PLAY_PAUSE | PlaybackState.ACTION_STOP
                    | PlaybackState.ACTION_SKIP_TO_NEXT | PlaybackState.ACTION_SKIP_TO_PREVIOUS;
            session.setPlaybackState(new PlaybackState.Builder()
                    .setActions(actions)
                    .setState(paused ? PlaybackState.STATE_PAUSED : PlaybackState.STATE_PLAYING, startMs, 1f)
                    .build());
            session.setActive(true);
        } catch (Exception ignored) {
            // the lock screen line is a bonus; playing works without it
        }
    }

    private PendingIntent openAppIntent() {
        Intent open = new Intent(this, MainActivity.class);
        open.addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_NEW_TASK);
        return PendingIntent.getActivity(this, 10, open, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private PendingIntent actionIntent(String action, int requestCode) {
        Intent intent = new Intent(this, SoundService.class).setAction(action);
        return PendingIntent.getService(this, requestCode, intent, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT);
    }

    private Notification minimalNotification() {
        return new Notification.Builder(this, CHANNEL)
                .setContentTitle("Sound")
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .build();
    }

    @SuppressWarnings("deprecation")
    private Notification buildNotification(Track track) {
        Notification.Action prev = new Notification.Action.Builder(
                android.R.drawable.ic_media_previous, "Zurück", actionIntent(ACTION_PREV, 11)).build();
        Notification.Action toggle = new Notification.Action.Builder(
                paused ? android.R.drawable.ic_media_play : android.R.drawable.ic_media_pause,
                paused ? "Weiter" : "Pause",
                actionIntent(ACTION_TOGGLE, 12)).build();
        Notification.Action next = new Notification.Action.Builder(
                android.R.drawable.ic_media_next, "Weiter", actionIntent(ACTION_NEXT, 13)).build();
        Notification.Action stop = new Notification.Action.Builder(
                android.R.drawable.ic_menu_close_clear_cancel, "Stopp", actionIntent(ACTION_STOP, 14)).build();

        Notification.Builder builder = new Notification.Builder(this, CHANNEL)
                .setContentTitle(track.name)
                .setContentText(label)
                .setSmallIcon(android.R.drawable.ic_media_play)
                .setOngoing(true)
                .setOnlyAlertOnce(true)
                .setShowWhen(false)
                .setVisibility(Notification.VISIBILITY_PUBLIC)
                .setContentIntent(openAppIntent())
                .addAction(prev)
                .addAction(toggle)
                .addAction(next)
                .addAction(stop);
        if (session != null) {
            try {
                Notification.MediaStyle style = new Notification.MediaStyle()
                        .setMediaSession(session.getSessionToken())
                        .setShowActionsInCompactView(0, 1, 2);
                builder.setStyle(style);
            } catch (Exception ignored) {
                // media style is optional
            }
        }
        return builder.build();
    }

    private void startForegroundCompat(Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                startForeground(NOTIFICATION_ID, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(NOTIFICATION_ID, notification);
            }
        } catch (Exception ignored) {
            // if the system refuses the foreground start, playback still runs while the app is open
        }
    }
}
