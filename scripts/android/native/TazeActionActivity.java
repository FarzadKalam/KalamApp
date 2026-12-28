package ir.tazesystem.app;

import android.app.Activity;
import android.content.Intent;
import android.os.Bundle;
import androidx.core.app.RemoteInput;
import com.getcapacitor.JSObject;
import java.util.concurrent.ConcurrentLinkedQueue;

// Private activity: only explicit PendingIntents created by this app enter here.
// No session secrets or reply drafts are persisted on disk.
public class TazeActionActivity extends Activity {
    static final ConcurrentLinkedQueue<JSObject> pending = new ConcurrentLinkedQueue<>();
    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        if (state == null) {
            Intent intent = getIntent();
            JSObject row = new JSObject();
            for (String key : new String[]{"org","viewer","itemId","tag","route"})
                row.put(key,intent.getStringExtra(key));
            row.put("action",intent.getAction());
            Bundle input = RemoteInput.getResultsFromIntent(intent);
            if (input != null) row.put("text",String.valueOf(input.getCharSequence("text","")));
            pending.offer(row);
            startActivity(new Intent(this,MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP|Intent.FLAG_ACTIVITY_SINGLE_TOP));
        }
        finish();
    }
}
