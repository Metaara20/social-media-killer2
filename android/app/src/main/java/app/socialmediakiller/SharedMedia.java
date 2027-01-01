package app.socialmediakiller;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;

/**
 * A file or link that another app shares into this app, e.g. a TikTok video
 * sent with "Share". The stream is copied once into the cache folder, so the
 * web view can read it through the normal Capacitor file link.
 */
public final class SharedMedia {
    /** Folder in the cache where the copy waits until the web view picks it up. */
    private static final String FOLDER = "shared";
    /** How long the web view waits at most for a running copy, in seconds. */
    private static final int COPY_WAIT_SECONDS = 20;

    /** The share the web view has not picked up yet. Guarded by the class lock. */
    private static JSObject pending = null;
    /** The copy that runs right now, null when none. Guarded by the class lock. */
    private static CountDownLatch copyDone = null;

    private SharedMedia() {}

    /** Reads a share out of the intent. Call on the main thread; the copy runs on its own thread. */
    public static void offer(Context context, Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        final Context app = context.getApplicationContext();
        final String type = intent.getType() == null ? "" : intent.getType();
        final Uri uri = streamUri(intent);
        final String text = textOf(intent);
        if (uri == null && text.isEmpty()) return;

        final CountDownLatch done = new CountDownLatch(1);
        synchronized (SharedMedia.class) {
            copyDone = done;
            pending = null;
        }
        Thread worker = new Thread(() -> {
            JSObject result = new JSObject();
            try {
                if (uri != null) {
                    File dir = new File(app.getCacheDir(), FOLDER);
                    if (!dir.exists()) dir.mkdirs();
                    // The last share was copied into the sound list already.
                    File[] old = dir.listFiles();
                    if (old != null) {
                        for (File file : old) file.delete();
                    }
                    String display = displayName(app, uri);
                    File out = new File(dir, "share" + extension(display, type));
                    try (InputStream in = app.getContentResolver().openInputStream(uri);
                         FileOutputStream stream = new FileOutputStream(out)) {
                        if (in == null) throw new IllegalStateException("no stream");
                        byte[] buffer = new byte[64 * 1024];
                        int read;
                        while ((read = in.read(buffer)) > 0) stream.write(buffer, 0, read);
                    }
                    result.put("kind", "file");
                    result.put("path", out.getAbsolutePath());
                    result.put("name", display);
                    result.put("type", type);
                } else {
                    result.put("kind", "link");
                }
                result.put("text", text);
            } catch (Exception error) {
                result = new JSObject();
                result.put("kind", "error");
                result.put("text", text);
                result.put("message", "Die geteilte Datei ließ sich nicht lesen.");
            }
            synchronized (SharedMedia.class) {
                pending = result;
                copyDone = null;
                done.countDown();
            }
        }, "shared-media");
        worker.start();
    }

    /** The share waiting for the web view; waits briefly for a copy still running. */
    public static JSObject take() {
        CountDownLatch done;
        synchronized (SharedMedia.class) {
            done = copyDone;
        }
        if (done != null) {
            try {
                done.await(COPY_WAIT_SECONDS, TimeUnit.SECONDS);
            } catch (InterruptedException interrupted) {
                Thread.currentThread().interrupt();
            }
        }
        synchronized (SharedMedia.class) {
            JSObject result = pending;
            pending = null;
            if (result == null) {
                result = new JSObject();
                result.put("kind", "none");
            }
            return result;
        }
    }

    @SuppressWarnings("deprecation")
    private static Uri streamUri(Intent intent) {
        Object extra = intent.getParcelableExtra(Intent.EXTRA_STREAM);
        if (extra instanceof Uri) return (Uri) extra;
        ClipData clip = intent.getClipData();
        if (clip != null && clip.getItemCount() > 0) return clip.getItemAt(0).getUri();
        return null;
    }

    private static String textOf(Intent intent) {
        String text = intent.getStringExtra(Intent.EXTRA_TEXT);
        if (text == null) text = intent.getStringExtra(Intent.EXTRA_SUBJECT);
        return text == null ? "" : text;
    }

    /** The file name the sharing app gave the stream, e.g. "video.mp4". */
    private static String displayName(Context context, Uri uri) {
        try (Cursor cursor = context.getContentResolver()
                .query(uri, new String[] { OpenableColumns.DISPLAY_NAME }, null, null, null)) {
            if (cursor != null && cursor.moveToFirst()) {
                int column = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (column >= 0) {
                    String name = cursor.getString(column);
                    if (name != null && !name.isEmpty()) return name;
                }
            }
        } catch (Exception ignored) {
            // fall through to the path name
        }
        String last = uri.getLastPathSegment();
        return last == null ? "" : last;
    }

    /** The ending for the copy, taken from the name or else from the type. */
    private static String extension(String name, String type) {
        int dot = name.lastIndexOf('.');
        if (dot >= 0 && dot < name.length() - 1 && name.length() - dot <= 6) return name.substring(dot);
        String fromType = MimeTypeMap.getSingleton().getExtensionFromMimeType(type);
        if (fromType != null && !fromType.isEmpty()) return "." + fromType;
        return type.startsWith("video/") ? ".mp4" : ".dat";
    }
}
