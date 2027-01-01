package app.socialmediakiller;

import android.content.ClipData;
import android.content.Context;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.provider.OpenableColumns;
import android.webkit.MimeTypeMap;

import com.getcapacitor.JSObject;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.Locale;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.regex.Matcher;
import java.util.regex.Pattern;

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
    /** The biggest file the sound download takes, in bytes. */
    private static final long MAX_BYTES = 100L * 1024 * 1024;
    /** Sent so the servers answer like they do to a phone browser. */
    private static final String UA =
            "Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Mobile Safari/537.36";
    private static final Pattern LINK = Pattern.compile("https?://[^\\s<>\"']+", Pattern.CASE_INSENSITIVE);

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

    /**
     * Downloads the sound of a shared TikTok link into the cache folder. The
     * link goes to the public service tikwm.com, which answers with the audio
     * and video links; the sound file itself then comes straight to the phone.
     */
    public static JSObject downloadTikTokSound(Context context, String text) {
        try {
            String link = tiktokLink(text);
            if (link.isEmpty()) return error("In der geteilten Nachricht ist kein TikTok-Link.");
            JSONObject answer = getJson("https://tikwm.com/api/?url=" + URLEncoder.encode(link, "UTF-8") + "&hd=1");
            if (answer == null || answer.optInt("code", -1) != 0) {
                return error("Der TikTok-Link ließ sich nicht laden. Vielleicht ist das Video privat oder der Dienst antwortet nicht.");
            }
            JSONObject data = answer.optJSONObject("data");
            if (data == null) return error("Zu diesem TikTok kam keine Antwort.");
            JSONObject info = data.optJSONObject("music_info");
            String title = str(info, "title");
            String caption = str(data, "title");
            // The video without the TikTok sign comes first; its sound is what stays.
            // The music track is only the fallback when no video link came back.
            String video = absolute(str(data, "play"));
            if (video.isEmpty()) video = absolute(str(data, "hdplay"));
            String music = absolute(str(data, "music"));
            if (music.isEmpty()) music = absolute(str(info, "play"));
            boolean audio = video.isEmpty() && !music.isEmpty();
            String source = video.isEmpty() ? music : video;
            if (source.isEmpty()) return error("Zu diesem TikTok gibt es keinen Sound.");

            File dir = new File(context.getApplicationContext().getCacheDir(), FOLDER);
            if (!dir.exists()) dir.mkdirs();
            // The last share was copied into the sound list already.
            File[] old = dir.listFiles();
            if (old != null) {
                for (File file : old) file.delete();
            }
            File out = new File(dir, audio ? "tiktok.mp3" : "tiktok.mp4");
            if (!fetchToFile(source, out)) return error("Der Sound ließ sich nicht herunterladen.");
            JSObject result = new JSObject();
            result.put("kind", "file");
            result.put("path", out.getAbsolutePath());
            result.put("name", title.isEmpty() ? caption : title);
            result.put("text", caption);
            return result;
        } catch (Exception failure) {
            return error("Der TikTok-Sound ließ sich nicht laden.");
        }
    }

    private static JSObject error(String message) {
        JSObject result = new JSObject();
        result.put("kind", "error");
        result.put("message", message);
        return result;
    }

    /** The first TikTok link inside the shared text, or "" when there is none. */
    private static String tiktokLink(String text) {
        if (text == null) return "";
        Matcher matcher = LINK.matcher(text);
        while (matcher.find()) {
            String link = matcher.group().replaceAll("[),.;!?]+$", "");
            String host = Uri.parse(link).getHost();
            if (host == null) continue;
            host = host.toLowerCase(Locale.ROOT);
            if (host.equals("tiktok.com") || host.endsWith(".tiktok.com")) return link;
        }
        return "";
    }

    private static String str(JSONObject object, String key) {
        if (object == null || object.isNull(key)) return "";
        return object.optString(key, "").trim();
    }

    private static String absolute(String link) {
        if (link.isEmpty()) return "";
        if (link.startsWith("//")) return "https:" + link;
        if (link.startsWith("/")) return "https://tikwm.com" + link;
        return link;
    }

    private static JSONObject getJson(String url) throws IOException {
        String raw = readText(url);
        if (raw.isEmpty()) return null;
        try {
            return new JSONObject(raw);
        } catch (JSONException failure) {
            return null;
        }
    }

    private static String readText(String url) throws IOException {
        HttpURLConnection connection = (HttpURLConnection) new URL(url).openConnection();
        try {
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(25000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", UA);
            connection.setRequestProperty("Accept", "*/*");
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) return "";
            try (InputStream in = connection.getInputStream()) {
                byte[] bytes = readAll(in, 4 * 1024 * 1024);
                return bytes == null ? "" : new String(bytes, StandardCharsets.UTF_8);
            }
        } finally {
            connection.disconnect();
        }
    }

    /** Streams the file to disk; false when the server or the size says no. */
    private static boolean fetchToFile(String url, File out) {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setConnectTimeout(15000);
            connection.setReadTimeout(60000);
            connection.setInstanceFollowRedirects(true);
            connection.setRequestProperty("User-Agent", UA);
            int status = connection.getResponseCode();
            if (status < 200 || status >= 300) return false;
            long total = 0;
            try (InputStream in = connection.getInputStream(); FileOutputStream stream = new FileOutputStream(out)) {
                byte[] buffer = new byte[64 * 1024];
                int read;
                while ((read = in.read(buffer)) > 0) {
                    total += read;
                    if (total > MAX_BYTES) {
                        out.delete();
                        return false;
                    }
                    stream.write(buffer, 0, read);
                }
            }
            if (out.length() == 0) {
                out.delete();
                return false;
            }
            return true;
        } catch (Exception failure) {
            out.delete();
            return false;
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    /** Reads at most cap bytes; null when the stream is longer. */
    private static byte[] readAll(InputStream in, int cap) throws IOException {
        ByteArrayOutputStream out = new ByteArrayOutputStream();
        byte[] buffer = new byte[16 * 1024];
        int read;
        while ((read = in.read(buffer)) > 0) {
            if (out.size() + read > cap) return null;
            out.write(buffer, 0, read);
        }
        return out.toByteArray();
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
