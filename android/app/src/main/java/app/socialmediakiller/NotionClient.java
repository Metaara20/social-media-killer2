package app.socialmediakiller;

import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;

/**
 * The one Notion call the lock screen needs: tick a Daily Plan item.
 * A page to-do block is patched with `to_do.checked = true`; a database task
 * page gets its checkbox or status property set to done. The token is sent
 * only in the Authorization header and is never logged. Success means HTTP
 * 2xx from Notion — nothing else counts.
 */
final class NotionClient {

    private static final String BASE = "https://api.notion.com/v1";
    private static final String VERSION = "2022-06-28";
    private static final int TIMEOUT_MS = 15_000;

    private NotionClient() {
    }

    static final class Error extends Exception {
        /** HTTP status, or 0 when the network or input failed. */
        final int code;

        Error(String message, int code) {
            super(message);
            this.code = code;
        }
    }

    /**
     * @param mode     "page" for a database task page, "block" for a to-do block
     * @param doneProp database mode: name of the checkbox/status property
     * @param doneType database mode: "status" or "checkbox"
     */
    static void tick(String token, String id, String mode, String doneProp, String doneType) throws Error {
        String cleanToken = token == null ? "" : token.trim();
        if (cleanToken.isEmpty()) throw new Error("Kein Notion-Token eingetragen.", 0);
        String cleanId = id == null ? "" : id.trim();
        if (cleanId.isEmpty()) throw new Error("Aufgabe ohne ID.", 0);

        String path;
        String body;
        try {
            if ("page".equals(mode)) {
                String prop = doneProp == null || doneProp.trim().isEmpty() ? "Erledigt" : doneProp.trim();
                JSONObject value = new JSONObject();
                if ("status".equals(doneType)) {
                    value.put("status", new JSONObject().put("name", "Done"));
                } else {
                    value.put("checkbox", true);
                }
                JSONObject properties = new JSONObject();
                properties.put(prop, value);
                body = new JSONObject().put("properties", properties).toString();
                path = "/pages/" + cleanId;
            } else {
                body = new JSONObject().put("to_do", new JSONObject().put("checked", true)).toString();
                path = "/blocks/" + cleanId;
            }
        } catch (Exception error) {
            throw new Error("Notion-Anfrage konnte nicht gebaut werden.", 0);
        }

        HttpURLConnection connection = null;
        try {
            connection = (HttpURLConnection) new URL(BASE + path).openConnection();
            connection.setRequestMethod("PATCH");
            connection.setConnectTimeout(TIMEOUT_MS);
            connection.setReadTimeout(TIMEOUT_MS);
            connection.setRequestProperty("Authorization", "Bearer " + cleanToken);
            connection.setRequestProperty("Notion-Version", VERSION);
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Accept", "application/json");
            connection.setDoOutput(true);
            try (OutputStream out = connection.getOutputStream()) {
                out.write(body.getBytes(StandardCharsets.UTF_8));
            }
            int code = connection.getResponseCode();
            if (code < 200 || code >= 300) {
                // Drain the error stream so the connection can be reused.
                drain(connection.getErrorStream());
                throw new Error(messageFor(code), code);
            }
            drain(connection.getInputStream());
        } catch (Error error) {
            throw error;
        } catch (Exception error) {
            throw new Error("Keine Verbindung zu Notion. Prüfe das Internet.", 0);
        } finally {
            if (connection != null) connection.disconnect();
        }
    }

    private static void drain(InputStream stream) {
        if (stream == null) return;
        try (BufferedReader reader = new BufferedReader(
                new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            while (reader.readLine() != null) {
                // discard, never log the body
            }
        } catch (Exception ignored) {
            // nothing to clean up
        }
    }

    /** Calm German lines; never a raw Notion message on screen. */
    static String messageFor(int code) {
        if (code == 401) return "Notion-Token ist ungültig. Bitte in den Einstellungen neu einfügen.";
        if (code == 403) return "Die Integration hat keinen Zugriff auf die Seite.";
        if (code == 404) return "Seite nicht gefunden. Teile sie in Notion mit der Integration.";
        if (code == 429) return "Notion ist gerade ausgelastet. Gleich noch einmal.";
        if (code >= 500) return "Notion antwortet gerade nicht.";
        return "Notion hat die Aufgabe nicht bestätigt.";
    }
}
