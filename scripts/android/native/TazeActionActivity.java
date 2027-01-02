package ir.tazesystem.app;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.os.Bundle;
import androidx.core.app.RemoteInput;
import com.getcapacitor.JSObject;
import java.util.concurrent.ConcurrentLinkedQueue;

// Private activity: only explicit PendingIntents created by this app enter here.
// Handles external open_link directly without opening MainActivity, plus legacy
// +alerts1 fallback actions, bot replies, and incoming call answer/decline.
public class TazeActionActivity extends Activity {
    static final ConcurrentLinkedQueue<JSObject> pending = new ConcurrentLinkedQueue<>();

    static void enqueueRead(Intent intent) {
        String itemId = intent.getStringExtra("itemId");
        if (itemId == null || itemId.isEmpty()) return;
        JSObject row = new JSObject();
        for (String key : new String[]{"org","viewer","itemId"}) {
            row.put(key, intent.getStringExtra(key));
        }
        row.put("action", "read");
        row.put("tag", intent.getStringExtra("tag"));
        pending.offer(row);
        TazeAlertsPlugin.signalPending();
    }

    @Override
    protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state == null) {
            Intent intent = getIntent();
            String action = intent != null ? intent.getAction() : null;
            if ("ir.tazesystem.app.OPEN_ROUTE".equals(action)) {
                // A private PendingIntent can acknowledge an inbox item. Exported deep links cannot.
                enqueueRead(intent);
                Intent target = new Intent(this, MainActivity.class).setAction(action)
                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
                for (String key : new String[]{"route", "org", "viewer", "cancelTag", "itemId"}) {
                    target.putExtra(key, intent.getStringExtra(key));
                }
                startActivity(target);
                finish();
                return;
            }
            if ("open_link".equals(action)) {
                String tag = intent.getStringExtra("tag");
                String linkUrl = intent.getStringExtra("linkUrl");
                if (tag != null && !tag.isEmpty()) {
                    TazeMessagingService.manager(this).cancel(tag, TazeMessagingService.MESSAGE);
                }
                if (linkUrl != null && (linkUrl.startsWith("https://") || linkUrl.startsWith("http://"))) {
                    try {
                        enqueueRead(intent);
                        startActivity(new Intent(Intent.ACTION_VIEW, Uri.parse(linkUrl))
                            .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK));
                    } catch (RuntimeException ignored) {
                        // Ignore if no browser handler is installed.
                    }
                }
                finish();
                return;
            }

            if (intent != null) {
                JSObject row = new JSObject();
                for (String key : new String[]{"org", "viewer", "itemId", "tag", "route"}) {
                    row.put(key, intent.getStringExtra(key));
                }
                row.put("action", action);
                Bundle input = RemoteInput.getResultsFromIntent(intent);
                if (input != null) {
                    row.put("text", String.valueOf(input.getCharSequence("text", "")));
                }
                pending.offer(row);
                TazeAlertsPlugin.signalPending();
                startActivity(new Intent(this, MainActivity.class)
                    .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP));
            }
        }
        finish();
    }
}
