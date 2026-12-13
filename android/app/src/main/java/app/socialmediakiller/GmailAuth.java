package app.socialmediakiller;

import android.content.Context;
import android.content.SharedPreferences;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.util.Base64;

import com.getcapacitor.JSObject;
import com.google.android.gms.auth.GoogleAuthUtil;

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
 * The account itself comes from Credential Manager in `GuardPlugin`. This
 * class only keeps the result and renews the token when it is old.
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

    /** The client ID from the build. Empty means: feature off. */
    static String clientId(Context context) {
        return store(context).getString(KEY_CLIENT, "").trim();
    }

    static void setClientId(Context context, String clientId) {
        String clean = clientId == null ? "" : clientId.trim();
        if (clean.equals(clientId(context))) return;
        store(context).edit().putString(KEY_CLIENT, clean).apply();
    }

    /** True only when a client ID exists. Without it nothing happens at all. */
    static boolean configured(Context context) {
        return !clientId(context).isEmpty();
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
