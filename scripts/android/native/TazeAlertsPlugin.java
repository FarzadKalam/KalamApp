package ir.tazesystem.app;

import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import android.Manifest;
import android.app.ActivityManager;
import android.content.Context;
import android.content.Intent;
import android.net.Uri;
import android.os.Build;
import android.os.PowerManager;
import android.provider.Settings;
import androidx.core.content.ContextCompat;

@CapacitorPlugin(name="TazeAlerts", permissions={
    @Permission(alias="microphone",strings={Manifest.permission.RECORD_AUDIO})
})
public class TazeAlertsPlugin extends Plugin {
    @PluginMethod public void backgroundStatus(PluginCall call) {
        Context c = getContext();
        JSObject result = new JSObject();
        result.put("restricted", Build.VERSION.SDK_INT >= 28 &&
            c.getSystemService(ActivityManager.class).isBackgroundRestricted());
        result.put("unrestricted", c.getSystemService(PowerManager.class).isIgnoringBatteryOptimizations(c.getPackageName()));
        result.put("mode", TazePhoneService.mode);
        call.resolve(result);
    }

    @PluginMethod public void batterySettings(PluginCall call) {
        try {
            getActivity().startActivity(new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS,
                Uri.fromParts("package", getContext().getPackageName(), null)));
            call.resolve();
        } catch (RuntimeException unavailable) { call.reject("settings unavailable"); }
    }

    @PluginMethod public void phoneService(PluginCall call) {
        String mode = call.getString("mode", "off");
        Intent intent = new Intent(getContext(), TazePhoneService.class);
        try {
            if ("off".equals(mode)) getContext().stopService(intent);
            else {
                boolean audio = "audio".equals(mode);
                if (audio && getPermissionState("microphone") != PermissionState.GRANTED) {
                    call.reject("microphone disabled");
                    return;
                }
                if (!audio && !TazeMessagingService.manager(getContext()).areNotificationsEnabled()) {
                    call.reject("notifications disabled");
                    return;
                }
                ContextCompat.startForegroundService(getContext(), intent.putExtra("audio", audio));
            }
            call.resolve();
        } catch (RuntimeException denied) { call.reject("background unavailable"); }
    }
    @Override protected void handleOnDestroy() {
        getContext().stopService(new Intent(getContext(), TazePhoneService.class));
    }
    @PluginMethod public void microphone(PluginCall call) {
        if (getPermissionState("microphone")==PermissionState.GRANTED) onMic(call);
        else requestPermissionForAlias("microphone",call,"onMic");
    }
    @PermissionCallback private void onMic(PluginCall call) {
        JSObject result=new JSObject();
        result.put("granted",getPermissionState("microphone")==PermissionState.GRANTED);
        call.resolve(result);
    }
    @PluginMethod public void ring(PluginCall call) {
        String id=call.getString("itemId","");
        if (id.isEmpty()) TazeMessagingService.manager(getContext()).cancel(TazeMessagingService.LIVE,TazeMessagingService.CALL);
        else TazeMessagingService.ring(getContext(),id,call.getString("caller","تماس ورودی"));
        call.resolve();
    }
    @PluginMethod public void take(PluginCall call) {
        JSObject next=TazeActionActivity.pending.poll();
        call.resolve(next==null ? new JSObject() : next);
    }
    @PluginMethod public void dismiss(PluginCall call) {
        String tag=call.getString("tag","");
        TazeMessagingService.manager(getContext()).cancel(tag,TazeMessagingService.MESSAGE);
        call.resolve();
    }
    @Override protected void handleOnResume() {
        if (!TazeActionActivity.pending.isEmpty()) notifyListeners("pending",new JSObject(),true);
    }
}
