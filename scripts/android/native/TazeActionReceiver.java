package ir.tazesystem.app;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.widget.Toast;
import androidx.core.app.RemoteInput;
import java.io.BufferedReader;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import org.json.JSONObject;

// Executes silent background notification actions without launching MainActivity.
// NEVER calls startActivity() (complies with Android 12-15 notification trampoline rules).
public final class TazeActionReceiver extends BroadcastReceiver {
    private static final ExecutorService EXECUTOR = Executors.newFixedThreadPool(2);
    private static final Handler MAIN = new Handler(Looper.getMainLooper());

    @Override
    public void onReceive(Context context, Intent intent) {
        if (intent == null) return;
        final String action = intent.getAction();
        if (action == null) return;
        final Context appContext = context.getApplicationContext();

        if ("hangup_call".equals(action)) {
            boolean dispatched = TazeAlertsPlugin.dispatchPhoneAction("hangup");
            if (!dispatched) {
                appContext.stopService(new Intent(appContext, TazePhoneService.class));
            }
            return;
        }

        if ("stop_standby".equals(action)) {
            appContext.stopService(new Intent(appContext, TazePhoneService.class));
            TazeAlertsPlugin.dispatchPhoneAction("stop_standby");
            return;
        }

        if (!"read".equals(action) && !"like".equals(action) && !"reply".equals(action)) {
            return;
        }

        final String actionToken = safe(intent.getStringExtra("actionToken"));
        final String tag = safe(intent.getStringExtra("tag"));
        String replyText = "";
        if ("reply".equals(action)) {
            Bundle input = RemoteInput.getResultsFromIntent(intent);
            if (input != null) {
                replyText = String.valueOf(input.getCharSequence("text", "")).trim();
            }
            if (replyText.isEmpty()) {
                showToast(appContext, "متن پاسخ خالی است.");
                return;
            }
        }

        final String baseUrl = safe(TazeRuntimeConfig.SUPABASE_URL).replaceAll("/+$", "");
        final String anonKey = safe(TazeRuntimeConfig.SUPABASE_ANON_KEY);
        if (actionToken.isEmpty() || !baseUrl.startsWith("https://")) {
            showToast(appContext, "انجام اقدام در پس‌زمینه ممکن نبود.");
            return;
        }

        final PendingResult pendingResult = goAsync();
        final String finalReplyText = replyText;
        EXECUTOR.execute(() -> {
            HttpURLConnection conn = null;
            try {
                JSONObject payload = new JSONObject();
                payload.put("action", "native_action");
                payload.put("actionToken", actionToken);
                payload.put("kind", action);
                if ("reply".equals(action)) {
                    payload.put("text", finalReplyText);
                }

                URL url = new URL(baseUrl + "/functions/v1/web-push");
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(5000);
                conn.setReadTimeout(8000);
                conn.setDoOutput(true);
                conn.setInstanceFollowRedirects(false);
                conn.setRequestProperty("Content-Type", "application/json; charset=utf-8");
                if (!anonKey.isEmpty()) {
                    conn.setRequestProperty("apikey", anonKey);
                    conn.setRequestProperty("Authorization", "Bearer " + anonKey);
                }

                byte[] bodyBytes = payload.toString().getBytes(StandardCharsets.UTF_8);
                conn.setFixedLengthStreamingMode(bodyBytes.length);
                try (OutputStream out = conn.getOutputStream()) {
                    out.write(bodyBytes);
                }

                int status = conn.getResponseCode();
                String respText = readStream(status >= 200 && status < 300 ? conn.getInputStream() : conn.getErrorStream());
                boolean ok = false;
                if (status >= 200 && status < 300 && !respText.isEmpty()) {
                    JSONObject respJson = new JSONObject(respText);
                    ok = respJson.optBoolean("success", false);
                }

                if (ok) {
                    if (!tag.isEmpty()) {
                        TazeMessagingService.manager(appContext).cancel(tag, TazeMessagingService.MESSAGE);
                    }
                    if ("like".equals(action)) {
                        showToast(appContext, "پیام پسندیده شد");
                    } else if ("reply".equals(action)) {
                        showToast(appContext, "پاسخ ارسال شد");
                    }
                } else if ("reply".equals(action)) {
                    showToast(appContext, "ارسال پاسخ ناموفق بود؛ داخل برنامه بررسی کنید");
                } else {
                    showToast(appContext, "انجام اقدام ناموفق بود؛ اتصال اینترنت را بررسی کنید");
                }
            } catch (Exception ignored) {
                if ("reply".equals(action)) {
                    showToast(appContext, "ارسال پاسخ ناموفق بود؛ اتصال اینترنت را بررسی کنید");
                } else {
                    showToast(appContext, "انجام اقدام ناموفق بود؛ اتصال اینترنت را بررسی کنید");
                }
            } finally {
                if (conn != null) {
                    conn.disconnect();
                }
                pendingResult.finish();
            }
        });
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }

    private static String readStream(InputStream stream) {
        if (stream == null) return "";
        StringBuilder sb = new StringBuilder();
        try (BufferedReader reader = new BufferedReader(new InputStreamReader(stream, StandardCharsets.UTF_8))) {
            char[] buf = new char[1024];
            int n;
            int total = 0;
            while ((n = reader.read(buf)) != -1 && total < 4096) {
                sb.append(buf, 0, n);
                total += n;
            }
        } catch (Exception ignored) {
            return "";
        }
        return sb.toString();
    }

    private static void showToast(Context context, String message) {
        MAIN.post(() -> Toast.makeText(context, message, Toast.LENGTH_SHORT).show());
    }
}
