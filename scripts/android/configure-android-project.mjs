import fs from 'node:fs';
import path from 'node:path';

const androidDir = path.resolve(process.cwd(), 'android');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
const javaDir = path.join(androidDir, 'app', 'src', 'main', 'java', 'ir', 'tazesystem', 'app');
const mainActivityPath = path.join(javaDir, 'MainActivity.java');

if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found at', manifestPath);
  process.exit(1);
}

// 1) Patch AndroidManifest.xml idempotently to accept ACTION_SEND & ACTION_SEND_MULTIPLE
const SHARE_MARKER = '<!-- TAZE_NATIVE_SHARE_FILTERS -->';
let manifest = fs.readFileSync(manifestPath, 'utf8');
if (!manifest.includes(SHARE_MARKER)) {
  const shareFilters = `
            ${SHARE_MARKER}
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="text/plain" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="image/*" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="video/*" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="audio/*" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="application/pdf" />
            </intent-filter>
            <intent-filter>
                <action android:name="android.intent.action.SEND_MULTIPLE" />
                <category android:name="android.intent.category.DEFAULT" />
                <data android:mimeType="*/*" />
            </intent-filter>
`;
  const mainActivityCloseRe = /(<activity[^>]*android:name="\.MainActivity"[\s\S]*?)(\s*<\/activity>)/;
  if (mainActivityCloseRe.test(manifest)) {
    manifest = manifest.replace(mainActivityCloseRe, `$1${shareFilters}$2`);
    fs.writeFileSync(manifestPath, manifest, 'utf8');
    console.log('Patched AndroidManifest.xml with ACTION_SEND / ACTION_SEND_MULTIPLE intent filters.');
  } else {
    console.warn('Could not locate MainActivity block in AndroidManifest.xml; skipping share filter patch.');
  }
} else {
  console.log('AndroidManifest.xml already contains native share filters.');
}

// 2) Patch MainActivity.java idempotently to forward incoming share intents safely to WebView
fs.mkdirSync(javaDir, { recursive: true });
const pkgJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
const appVersion = String(pkgJson.version || '1.0.0').trim();

const mainActivitySource = `package ir.tazesystem.app;

import android.content.ContentResolver;
import android.content.Intent;
import android.database.Cursor;
import android.net.Uri;
import android.os.Bundle;
import android.provider.OpenableColumns;
import android.util.Base64;
import android.webkit.WebView;
import com.getcapacitor.BridgeActivity;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.util.ArrayList;
import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    private static final int MAX_SHARED_FILE_BYTES = 15 * 1024 * 1024;
    private static final String APP_VERSION = "${appVersion}";
    private String pendingShareJson = null;

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);
        injectVersionFlag();
        handleIncomingShareIntent(getIntent());
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        handleIncomingShareIntent(intent);
    }

    @Override
    public void onResume() {
        super.onResume();
        injectVersionFlag();
        flushPendingShare();
    }

    private void injectVersionFlag() {
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        webView.post(() -> webView.evaluateJavascript(
            "window.__TAZE_NATIVE_APP_VERSION__ = " + JSONObject.quote(APP_VERSION) + ";",
            null
        ));
    }

    private void handleIncomingShareIntent(Intent intent) {
        if (intent == null) return;
        String action = intent.getAction();
        if (!Intent.ACTION_SEND.equals(action) && !Intent.ACTION_SEND_MULTIPLE.equals(action)) {
            return;
        }
        try {
            JSONObject payload = new JSONObject();
            payload.put("title", intent.getStringExtra(Intent.EXTRA_SUBJECT) != null ? intent.getStringExtra(Intent.EXTRA_SUBJECT) : "");
            payload.put("text", intent.getStringExtra(Intent.EXTRA_TEXT) != null ? intent.getStringExtra(Intent.EXTRA_TEXT) : "");
            payload.put("url", "");
            JSONArray files = new JSONArray();

            if (Intent.ACTION_SEND.equals(action)) {
                Uri stream = intent.getParcelableExtra(Intent.EXTRA_STREAM);
                if (stream != null) {
                    JSONObject encoded = readUriAsJson(stream, intent.getType());
                    if (encoded != null) files.put(encoded);
                }
            } else if (Intent.ACTION_SEND_MULTIPLE.equals(action)) {
                ArrayList<Uri> streams = intent.getParcelableArrayListExtra(Intent.EXTRA_STREAM);
                if (streams != null) {
                    for (Uri stream : streams) {
                        if (stream == null) continue;
                        JSONObject encoded = readUriAsJson(stream, intent.getType());
                        if (encoded != null) files.put(encoded);
                    }
                }
            }

            payload.put("files", files);
            pendingShareJson = payload.toString();
            flushPendingShare();
        } catch (Exception ignored) {
            // Keep app launch resilient even if an external share URI is unreadable.
        }
    }

    private void flushPendingShare() {
        if (pendingShareJson == null) return;
        WebView webView = getBridge() != null ? getBridge().getWebView() : null;
        if (webView == null) return;
        final String json = pendingShareJson;
        pendingShareJson = null;
        webView.post(() -> {
            String js = "(function(p){window.__TAZE_PENDING_NATIVE_SHARE__=p;if(typeof window.__TAZE_RECEIVE_NATIVE_SHARE__==='function'){window.__TAZE_RECEIVE_NATIVE_SHARE__(p);}})(" + json + ");";
            webView.evaluateJavascript(js, null);
        });
    }

    private JSONObject readUriAsJson(Uri uri, String fallbackMime) {
        try {
            ContentResolver resolver = getContentResolver();
            String mimeType = resolver.getType(uri);
            if (mimeType == null || mimeType.trim().isEmpty()) {
                mimeType = fallbackMime != null ? fallbackMime : "application/octet-stream";
            }
            String fileName = queryDisplayName(resolver, uri);
            if (fileName == null || fileName.trim().isEmpty()) {
                fileName = "shared-" + System.currentTimeMillis();
            }

            InputStream in = resolver.openInputStream(uri);
            if (in == null) return null;
            ByteArrayOutputStream out = new ByteArrayOutputStream();
            byte[] buffer = new byte[16384];
            int total = 0;
            int read;
            while ((read = in.read(buffer)) != -1) {
                total += read;
                if (total > MAX_SHARED_FILE_BYTES) {
                    in.close();
                    return null;
                }
                out.write(buffer, 0, read);
            }
            in.close();
            byte[] data = out.toByteArray();

            JSONObject obj = new JSONObject();
            obj.put("name", fileName);
            obj.put("type", mimeType);
            obj.put("size", data.length);
            obj.put("lastModified", System.currentTimeMillis());
            obj.put("dataBase64", Base64.encodeToString(data, Base64.NO_WRAP));
            return obj;
        } catch (Exception ignored) {
            return null;
        }
    }

    private String queryDisplayName(ContentResolver resolver, Uri uri) {
        Cursor cursor = null;
        try {
            cursor = resolver.query(uri, new String[]{OpenableColumns.DISPLAY_NAME}, null, null, null);
            if (cursor != null && cursor.moveToFirst()) {
                int idx = cursor.getColumnIndex(OpenableColumns.DISPLAY_NAME);
                if (idx >= 0) return cursor.getString(idx);
            }
        } catch (Exception ignored) {
            return null;
        } finally {
            if (cursor != null) cursor.close();
        }
        return null;
    }
}
`;

fs.writeFileSync(mainActivityPath, mainActivitySource, 'utf8');
console.log('Configured MainActivity.java with incoming share forwarding and app version:', appVersion);
