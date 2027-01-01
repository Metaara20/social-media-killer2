package app.socialmediakiller;

import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import androidx.core.content.FileProvider;
import android.os.Build;
import android.os.Environment;
import android.provider.MediaStore;
import android.util.Base64;
import android.webkit.MimeTypeMap;

import com.getcapacitor.JSObject;

import java.io.File;
import java.io.FileOutputStream;
import java.io.OutputStream;
import java.util.Locale;

/**
 * Writes a sound from the app into the phone's Download folder, so the file
 * can also be used in other apps.
 */
public final class SoundFile {
    /** The folder under Download where the sounds land. */
    private static final String FOLDER = "Social Media Killer";

    private SoundFile() {}

    /** Saves base64 sound data as a file and says where it went. */
    public static JSObject save(Context context, String rawName, String rawType, String data) {
        JSObject result = new JSObject();
        String name = cleanName(rawName);
        String mime = mimeOf(rawType, name);
        byte[] bytes;
        try {
            bytes = Base64.decode(data == null ? "" : data, Base64.DEFAULT);
        } catch (Exception error) {
            result.put("ok", false);
            result.put("message", "Die Datei ließ sich nicht lesen.");
            return result;
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                ContentResolver resolver = context.getContentResolver();
                ContentValues values = new ContentValues();
                values.put(MediaStore.MediaColumns.DISPLAY_NAME, name);
                values.put(MediaStore.MediaColumns.MIME_TYPE, mime);
                values.put(MediaStore.MediaColumns.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER);
                values.put(MediaStore.MediaColumns.IS_PENDING, 1);
                Uri target = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                if (target == null) throw new IllegalStateException("no target");
                try (OutputStream out = resolver.openOutputStream(target)) {
                    if (out == null) throw new IllegalStateException("no stream");
                    out.write(bytes);
                }
                values.clear();
                values.put(MediaStore.MediaColumns.IS_PENDING, 0);
                resolver.update(target, values, null, null);
                result.put("ok", true);
                result.put("path", Environment.DIRECTORY_DOWNLOADS + "/" + FOLDER + "/" + name);
                return result;
            }
            File dir = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (dir == null) dir = new File(context.getFilesDir(), "downloads");
            //noinspection ResultOfMethodCallIgnored
            if (!dir.exists()) dir.mkdirs();
            File out = new File(dir, name);
            try (FileOutputStream stream = new FileOutputStream(out)) {
                stream.write(bytes);
            }
            result.put("ok", true);
            result.put("path", out.getAbsolutePath());
            return result;
        } catch (Exception error) {
            result.put("ok", false);
            result.put("message", "Speichern hat nicht geklappt.");
            return result;
        }
    }

    /**
     * Writes a copy into the app's own external sound folder and opens the
     * Android share sheet with a FileProvider content URI for it.
     */
    public static JSObject share(Context context, String rawName, String rawType, String data) {
        JSObject result = new JSObject();
        result.put("ok", false);
        String name = cleanName(rawName);
        String mime = mimeOf(rawType, name);
        byte[] bytes;
        try {
            bytes = Base64.decode(data == null ? "" : data, Base64.DEFAULT);
        } catch (Exception error) {
            result.put("message", "Die Datei ließ sich nicht lesen.");
            return result;
        }
        try {
            File base = context.getExternalFilesDir(Environment.DIRECTORY_DOWNLOADS);
            if (base == null) base = new File(context.getFilesDir(), "downloads");
            File dir = new File(base, FOLDER);
            //noinspection ResultOfMethodCallIgnored
            if (!dir.exists()) dir.mkdirs();
            File file = new File(dir, name);
            try (FileOutputStream stream = new FileOutputStream(file)) {
                stream.write(bytes);
            }
            Uri uri = FileProvider.getUriForFile(context, context.getPackageName() + ".fileprovider", file);
            Intent send = new Intent(Intent.ACTION_SEND);
            send.setType(mime);
            send.putExtra(Intent.EXTRA_STREAM, uri);
            send.putExtra(Intent.EXTRA_SUBJECT, name);
            send.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
            Intent chooser = Intent.createChooser(send, "Teilen");
            chooser.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            context.startActivity(chooser);
            result.put("ok", true);
            result.put("path", file.getAbsolutePath());
            result.put("uri", uri.toString());
            return result;
        } catch (Exception error) {
            result.put("message", "Teilen hat nicht geklappt.");
            return result;
        }
    }

    /** A safe file name with an extension that fits the sound. */
    static String cleanName(String raw) {
        String name = raw == null ? "" : raw.replaceAll("[\\\\/:*?\"<>|\\p{Cntrl}]+", " ").replaceAll("\\s+", " ").trim();
        if (name.isEmpty()) name = "Sound";
        if (!name.matches("(?i).*\\.[a-z0-9]{2,5}$")) name = name + ".mp3";
        if (name.length() > 80) {
            String ext = name.substring(name.lastIndexOf('.'));
            if (ext.length() > 8) ext = "";
            name = name.substring(0, 80 - ext.length()).trim() + ext;
        }
        return name;
    }

    /** The type the phone stores the file with. */
    static String mimeOf(String rawType, String name) {
        String type = rawType == null ? "" : rawType.split(";")[0].trim().toLowerCase(Locale.ROOT);
        if (type.contains("/")) return type;
        int dot = name.lastIndexOf('.');
        if (dot >= 0) {
            String known = MimeTypeMap.getSingleton().getMimeTypeFromExtension(name.substring(dot + 1).toLowerCase(Locale.ROOT));
            if (known != null && !known.isEmpty()) return known;
        }
        return "audio/mpeg";
    }
}
