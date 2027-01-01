package app.socialmediakiller;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.google.android.gms.auth.GoogleAuthUtil;
import com.google.android.gms.auth.UserRecoverableAuthException;
import com.google.android.gms.common.api.ApiException;

import java.nio.charset.StandardCharsets;
import java.security.KeyStore;

import javax.crypto.Cipher;
import javax.crypto.KeyGenerator;
import javax.crypto.SecretKey;
import javax.crypto.spec.GCMParameterSpec;

/**
 * The Gmail access token, encrypted with a key that never leaves the Android
 * Keystore. Only cipher text reaches the app's store. No token and no mail
 * text is ever logged.
 *
 * The sign-in runs through the Google Identity Authorization API in
 * `GuardPlugin`. This class only keeps the result and renews the token.
 */
final class GmailAuth {

    /** Read, archive and move to trash — never a permanent delete. */
    static final String SCOPE = "oauth2:https://www.googleapis.com/auth/gmail.modify";

    private static final String STORE = "gmail_secure";
    private static final String ALIAS = "gmail-token-key";
    private static final String KEY_TOKEN = "token";
    private static final String KEY_EMAIL = "email";
    private static final String KEY_EXPIRES = "expires";
    private static final String KEY_CLIENT = "client";
    /** An access token lives one hour; renew it a little earlier. */
    private static final long LIFETIME_MS = 55L * 60L * 1000L;

    private GmailAuth() {
    }

    private static SharedPreferences store(Context context) {
        return context.getSharedPreferences(STORE, Context.MODE_PRIVATE);
    }

    /** An old Web client ID from earlier builds. The sign-in no longer needs one. */
    static String clientId(Context context) {
        return store(context).getString(KEY_CLIENT, "").trim();
    }

    static void setClientId(Context context, String clientId) {
        String clean = clientId == null ? "" : clientId.trim();
        if (clean.equals(clientId(context))) return;
        store(context).edit().putString(KEY_CLIENT, clean).apply();
    }

    /**
     * True on Android: Google recognises the app by package name and signing
     * SHA-1 (Android OAuth client). No client ID is needed in the build.
     */
    static boolean configured(Context context) {
        return true;
    }

    /** True when an account is stored and a token can be renewed. */
    static boolean connected(Context context) {
        return configured(context) && !email(context).isEmpty();
    }

    static String email(Context context) {
        return store(context).getString(KEY_EMAIL, "").trim();
    }

    static JSObject status(Context context) {
        JSObject result = new JSObject();
        result.put("configured", configured(context));
        result.put("connected", connected(context));
        result.put("email", email(context));
        return result;
    }

    static void save(Context context, String email, String token) {
        String secret = encrypt(token);
        if (secret == null) return;
        store(context).edit()
                .putString(KEY_TOKEN, secret)
                .putString(KEY_EMAIL, email == null ? "" : email.trim())
                .putLong(KEY_EXPIRES, System.currentTimeMillis() + LIFETIME_MS)
                .apply();
    }

    /** The stored token, or null when it is missing or about to expire. */
    static String cachedToken(Context context) {
        SharedPreferences prefs = store(context);
        String secret = prefs.getString(KEY_TOKEN, "");
        if (secret.isEmpty()) return null;
        if (prefs.getLong(KEY_EXPIRES, 0) < System.currentTimeMillis() + 60_000L) return null;
        return decrypt(secret);
    }

    /**
     * A token for a background request. Renews it when needed. Returns null
     * when Google wants the person to sign in again; callers show a calm
     * message instead of retrying forever.
     * The sign-in itself uses the Google Identity Authorization API; this
     * silent renewal keeps GoogleAuthUtil because it needs no Activity.
     */
    static String freshToken(Context context) {
        String cached = cachedToken(context);
        if (cached != null) return cached;
        String account = email(context);
        if (account.isEmpty() || !configured(context)) return null;
        try {
            String token = GoogleAuthUtil.getToken(context, account, SCOPE);
            if (token == null || token.isEmpty()) return null;
            save(context, account, token);
            return token;
        } catch (Exception error) {
            // Consent, network or revoked access: the app asks to reconnect.
            return null;
        }
    }

    /**
     * Shown when Google closes its screen without a clear answer. Google Play
     * services also does this when it rejects the app after the account was
     * picked (wrong package name, SHA-1 or OAuth client).
     */
    static String cancelled() {
        return "Google hat die Anmeldung abgebrochen. Wenn du nicht selbst abgebrochen hast: "
                + "In Google Cloud müssen Paketname und SHA-1 zum Android-Client passen "
                + "und deine Adresse muss bei den Testnutzern stehen.";
    }

    /**
     * A short reason for a failed Google call. The numbers come from Google
     * Play services (10 = developer error, 12500 = sign-in failed).
     */
    static String reason(Throwable error) {
        if (error == null) return "Google hat nicht geantwortet.";
        if (error instanceof ApiException) {
            int code = ((ApiException) error).getStatusCode();
            if (code == 10) return "10: Developer error: Paketname oder SHA-1 passt nicht zum Android-Client.";
            if (code == 12501) return "Google-Anmeldung abgebrochen.";
            if (code == 12500) return "12500: Google-Anmeldung nicht möglich. Google-Konto und Play-Dienste prüfen.";
            if (code == 12502) return "Google-Anmeldung läuft noch. Gleich noch einmal.";
            if (code == 7) return "Keine Verbindung zu Google.";
        }
        String raw = error.getMessage() == null ? "" : error.getMessage();
        String lower = raw.toLowerCase(java.util.Locale.ROOT);
        if (error instanceof UserRecoverableAuthException) {
            return "Zustimmung fehlt: „Google verbinden“ erneut tippen.";
        }
        if (lower.contains("10:") || lower.contains("developer error")) {
            return "10: Developer error = SHA-1 oder Paketname passt nicht zum Android-Client.";
        }
        if (lower.contains("12500")) {
            return "12500: Google-Anmeldung nicht möglich. Google-Konto und Play-Dienste prüfen.";
        }
        if (lower.contains("12501")) return "Google-Anmeldung abgebrochen.";
        if (lower.contains("12502")) return "Google-Anmeldung läuft noch. Gleich noch einmal.";
        if (lower.contains("network") || lower.startsWith("7:")) return "Keine Verbindung zu Google.";
        if (lower.contains("403") || lower.contains("access not configured")) {
            return "403 access not configured: Gmail API aktivieren und Testnutzer prüfen.";
        }
        if (lower.contains("invalid_client") || lower.contains("deleted_client")) {
            return "Google kennt die App nicht: Android-Client mit Paketname und SHA-1 prüfen.";
        }
        return "Google meldet einen Fehler. Bitte neu verbinden.";
    }

    /**
     * Step-by-step check of the Google connection. Never returns a token:
     * only the result and a short reason for each step.
     */
    static JSArray diagnose(Context context) {
        JSArray steps = new JSArray();
        steps.put(step("app", "Android-App bei Google", true,
                "Die App wird über Paketname und SHA-1 erkannt. Ob das passt, zeigt erst die Anmeldung."));

        String email = email(context);
        steps.put(step("account", "Google-Konto gewählt", !email.isEmpty(),
                email.isEmpty() ? "Kein Konto gewählt. Tippe auf „Google verbinden“." : "Konto: " + email));

        String token = null;
        String tokenDetail = "";
        if (email.isEmpty()) {
            tokenDetail = "Ohne Konto nicht möglich.";
        } else {
            token = cachedToken(context);
            if (token == null) {
                try {
                    token = GoogleAuthUtil.getToken(context, email, SCOPE);
                    if (token != null && !token.isEmpty()) save(context, email, token);
                    else token = null;
                } catch (Exception error) {
                    token = null;
                    tokenDetail = reason(error);
                }
            }
        }
        boolean haveToken = token != null && !token.isEmpty();
        steps.put(step("consent", "Zustimmung für Gmail", haveToken,
                haveToken ? "Erteilt."
                        : (tokenDetail.isEmpty() ? "Noch keine Zustimmung. Tippe auf „Google verbinden“." : tokenDetail)));
        steps.put(step("token", "Zugriffstoken erhalten", haveToken,
                haveToken ? "Token erhalten (wird nicht angezeigt)."
                        : (tokenDetail.isEmpty() ? "Kein Token erhalten." : tokenDetail)));

        boolean profileOk = false;
        String profileDetail;
        if (!haveToken) {
            profileDetail = "Ohne Token nicht möglich.";
        } else {
            try {
                String who = GmailClient.profile(token);
                profileOk = true;
                profileDetail = "Profil gelesen" + (who.isEmpty() ? "." : ": " + who);
            } catch (GmailClient.Error error) {
                if (error.code == 403) {
                    profileDetail = "403 access not configured: Gmail API aktivieren, Testnutzer und Bereich gmail.modify prüfen.";
                } else if (error.code == 401) {
                    profileDetail = "401: Token ungültig oder abgelaufen. Bitte neu verbinden.";
                } else if (error.code == 0) {
                    profileDetail = "Offline oder keine Verbindung zu Google.";
                } else {
                    profileDetail = "HTTP " + error.code + ": " + error.getMessage();
                }
            } catch (Exception error) {
                profileDetail = "Profil-Aufruf fehlgeschlagen.";
            }
        }
        steps.put(step("profile", "Gmail-Profil (GET users/me/profile)", profileOk, profileDetail));
        return steps;
    }

    private static JSObject step(String key, String label, boolean ok, String detail) {
        JSObject item = new JSObject();
        item.put("key", key);
        item.put("label", label);
        item.put("ok", ok);
        item.put("detail", detail);
        return item;
    }

    /** Sign out: drop the token and try to revoke it at Google. */
    static void clear(Context context) {
        String account = email(context);
        String token = cachedToken(context);
        store(context).edit()
                .remove(KEY_TOKEN)
                .remove(KEY_EMAIL)
                .remove(KEY_EXPIRES)
                .apply();
        if (account.isEmpty() || token == null) return;
        final Context app = context.getApplicationContext();
        final String doomed = token;
        // Revoking a token is a network call; never do it on the main thread.
        new Thread(() -> {
            try {
                GoogleAuthUtil.clearToken(app, doomed);
            } catch (Exception ignored) {
                // the token is gone from this device either way
            }
        }, "gmail-sign-out").start();
    }

    /* --------------------------------------------------------- encryption */

    private static SecretKey key() throws Exception {
        KeyStore keyStore = KeyStore.getInstance("AndroidKeyStore");
        keyStore.load(null);
        if (!keyStore.containsAlias(ALIAS)) {
            KeyGenerator generator = KeyGenerator.getInstance(
                    KeyProperties.KEY_ALGORITHM_AES, "AndroidKeyStore");
            generator.init(new KeyGenParameterSpec.Builder(
                    ALIAS,
                    KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT)
                    .setBlockModes(KeyProperties.BLOCK_MODE_GCM)
                    .setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE)
                    .setKeySize(256)
                    .build());
            generator.generateKey();
        }
        return (SecretKey) keyStore.getKey(ALIAS, null);
    }

    /** iv:cipher, both Base64. Null when the Keystore is not usable. */
    private static String encrypt(String plain) {
        if (plain == null || plain.isEmpty()) return null;
        try {
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.ENCRYPT_MODE, key());
            byte[] iv = cipher.getIV();
            byte[] data = cipher.doFinal(plain.getBytes(StandardCharsets.UTF_8));
            return Base64.encodeToString(iv, Base64.NO_WRAP) + ":"
                    + Base64.encodeToString(data, Base64.NO_WRAP);
        } catch (Exception error) {
            return null;
        }
    }

    private static String decrypt(String secret) {
        try {
            int split = secret.indexOf(':');
            if (split <= 0) return null;
            byte[] iv = Base64.decode(secret.substring(0, split), Base64.NO_WRAP);
            byte[] data = Base64.decode(secret.substring(split + 1), Base64.NO_WRAP);
            Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding");
            cipher.init(Cipher.DECRYPT_MODE, key(), new GCMParameterSpec(128, iv));
            return new String(cipher.doFinal(data), StandardCharsets.UTF_8);
        } catch (Exception error) {
            return null;
        }
    }
}
