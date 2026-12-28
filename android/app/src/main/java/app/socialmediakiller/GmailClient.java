package app.socialmediakiller;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.List;

/**
 * The few Gmail calls the app needs. Only metadata is read: sender, subject,
 * date and the one-line preview that Gmail itself returns. No body is stored.
 * "Delete" is always a move to the trash; nothing is ever removed for good.
 */
final class GmailClient {

    private static final String BASE = "https://gmail.googleapis.com/gmail/v1/users/me";
    private static final int TIMEOUT_MS = 15_000;

    private GmailClient() {
    }

    static final class Error extends Exception {
        /** HTTP status, or 0 when the network failed. */
        final int code;

        Error(String message, int code) {
            super(message);
            this.code = code;
        }
    }

    static final class Mail {
        final String id;
        final String from;
        final String subject;
        final String snippet;
        final String date;

        Mail(String id, String from, String subject, String snippet, String date) {
            this.id = id;
            this.from = from;
            this.subject = subject;
            this.snippet = snippet;
            this.date = date;
        }
    }

    /** GET /profile: the address of the connected account. Used by the check only. */
    static String profile(String token) throws Error {
        JSONObject answer = get(token, BASE + "/profile");
        return answer.optString("emailAddress", "");
    }

    /** Newest first, only the headers the card shows. */
    static List<Mail> list(String token, String query, int max) throws Error {
        String url = BASE + "/messages?maxResults=" + Math.max(1, Math.min(25, max))
                + "&q=" + URLEncoder.encode(query == null ? "in:inbox" : query, StandardCharsets.UTF_8);
        JSONObject answer = get(token, url);
        JSONArray rows = answer.optJSONArray("messages");
        List<Mail> mails = new ArrayList<>();
        if (rows == null) return mails;
        for (int index = 0; index < rows.length() && mails.size() < max; index++) {
            JSONObject row = rows.optJSONObject(index);
            String id = row == null ? "" : row.optString("id", "");
            if (id.isEmpty()) continue;
            try {
                mails.add(read(token, id));
            } catch (Error error) {
                // One vanished mail must not empty the whole list.
                if (error.code == 401) throw error;
            }
        }
        return mails;
    }

    private static Mail read(String token, String id) throws Error {
        String url = BASE + "/messages/" + id
                + "?format=metadata&metadataHeaders=From&metadataHeaders=Subject&metadataHeaders=Date";
        JSONObject answer = get(token, url);
        String from = "";
        String subject = "";
        String date = "";
        JSONObject payload = answer.optJSONObject("payload");
        JSONArray headers = payload == null ? null : payload.optJSONArray("headers");
        if (headers != null) {
            for (int index = 0; index < headers.length(); index++) {
                JSONObject header = headers.optJSONObject(index);
                if (header == null) continue;
                String name = header.optString("name", "");
                String value = header.optString("value", "");
                if ("From".equalsIgnoreCase(name)) from = value;
                else if ("Subject".equalsIgnoreCase(name)) subject = value;
                else if ("Date".equalsIgnoreCase(name)) date = value;
            }
        }
        String snippet = " " + answer.optString("snippet", "") + " ";
        snippet = snippet.replaceAll("\\s+", " ").trim();
        return new Mail(id, from, subject, snippet, date);
    }

    /** Move to the trash. Never a permanent delete. */
    static void trash(String token, String id) throws Error {
        post(token, BASE + "/messages/" + id + "/trash", null);
    }

    static void untrash(String token, String id) throws Error {
        post(token, BASE + "/messages/" + id + "/untrash", null);
    }

    /** Archive: take the mail out of the inbox, keep it in "All Mail". */
    static void archive(String token, String id) throws Error {
        post(token, BASE + "/messages/" + id + "/modify", "{\"removeLabelIds\":[\"INBOX\"]}");
    }

    /** Undo of an archive. */
    static void restore(String token, String id) throws Error {
        post(token, BASE + "/messages/" + id + "/modify", "{\"addLabelIds\":[\"INBOX\"]}");
    }

    /* --------------------------------------------------------------- http */

    private static JSONObject get(String token, String url) throws Error {
        return request(token, url, "GET", null);
    }

    private static JSONObject post(String token, String url, String body) throws Error {
        return request(token, url, "POST", body);
    }

    private static JSONObject request(String token, String url, String method, String body) throws Error {
        Error last = null;
        // Only a rate limit is retried, and only once.
        for (int attempt = 0; attempt < 2; attempt++) {
            try {
                return once(token, url, method, body);
            } catch (Error error) {
                last = error;
                if (error.code != 429 || attempt == 1) throw error;
                try {
                    Thread.sleep(2_000L);
                } catch (InterruptedException stopped) {
                    Thread.currentThread().interrupt();
                    throw error;
                }
            }
        }
        throw last == null ? new Error("Keine Verbindung zu Google.", 0) : last;
    }

    private static JSONObject once(String token, String url, String method, String body) throws Error {
        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(url).openConnection();
            connection.setRequestMethod(method);
            connection.setConnectTimeout(TIMEOUT_MS);
            connection.setReadTimeout(TIMEOUT_MS);
            connection.setRequestProperty("Authorization", "Bearer " + token);
            connection.setRequestProperty("Accept", "application/json");
            if (body != null) {
                connection.setDoOutput(true);
                connection.setRequestProperty("Content-Type", "application/json");
                try (OutputStream out = connection.getOutputStream()) {
                    out.write(body.getBytes(StandardCharsets.UTF_8));
                }
            }
            int code = connection.getResponseCode();
            if (code == 204) return new JSONObject();
            InputStream stream = code >= 200 && code < 300
                    ? connection.getInputStream()
                    : connection.getErrorStream();
            String text = readAll(stream);
            if (code < 200 || code >= 300) {
                throw new Error(messageFor(code), code);
            }
            return text.isEmpty() ? new JSONObject() : new JSONObject(text);
        } catch (Error error) {
            throw error;
        } catch (Exception error) {
            throw new Error("Keine Verbindung zu Google.", 0);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static String readAll(InputStream stream) {
        if (stream == null) return "";
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            StringBuilder text = new StringBuilder();
            String line;
            while ((line = reader.readLine()) != null) text.append(line);
            return text.toString();
        } catch (Exception error) {
            return "";
        }
    }

    /** Calm German lines; never a raw Google message on screen. */
    private static String messageFor(int code) {
        if (code == 401) return "Google meldet: bitte neu anmelden.";
        if (code == 403) return "Gmail erlaubt diese Aktion nicht.";
        if (code == 404) return "Die Mail gibt es nicht mehr.";
        if (code == 429) return "Gmail ist gerade ausgelastet. Später noch einmal.";
        if (code >= 500) return "Gmail antwortet gerade nicht.";
        return "Gmail hat die Anfrage abgelehnt.";
    }
}
