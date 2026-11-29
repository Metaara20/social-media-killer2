package app.socialmediakiller;

import android.app.AppOpsManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Process;
import android.provider.Settings;

import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

@CapacitorPlugin(name = "Guard")
public class GuardPlugin extends Plugin {

    private boolean hasUsageAccess() {
        try {
            AppOpsManager ops = (AppOpsManager) getContext().getSystemService(Context.APP_OPS_SERVICE);
            if (ops == null) return false;
            int mode = ops.checkOpNoThrow(
                    AppOpsManager.OPSTR_GET_USAGE_STATS,
                    Process.myUid(),
                    getContext().getPackageName());
            return mode == AppOpsManager.MODE_ALLOWED;
        } catch (Exception error) {
            return false;
        }
    }

    @PluginMethod
    public void status(PluginCall call) {
        JSObject result = new JSObject();
        result.put("native", true);
        result.put("usageAccess", hasUsageAccess());
        result.put("overlay", Settings.canDrawOverlays(getContext()));
        result.put("running", GuardService.isRunning());
        call.resolve(result);
    }

    @PluginMethod
    public void openUsageSettings(PluginCall call) {
        try {
            Intent intent = new Intent(Settings.ACTION_USAGE_ACCESS_SETTINGS);
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not open the usage access settings", error);
        }
    }

    @PluginMethod
    public void openOverlaySettings(PluginCall call) {
        try {
            Intent intent = new Intent(
                    Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                    Uri.parse("package:" + getContext().getPackageName()));
            intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
            getContext().startActivity(intent);
            call.resolve();
        } catch (Exception error) {
            call.reject("Could not open the overlay settings", error);
        }
    }

    /** Pushes the ledger state to the background guard. */
    @PluginMethod
    public void configure(PluginCall call) {
        Integer allowed = call.getInt("allowedMinutes");
        Integer breakEvery = call.getInt("breakEvery");
        String packages = call.getString("packages");

        GuardService.saveConfig(
                getContext(),
                allowed == null ? 0 : allowed,
                breakEvery == null ? 0 : breakEvery,
                packages == null ? "" : packages);
        call.resolve();
    }

    @PluginMethod
    public void start(PluginCall call) {
        GuardService.start(getContext());
        call.resolve();
    }

    @PluginMethod
    public void stop(PluginCall call) {
        GuardService.stop(getContext());
        call.resolve();
    }

    /** Minutes borrowed from the lock screen; the web ledger takes them over. */
    @PluginMethod
    public void takeBorrowed(PluginCall call) {
        JSObject result = new JSObject();
        result.put("minutes", GuardService.takeBorrowed(getContext()));
        call.resolve(result);
    }
}
