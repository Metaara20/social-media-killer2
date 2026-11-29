package app.socialmediakiller;

import android.app.AppOpsManager;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.net.Uri;
import android.os.Process;
import android.provider.Settings;

import com.getcapacitor.JSArray;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.CapacitorPlugin;

import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;
import java.util.TreeMap;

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

    /** The apps that appear in the launcher, so the picker shows real names. */
    @PluginMethod
    public void apps(PluginCall call) {
        try {
            PackageManager packageManager = getContext().getPackageManager();
            Intent launcher = new Intent(Intent.ACTION_MAIN);
            launcher.addCategory(Intent.CATEGORY_LAUNCHER);
            List<ResolveInfo> resolved = packageManager.queryIntentActivities(launcher, 0);
            String self = getContext().getPackageName();
            TreeMap<String, String> byPackage = new TreeMap<>();
            for (ResolveInfo info : resolved) {
                if (info.activityInfo == null) continue;
                String packageName = info.activityInfo.packageName;
                if (packageName == null || packageName.equals(self)) continue;
                String label = info.loadLabel(packageManager).toString();
                if (!byPackage.containsKey(packageName)) byPackage.put(packageName, label);
            }

            List<String[]> rows = new ArrayList<>();
            for (java.util.Map.Entry<String, String> entry : byPackage.entrySet()) {
                rows.add(new String[]{entry.getKey(), entry.getValue()});
            }
            rows.sort(Comparator.comparing(row -> row[1].toLowerCase(Locale.ROOT)));

            JSArray list = new JSArray();
            for (String[] row : rows) {
                JSObject item = new JSObject();
                item.put("package", row[0]);
                item.put("label", row[1]);
                list.put(item);
            }
            JSObject result = new JSObject();
            result.put("apps", list);
            call.resolve(result);
        } catch (Exception error) {
            call.reject("Could not list the installed apps", error);
        }
    }

    /** Pushes the watched groups and today's earned minutes to the guard. */
    @PluginMethod
    public void configure(PluginCall call) {
        String groups = call.getString("groups");
        Integer bonus = call.getInt("bonus");
        Integer breakEvery = call.getInt("breakEvery");

        GuardService.saveConfig(
                getContext(),
                groups == null ? "[]" : groups,
                bonus == null ? 0 : bonus,
                breakEvery == null ? 0 : breakEvery);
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

    /** What the guard currently sees, for the debug card in the app. */
    @PluginMethod
    public void debug(PluginCall call) {
        call.resolve(GuardService.debugSnapshot(getContext()));
    }

    /** "Train now" on the lock screen asks for the training tab once. */
    @PluginMethod
    public void takeOpenTab(PluginCall call) {
        JSObject result = new JSObject();
        result.put("tab", GuardService.takeOpenTab(getContext()));
        call.resolve(result);
    }

    /** Minutes borrowed from the lock screen; the web ledger takes them over. */
    @PluginMethod
    public void takeBorrowed(PluginCall call) {
        JSObject result = new JSObject();
        result.put("minutes", GuardService.takeBorrowed(getContext()));
        call.resolve(result);
    }
}
