package app.socialmediakiller;

import android.Manifest;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;
import android.os.Bundle;

import com.getcapacitor.BridgeActivity;

import java.util.ArrayList;
import java.util.List;

public class MainActivity extends BridgeActivity {
    private static final int PERMISSION_REQUEST = 4711;

    @Override
    public void onCreate(Bundle savedInstanceState) {
        registerPlugin(GuardPlugin.class);
        super.onCreate(savedInstanceState);
        handleTrainRequest(getIntent());
        handleShare(getIntent());
        handleShortcut(getIntent());
        askForCamera();
    }

    /** The notification's "Trainieren" action opens the camera tab. */
    @Override
    public void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        handleTrainRequest(intent);
        handleShare(intent);
        handleShortcut(intent);
    }

    /**
     * A long-press shortcut on the app icon ("Trainieren", "Zeit holen") asks
     * for a tab through the same request the lock screen uses. The web layer
     * reads it (takeOpenTab) and opens the tab or the "Zeit holen" choice.
     */
    private void handleShortcut(Intent intent) {
        if (intent == null) return;
        String shortcut = intent.getStringExtra("shortcut");
        if (shortcut == null || shortcut.isEmpty()) return;
        // The same intent comes back when Android restores the activity; take it once.
        intent.removeExtra("shortcut");
        if ("train".equals(shortcut)) GuardService.requestTab(this, "train");
        else if ("zeit".equals(shortcut)) GuardService.requestTab(this, "zeit");
    }

    /** A video or sound shared from another app (e.g. TikTok) opens the sound area. */
    private void handleShare(Intent intent) {
        if (intent == null || !Intent.ACTION_SEND.equals(intent.getAction())) return;
        // The same intent comes back when Android restores the activity; take it once.
        if (intent.getBooleanExtra("shareOffered", false)) return;
        intent.putExtra("shareOffered", true);
        SharedMedia.offer(this, intent);
        GuardService.requestTab(this, "sounds");
    }

    private void handleTrainRequest(Intent intent) {
        if (intent == null || !intent.getBooleanExtra("train", false)) return;
        intent.removeExtra("train");
        GuardService.requestTab(this, "train");
    }

    /**
     * Capacitor only forwards the camera to the web view once the app itself
     * holds the permission, so ask for it up front instead of failing silently.
     */
    private void askForCamera() {
        List<String> missing = new ArrayList<>();
        if (checkSelfPermission(Manifest.permission.CAMERA) != PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.CAMERA);
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU
                && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            missing.add(Manifest.permission.POST_NOTIFICATIONS);
        }
        if (missing.isEmpty()) return;
        requestPermissions(missing.toArray(new String[0]), PERMISSION_REQUEST);
    }
}
