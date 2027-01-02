package ir.tazesystem.app;

import android.Manifest;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;
import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import java.util.concurrent.ConcurrentLinkedQueue;

@CapacitorPlugin(name = "TazeAlerts", permissions = {
    @Permission(alias = "microphone", strings = {Manifest.permission.RECORD_AUDIO})
})
public class TazeAlertsPlugin extends Plugin {
    private static volatile TazeAlertsPlugin activeInstance = null;
    private static volatile JSObject pendingRoute = null;
    private static volatile boolean pendingOpenVoip = false;
    private static final ConcurrentLinkedQueue<String> pendingPhoneActions = new ConcurrentLinkedQueue<>();

    @Override
    public void load() {
        super.load();
        activeInstance = this;
    }

    // Wake an open conversation without sending message content across the bridge.
    static void dispatchMessageReceived(String org, String viewer) {
        TazeAlertsPlugin plugin = activeInstance;
        if (plugin == null || org == null || viewer == null) return;
        JSObject event = new JSObject();
        event.put("org", org);
        event.put("viewer", viewer);
        plugin.notifyListeners("messageReceived", event);
    }

    static void signalPending() {
        TazeAlertsPlugin plugin = activeInstance;
        if (plugin != null) plugin.notifyListeners("pending", new JSObject(), true);
    }

    static void setPendingRoute(String route, String org, String viewer) {
        JSObject obj = new JSObject();
        obj.put("route", route == null ? "" : route);
        obj.put("org", org == null ? "" : org);
        obj.put("viewer", viewer == null ? "" : viewer);
        pendingRoute = obj;
        TazeAlertsPlugin inst = activeInstance;
        if (inst != null) {
            inst.notifyListeners("openRoute", obj, true);
        }
    }

    static void setPendingOpenVoip() {
        pendingOpenVoip = true;
        TazeAlertsPlugin inst = activeInstance;
        if (inst != null) {
            JSObject obj = new JSObject();
            obj.put("action", "open_voip");
            inst.notifyListeners("openVoip", obj, true);
        }
    }

    static boolean dispatchPhoneAction(String action) {
        if (action == null || action.isEmpty()) return false;
        TazeAlertsPlugin inst = activeInstance;
        if (inst == null) return false;
        pendingPhoneActions.offer(action);
        JSObject obj = new JSObject();
        obj.put("action", action);
        inst.notifyListeners("phoneAction", obj, true);
        return true;
    }

    @PluginMethod
    public void showInboxItem(PluginCall call) {
        android.os.Bundle args = new android.os.Bundle();
        for (String key : new String[]{"org","viewer","itemId","channel","title","body","route","tag","actions","group",
                "label","sender","linkKind","linkLabel","linkBadge","linkRoute","linkUrl","avatarUrl","mediaType","mediaUrl"}) {
            args.putString(key, call.getString(key, ""));
        }
        if (args.getString("itemId").isEmpty() || !args.getString("route").startsWith("/")
                || args.getString("route").startsWith("//")) {
            call.reject("اعلان نامعتبر است");
            return;
        }
        TazeMessagingService.channels(getContext());
        TazeMessagingService.renderInbox(getContext(), args, System.currentTimeMillis());
        call.resolve();
    }

    @PluginMethod
    public void consumeRoute(PluginCall call) {
        JSObject route = pendingRoute;
        pendingRoute = null;
        call.resolve(route == null ? new JSObject() : route);
    }

    @PluginMethod
    public void consumePhoneAction(PluginCall call) {
        String action = pendingPhoneActions.poll();
        if (action != null && !action.isEmpty()) {
            JSObject res = new JSObject();
            res.put("action", action);
            call.resolve(res);
            return;
        }
        if (pendingOpenVoip) {
            pendingOpenVoip = false;
            JSObject res = new JSObject();
            res.put("action", "open_voip");
            call.resolve(res);
            return;
        }
        call.resolve(new JSObject());
    }

    @PluginMethod
    public void backgroundStatus(PluginCall call) {
        Context c = getContext();
        JSObject result = new JSObject();
        result.put(
            "restricted",
            Build.VERSION.SDK_INT >= 28 && c.getSystemService(ActivityManager.class).isBackgroundRestricted()
        );
        result.put(
            "unrestricted",
            c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName())
        );
        result.put("mode", TazePhoneService.mode);
        call.resolve(result);
    }

    @PluginMethod
    public void batterySettings(PluginCall call) {
        Context ctx = getContext();
        String pkg = ctx.getPackageName();
        PowerManager pm = ctx.getSystemService(PowerManager.class);
        if (Build.VERSION.SDK_INT >= 23 && pm != null && !pm.isIgnoringBatteryOptimizations(pkg)) {
            try {
                getActivity().startActivity(new Intent(
                    Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS,
                    Uri.parse("package:" + pkg)
                ));
                call.resolve();
                return;
            } catch (RuntimeException ignored) {
                // Fall through to the Battery Optimization list screen.
            }
        }
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS));
            call.resolve();
            return;
        } catch (RuntimeException ignored) {
            // Fall through to App Info as the final fallback.
        }
        try {
            getActivity().startActivity(new Intent(
                Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", pkg, null)
            ));
            call.resolve();
        } catch (RuntimeException unavailable) {
            call.reject("settings unavailable");
        }
    }

    @PluginMethod
    public void phoneService(PluginCall call) {
        String mode = call.getString("mode", "off");
        Intent intent = new Intent(getContext(), TazePhoneService.class);
        try {
            if ("off".equals(mode)) {
                getContext().stopService(intent);
            } else {
                boolean audio = "audio".equals(mode);
                if (audio && getPermissionState("microphone") != PermissionState.GRANTED) {
                    call.reject("microphone disabled");
                    return;
                }
                if (!audio && !TazeMessagingService.manager(getContext()).areNotificationsEnabled()) {
                    call.reject("notifications disabled");
                    return;
                }
                intent.putExtra("audio", audio);
                String caller = call.getString("caller", "");
                if (caller != null && !caller.isEmpty()) intent.putExtra("caller", caller);
                String extension = call.getString("extension", "");
                if (extension != null && !extension.isEmpty()) intent.putExtra("extension", extension);
                Double startedAt = call.getDouble("startedAtMs");
                if (startedAt != null && startedAt > 0d) intent.putExtra("startedAtMs", startedAt.longValue());
                ContextCompat.startForegroundService(getContext(), intent);
            }
            call.resolve();
        } catch (RuntimeException denied) {
            call.reject("background unavailable");
        }
    }

    @Override
    protected void handleOnDestroy() {
        if (activeInstance == this) activeInstance = null;
        getContext().stopService(new Intent(getContext(), TazePhoneService.class));
    }

    @PluginMethod
    public void microphone(PluginCall call) {
        if (getPermissionState("microphone") == PermissionState.GRANTED) onMic(call);
        else requestPermissionForAlias("microphone", call, "onMic");
    }

    @PermissionCallback
    private void onMic(PluginCall call) {
        JSObject result = new JSObject();
        result.put("granted", getPermissionState("microphone") == PermissionState.GRANTED);
        call.resolve(result);
    }

    @PluginMethod
    public void setSpeaker(PluginCall call) {
        boolean enabled = Boolean.TRUE.equals(call.getBoolean("enabled", false));
        boolean actual = TazePhoneService.setSpeaker(getContext(), enabled);
        JSObject result = new JSObject();
        result.put("enabled", actual);
        call.resolve(result);
    }

    @PluginMethod
    public void getSpeaker(PluginCall call) {
        JSObject result = new JSObject();
        result.put("enabled", TazePhoneService.isSpeakerOn(getContext()));
        call.resolve(result);
    }

    @PluginMethod
    public void ring(PluginCall call) {
        String id = call.getString("itemId", "");
        if (id.isEmpty()) {
            TazeMessagingService.manager(getContext()).cancel(TazeMessagingService.LIVE, TazeMessagingService.CALL);
        } else {
            String caller = call.getString("caller", "تماس ورودی");
            String avatarUrl = call.getString("avatarUrl", "");
            TazeMessagingService.ring(getContext(), id, caller, avatarUrl);
        }
        call.resolve();
    }

    @PluginMethod
    public void take(PluginCall call) {
        JSObject next = TazeActionActivity.pending.poll();
        call.resolve(next == null ? new JSObject() : next);
    }

    @PluginMethod
    public void dismiss(PluginCall call) {
        String tag = call.getString("tag", "");
        TazeMessagingService.manager(getContext()).cancel(tag, TazeMessagingService.MESSAGE);
        call.resolve();
    }

    @Override
    protected void handleOnResume() {
        if (!TazeActionActivity.pending.isEmpty()) {
            notifyListeners("pending", new JSObject(), true);
        }
        JSObject route = pendingRoute;
        if (route != null) {
            notifyListeners("openRoute", route, true);
        }
        if (pendingOpenVoip) {
            JSObject voipObj = new JSObject();
            voipObj.put("action", "open_voip");
            notifyListeners("openVoip", voipObj, true);
        }
        if (!pendingPhoneActions.isEmpty()) {
            JSObject actionObj = new JSObject();
            actionObj.put("action", pendingPhoneActions.peek());
            notifyListeners("phoneAction", actionObj, true);
        }
    }
}
