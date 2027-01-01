package app.socialmediakiller;

import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.speech.RecognitionListener;
import android.speech.RecognizerIntent;
import android.speech.SpeechRecognizer;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;

import java.util.ArrayList;

/**
 * Small Vietnamese speech recognizer built on Android's own SpeechRecognizer.
 * It reports real errors and the microphone level to the app, runs one
 * recognition at a time and always destroys the recognizer afterwards.
 */
public final class VoiceListener implements RecognitionListener {

    /** Where the events go: the Capacitor plugin forwards them to JavaScript. */
    public interface Host {
        void emit(String event, JSObject data);
    }

    static final String GOOGLE_PACKAGE = "com.google.android.googlequicksearchbox";
    static final String GOOGLE_SERVICE = "com.google.android.voicesearch.serviceapi.GoogleRecognitionService";

    private static volatile String sLastError = "";
    private static volatile String sLastResult = "";

    private final Context context;
    private final Host host;
    private final Handler main = new Handler(Looper.getMainLooper());

    private SpeechRecognizer recognizer = null;
    private boolean running = false;
    private boolean finished = false;
    private float smoothed = 0f;
    private int runId = 0;

    private final Runnable onTimeout = new Runnable() {
        @Override
        public void run() {
            if (!running || finished) return;
            try {
                if (recognizer != null) recognizer.stopListening();
            } catch (Exception ignored) {
                // the recognizer already ended
            }
        }
    };

    private final Runnable onTimeoutFail = new Runnable() {
        @Override
        public void run() {
            if (!running || finished) return;
            finishError(SpeechRecognizer.ERROR_SPEECH_TIMEOUT);
        }
    };

    public VoiceListener(Context context, Host host) {
        this.context = context.getApplicationContext();
        this.host = host;
    }

    public static String lastError() {
        return sLastError;
    }

    public static String lastResult() {
        return sLastResult;
    }

    public static boolean googleInstalled(Context context) {
        try {
            context.getPackageManager().getPackageInfo(GOOGLE_PACKAGE, 0);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static boolean available(Context context) {
        try {
            if (SpeechRecognizer.isRecognitionAvailable(context)) return true;
        } catch (Exception ignored) {
            // fall through to the package check
        }
        return googleInstalled(context);
    }

    /** German reason for an Android SpeechRecognizer error code. */
    public static String reasonFor(int code) {
        switch (code) {
            case SpeechRecognizer.ERROR_NETWORK:
            case SpeechRecognizer.ERROR_NETWORK_TIMEOUT:
                return "Kein Internet für die Spracherkennung";
            case SpeechRecognizer.ERROR_NO_MATCH:
                return "Nichts verstanden";
            case SpeechRecognizer.ERROR_SPEECH_TIMEOUT:
                return "Nichts gehört";
            case SpeechRecognizer.ERROR_AUDIO:
                return "Mikrofon nicht verfügbar";
            case SpeechRecognizer.ERROR_INSUFFICIENT_PERMISSIONS:
                return "Mikrofon-Berechtigung fehlt";
            case SpeechRecognizer.ERROR_RECOGNIZER_BUSY:
                return "Erkennung ist noch beschäftigt";
            case SpeechRecognizer.ERROR_LANGUAGE_NOT_SUPPORTED:
            case SpeechRecognizer.ERROR_LANGUAGE_UNAVAILABLE:
                return "Vietnamesisch fehlt bei der Spracherkennung";
            default:
                return "Spracherkennung hat nicht geklappt";
        }
    }

    private boolean usesGoogleByDefault() {
        try {
            Intent intent = new Intent("android.speech.RecognitionService");
            ResolveInfo info = context.getPackageManager().resolveService(intent, PackageManager.MATCH_DEFAULT_ONLY);
            if (info == null || info.serviceInfo == null) return false;
            return GOOGLE_PACKAGE.equals(info.serviceInfo.packageName);
        } catch (Exception ignored) {
            return false;
        }
    }

    private SpeechRecognizer create() {
        if (googleInstalled(context) && !usesGoogleByDefault()) {
            try {
                return SpeechRecognizer.createSpeechRecognizer(
                        context, new ComponentName(GOOGLE_PACKAGE, GOOGLE_SERVICE));
            } catch (Exception ignored) {
                // the Google service has another name here: take the default
            }
        }
        return SpeechRecognizer.createSpeechRecognizer(context);
    }

    /** Starts one recognition. A running recognition is stopped first. */
    public void start(final String rawLanguage, final int maxSeconds) {
        main.post(new Runnable() {
            @Override
            public void run() {
                stopInternal();
                runId += 1;
                finished = false;
                smoothed = 0f;
                sLastError = "";
                final String language = rawLanguage == null || rawLanguage.trim().isEmpty()
                        ? "vi-VN" : rawLanguage.trim();
                if (!available(context)) {
                    emitError(-1, "Spracherkennung ist auf diesem Gerät nicht verfügbar");
                    return;
                }
                SpeechRecognizer created;
                try {
                    created = create();
                } catch (Exception error) {
                    created = null;
                }
                if (created == null) {
                    emitError(-1, "Spracherkennung ist auf diesem Gerät nicht verfügbar");
                    return;
                }
                recognizer = created;
                recognizer.setRecognitionListener(VoiceListener.this);
                running = true;
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, language);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_PREFERENCE, language);
                intent.putExtra(RecognizerIntent.EXTRA_PARTIAL_RESULTS, true);
                intent.putExtra(RecognizerIntent.EXTRA_MAX_RESULTS, 5);
                intent.putExtra(RecognizerIntent.EXTRA_PREFER_OFFLINE, false);
                intent.putExtra(RecognizerIntent.EXTRA_CALLING_PACKAGE, context.getPackageName());
                int seconds = Math.max(1, Math.min(30, maxSeconds));
                main.removeCallbacks(onTimeout);
                main.removeCallbacks(onTimeoutFail);
                main.postDelayed(onTimeout, seconds * 1000L);
                main.postDelayed(onTimeoutFail, seconds * 1000L + 1200L);
                try {
                    recognizer.startListening(intent);
                } catch (Exception error) {
                    finishError(SpeechRecognizer.ERROR_CLIENT);
                }
            }
        });
    }

    /** Stops a running recognition and frees the recognizer. */
    public void stop() {
        main.post(new Runnable() {
            @Override
            public void run() {
                stopInternal();
            }
        });
    }

    private void stopInternal() {
        runId += 1;
        running = false;
        main.removeCallbacks(onTimeout);
        main.removeCallbacks(onTimeoutFail);
        SpeechRecognizer current = recognizer;
        recognizer = null;
        if (current == null) return;
        try {
            current.setRecognitionListener(null);
        } catch (Exception ignored) {
            // already gone
        }
        try {
            current.stopListening();
        } catch (Exception ignored) {
            // not listening
        }
        try {
            current.cancel();
        } catch (Exception ignored) {
            // not listening
        }
        try {
            current.destroy();
        } catch (Exception ignored) {
            // already destroyed
        }
    }

    private void release() {
        running = false;
        main.removeCallbacks(onTimeout);
        main.removeCallbacks(onTimeoutFail);
        SpeechRecognizer current = recognizer;
        recognizer = null;
        if (current == null) return;
        try {
            current.setRecognitionListener(null);
        } catch (Exception ignored) {
            // already gone
        }
        try {
            current.destroy();
        } catch (Exception ignored) {
            // already destroyed
        }
    }

    private void emit(String event, JSObject data) {
        try {
            host.emit(event, data);
        } catch (Exception ignored) {
            // the web view is gone
        }
    }

    private void emitError(int code, String reason) {
        running = false;
        sLastError = reason;
        JSObject data = new JSObject();
        data.put("code", code);
        data.put("reason", reason);
        emit("listenError", data);
    }

    private void finishError(int code) {
        if (finished) return;
        finished = true;
        release();
        emitError(code, reasonFor(code));
    }

    private void finishResult(JSArray matches, String first) {
        if (finished) return;
        finished = true;
        running = false;
        release();
        sLastResult = first == null ? "" : first;
        JSObject data = new JSObject();
        data.put("matches", matches);
        emit("listenResult", data);
    }

    /* ------------------------------------------------------- RecognitionListener */

    @Override
    public void onReadyForSpeech(Bundle params) {
        if (!running || finished) return;
        emit("listenReady", new JSObject());
    }

    @Override
    public void onBeginningOfSpeech() {
        // the level events carry everything the app needs
    }

    @Override
    public void onRmsChanged(float rmsdB) {
        if (!running || finished) return;
        float normal = (rmsdB + 2f) / 12f;
        if (normal < 0f) normal = 0f;
        if (normal > 1f) normal = 1f;
        smoothed = smoothed * 0.65f + normal * 0.35f;
        JSObject data = new JSObject();
        data.put("rms", smoothed);
        emit("listenLevel", data);
    }

    @Override
    public void onBufferReceived(byte[] buffer) {
        // not needed
    }

    @Override
    public void onEndOfSpeech() {
        // results or an error follow
    }

    @Override
    public void onError(int error) {
        if (finished) return;
        finishError(error);
    }

    @Override
    public void onResults(Bundle results) {
        if (finished) return;
        ArrayList<String> list = results == null
                ? null : results.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        JSArray matches = new JSArray();
        String first = "";
        if (list != null) {
            for (String item : list) {
                String text = item == null ? "" : item.trim();
                if (text.isEmpty()) continue;
                if (first.isEmpty()) first = text;
                matches.put(text);
            }
        }
        if (matches.length() == 0) {
            finishError(SpeechRecognizer.ERROR_NO_MATCH);
            return;
        }
        finishResult(matches, first);
    }

    @Override
    public void onPartialResults(Bundle partialResults) {
        if (!running || finished || partialResults == null) return;
        ArrayList<String> list = partialResults.getStringArrayList(SpeechRecognizer.RESULTS_RECOGNITION);
        if (list == null || list.isEmpty()) return;
        String text = list.get(0) == null ? "" : list.get(0).trim();
        if (text.isEmpty()) return;
        JSObject data = new JSObject();
        data.put("text", text);
        emit("listenPartial", data);
    }

    @Override
    public void onEvent(int eventType, Bundle params) {
        // not needed
    }
}
