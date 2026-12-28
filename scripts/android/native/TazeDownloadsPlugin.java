package ir.tazesystem.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import androidx.activity.result.ActivityResult;
import com.getcapacitor.JSObject;
import com.getcapacitor.Plugin;
import com.getcapacitor.PluginCall;
import com.getcapacitor.PluginMethod;
import com.getcapacitor.annotation.ActivityCallback;
import com.getcapacitor.annotation.CapacitorPlugin;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URL;
import javax.net.ssl.HttpsURLConnection;
import java.util.concurrent.atomic.AtomicBoolean;

@CapacitorPlugin(name="TazeDownloads")
public class TazeDownloadsPlugin extends Plugin {
    private final AtomicBoolean pending = new AtomicBoolean();

    @PluginMethod public void save(PluginCall call) {
        if (!pending.compareAndSet(false,true)) { call.reject("busy"); return; }
        Intent picker = new Intent(Intent.ACTION_CREATE_DOCUMENT)
            .addCategory(Intent.CATEGORY_OPENABLE)
            .setType(call.getString("mime","application/octet-stream"))
            .putExtra(Intent.EXTRA_TITLE,call.getString("name","attachment"));
        try { startActivityForResult(call,picker,"onDestination"); }
        catch (RuntimeException error) { pending.set(false); call.reject("picker"); }
    }

    @ActivityCallback private void onDestination(PluginCall call, ActivityResult result) {
        if (call == null) { pending.set(false); return; }
        Uri uri = result.getData()==null ? null : result.getData().getData();
        if (result.getResultCode()!=Activity.RESULT_OK || uri==null) {
            pending.set(false);
            JSObject response=new JSObject(); response.put("saved",false); call.resolve(response);
            return;
        }
        new Thread(()->{
            HttpsURLConnection connection=null;
            try {
                String inline=call.getString("base64");
                InputStream stream;
                if (inline!=null) {
                    stream=new java.io.ByteArrayInputStream(android.util.Base64.decode(inline,android.util.Base64.DEFAULT));
                } else {
                    URL url=new URL(call.getString("url",""));
                    if (!"https".equals(url.getProtocol()) || url.getUserInfo()!=null) throw new java.io.IOException();
                    connection=(HttpsURLConnection)url.openConnection();
                    connection.setConnectTimeout(15000);
                    connection.setReadTimeout(45000);
                    if(connection.getResponseCode()!=200 || String.valueOf(connection.getContentType()).startsWith("text/html"))
                        throw new java.io.IOException();
                    stream=connection.getInputStream();
                }
                try(InputStream in=stream; OutputStream out=getContext().getContentResolver().openOutputStream(uri,"w")) {
                    if(out==null) throw new java.io.IOException();
                    byte[] buf=new byte[65536];
                    int count;
                    long bytes=0;
                    while((count=in.read(buf))!=-1) { out.write(buf,0,count); bytes+=count; }
                    if(bytes==0) throw new java.io.IOException();
                }
                JSObject response=new JSObject(); response.put("saved",true); call.resolve(response);
            } catch(Exception error) {
                call.reject("save failed");
            } finally {
                if(connection!=null) connection.disconnect();
                pending.set(false);
            }
        },"AttachmentSave").start();
    }
}
