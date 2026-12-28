package ir.tazesystem.app;

import com.getcapacitor.*;
import com.getcapacitor.annotation.*;
import android.Manifest;

@CapacitorPlugin(name="TazeAlerts", permissions={
    @Permission(alias="microphone",strings={Manifest.permission.RECORD_AUDIO})
})
public class TazeAlertsPlugin extends Plugin {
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
