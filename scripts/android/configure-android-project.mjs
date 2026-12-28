import fs from 'node:fs';
import path from 'node:path';

const androidDir = path.resolve(process.cwd(), 'android');
const manifestPath = path.join(androidDir, 'app', 'src', 'main', 'AndroidManifest.xml');
const variablesGradlePath = path.join(androidDir, 'variables.gradle');
const appBuildGradlePath = path.join(androidDir, 'app', 'build.gradle');
const javaDir = path.join(androidDir, 'app', 'src', 'main', 'java', 'ir', 'tazesystem', 'app');
const mainActivityPath = path.join(javaDir, 'MainActivity.java');

if (!fs.existsSync(manifestPath)) {
  console.error('AndroidManifest.xml not found at', manifestPath);
  process.exit(1);
}

// 1) Patch AndroidManifest.xml idempotently with notification permissions, FCM defaults & share intent filters
const NOTIF_MARKER = '<!-- TAZE_NATIVE_NOTIFICATION_PERMISSIONS -->';
const FCM_META_MARKER = '<!-- TAZE_FCM_DEFAULT_METADATA -->';
const SHARE_MARKER = '<!-- TAZE_NATIVE_SHARE_FILTERS -->';
let manifest = fs.readFileSync(manifestPath, 'utf8');
let manifestChanged = false;
if (!manifest.includes('TazePhoneService')) {
  manifest = manifest.replace(/<application\b/, `<uses-permission android:name="android.permission.FOREGROUND_SERVICE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_SPECIAL_USE" />
    <uses-permission android:name="android.permission.FOREGROUND_SERVICE_MICROPHONE" />
    <application`).replace('</application>', `
        <service android:name=".TazePhoneService" android:exported="false"
            android:stopWithTask="true" android:foregroundServiceType="specialUse|microphone">
            <property android:name="android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE"
                android:value="User-enabled enterprise SIP registration for incoming calls while the phone is connected. The PBX does not send push invites." />
        </service>
    </application>`);
  manifestChanged = true;
}
if (!manifest.includes('TazeMessagingService')) {
  if (!manifest.includes('xmlns:tools=')) manifest = manifest.replace('<manifest ', '<manifest xmlns:tools="http://schemas.android.com/tools" ');
  manifest = manifest.replace(/<application\b/, `<uses-permission android:name="android.permission.RECORD_AUDIO" />
    <uses-permission android:name="android.permission.MODIFY_AUDIO_SETTINGS" />
    <application`).replace('</application>', `
        <service android:name="com.capacitorjs.plugins.pushnotifications.MessagingService" tools:node="remove" />
        <service android:name=".TazeMessagingService" android:exported="false">
            <intent-filter><action android:name="com.google.firebase.MESSAGING_EVENT" /></intent-filter>
        </service>
        <activity android:name=".TazeActionActivity" android:theme="@android:style/Theme.NoDisplay" android:exported="false" />
    </application>`);
  manifestChanged = true;
}

if (!manifest.includes(NOTIF_MARKER)) {
  const notifPermissions = `
    ${NOTIF_MARKER}
    <uses-permission android:name="android.permission.POST_NOTIFICATIONS" />
    <uses-permission android:name="android.permission.VIBRATE" />
    <uses-permission android:name="android.permission.WAKE_LOCK" />
`;
  const appTagRe = /(\s*<application\b)/;
  if (appTagRe.test(manifest)) {
    manifest = manifest.replace(appTagRe, `${notifPermissions}$1`);
    manifestChanged = true;
    console.log('Patched AndroidManifest.xml with POST_NOTIFICATIONS, VIBRATE, and WAKE_LOCK permissions.');
  } else {
    console.warn('Could not locate <application> tag in AndroidManifest.xml; skipping notification permission patch.');
  }
} else {
  console.log('AndroidManifest.xml already contains native notification permissions.');
}

// Create notification accent color resource for FCM
const valuesDir = path.join(androidDir, 'app', 'src', 'main', 'res', 'values');
fs.mkdirSync(valuesDir, { recursive: true });
const notifColorPath = path.join(valuesDir, 'taze_notification_colors.xml');
fs.writeFileSync(
  notifColorPath,
  `<?xml version="1.0" encoding="utf-8"?>\n<resources>\n    <color name="taze_notification_accent">#F82377</color>\n</resources>\n`,
  'utf8',
);
console.log('Wrote taze_notification_colors.xml (#F82377).');

if (!manifest.includes(FCM_META_MARKER)) {
  const fcmMeta = `
        ${FCM_META_MARKER}
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_channel_id"
            android:value="taze_messages" />
        <meta-data
            android:name="com.google.firebase.messaging.default_notification_color"
            android:resource="@color/taze_notification_accent" />
`;
  const appCloseRe = /(\s*<\/application>)/;
  if (appCloseRe.test(manifest)) {
    manifest = manifest.replace(appCloseRe, `${fcmMeta}$1`);
    manifestChanged = true;
    console.log('Patched AndroidManifest.xml with FCM default channel & accent color meta-data.');
  } else {
    console.warn('Could not locate </application> tag in AndroidManifest.xml; skipping FCM meta-data patch.');
  }
} else {
  console.log('AndroidManifest.xml already contains FCM default meta-data.');
}

// Check google-services.json & root build.gradle classpath for Google Services plugin
const googleServicesJsonPath = path.join(androidDir, 'app', 'google-services.json');
const rootBuildGradlePath = path.join(androidDir, 'build.gradle');
if (fs.existsSync(googleServicesJsonPath)) {
  console.log('Found android/app/google-services.json for FCM.');
  if (fs.existsSync(rootBuildGradlePath)) {
    let rootGradle = fs.readFileSync(rootBuildGradlePath, 'utf8');
    if (!rootGradle.includes('com.google.gms:google-services')) {
      rootGradle = rootGradle.replace(
        /(classpath\s+['"]com\.android\.tools\.build:gradle:[^'"]+['"])/,
        `$1\n        classpath 'com.google.gms:google-services:4.4.2'`,
      );
      fs.writeFileSync(rootBuildGradlePath, rootGradle, 'utf8');
      console.log('Added com.google.gms:google-services:4.4.2 classpath to android/build.gradle.');
    } else {
      console.log('android/build.gradle already has com.google.gms:google-services classpath.');
    }
  }
} else {
  console.log('android/app/google-services.json not present; FCM plugin stays dormant.');
}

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
    manifestChanged = true;
    console.log('Patched AndroidManifest.xml with ACTION_SEND / ACTION_SEND_MULTIPLE intent filters.');
  } else {
    console.warn('Could not locate MainActivity block in AndroidManifest.xml; skipping share filter patch.');
  }
} else {
  console.log('AndroidManifest.xml already contains native share filters.');
}

if (manifestChanged) {
  fs.writeFileSync(manifestPath, manifest, 'utf8');
}

// 2) Patch MainActivity.java idempotently to forward incoming share intents safely to WebView
fs.mkdirSync(javaDir, { recursive: true });
for (const name of ['TazeAlertsPlugin','TazeActionActivity','TazeMessagingService','TazePhoneService','TazeDownloadsPlugin']) {
  fs.copyFileSync(new URL('./native/'+name+'.java',import.meta.url),path.join(javaDir,name+'.java'));
}
const drawableDir=path.join(androidDir,'app','src','main','res','drawable');
fs.mkdirSync(drawableDir,{recursive:true});
fs.writeFileSync(path.join(drawableDir,'ic_taze_notify.xml'),`<vector xmlns:android="http://schemas.android.com/apk/res/android" android:width="24dp" android:height="24dp" android:viewportWidth="24" android:viewportHeight="24">
  <path android:fillColor="#FFFFFFFF" android:pathData="M3,3h18v14h-12l-6,5z M6,7v2h12v-2z M6,11v2h8v-2z" android:fillType="evenOdd"/>
</vector>`);
const pkgJson = JSON.parse(fs.readFileSync(path.resolve(process.cwd(), 'package.json'), 'utf8'));
const appVersion = String(pkgJson.version || '1.0.0').trim();
const versionParts = appVersion
  .split(/[.+-]/)
  .slice(0, 3)
  .map((part) => Number.parseInt(part, 10));
const versionCode =
  versionParts.length === 3 && versionParts.every((n) => Number.isFinite(n) && n >= 0)
    ? versionParts[0] * 10000 + versionParts[1] * 100 + versionParts[2]
    : 40000;

// 3) Patch android/variables.gradle idempotently so minSdkVersion = 24
if (fs.existsSync(variablesGradlePath)) {
  let variablesGradle = fs.readFileSync(variablesGradlePath, 'utf8');
  if (/minSdkVersion\s*=\s*\d+/.test(variablesGradle)) {
    variablesGradle = variablesGradle.replace(/minSdkVersion\s*=\s*\d+/, 'minSdkVersion = 24');
  } else {
    variablesGradle = variablesGradle.replace(/ext\s*\{/, 'ext {\n    minSdkVersion = 24');
  }
  fs.writeFileSync(variablesGradlePath, variablesGradle, 'utf8');
  console.log('Patched android/variables.gradle with minSdkVersion = 24.');
} else {
  console.warn('android/variables.gradle not found; skipping minSdkVersion patch.');
}

// 4) Patch android/app/build.gradle idempotently with versionCode, versionName, and safe release buildType flags
if (fs.existsSync(appBuildGradlePath)) {
  let appGradle = fs.readFileSync(appBuildGradlePath, 'utf8');
  if (!appGradle.includes('com.google.firebase:firebase-messaging:')) {
    appGradle += '\ndependencies { implementation "com.google.firebase:firebase-messaging:23.3.1" }\n';
  }
  appGradle = appGradle.replace(/versionCode\s+\d+/, `versionCode ${versionCode}`);
  appGradle = appGradle.replace(/versionName\s+"[^"]*"/, `versionName "${appVersion}"`);

  const releaseBlockRe = /(release\s*\{)([\s\S]*?)(\n\s*\})/;
  if (releaseBlockRe.test(appGradle)) {
    appGradle = appGradle.replace(releaseBlockRe, (_full, open, body, close) => {
      let updatedBody = body;
      if (/minifyEnabled\s+(true|false)/.test(updatedBody)) {
        updatedBody = updatedBody.replace(/minifyEnabled\s+(true|false)/, 'minifyEnabled false');
      } else {
        updatedBody = `\n            minifyEnabled false${updatedBody}`;
      }
      if (/shrinkResources\s+(true|false)/.test(updatedBody)) {
        updatedBody = updatedBody.replace(/shrinkResources\s+(true|false)/, 'shrinkResources false');
      } else {
        updatedBody = `\n            shrinkResources false${updatedBody}`;
      }
      if (/debuggable\s+(true|false)/.test(updatedBody)) {
        updatedBody = updatedBody.replace(/debuggable\s+(true|false)/, 'debuggable false');
      } else {
        updatedBody = `\n            debuggable false${updatedBody}`;
      }
      return `${open}${updatedBody}${close}`;
    });
  } else {
    console.warn('Could not locate release block in android/app/build.gradle; skipping buildTypes.release patch.');
  }

  fs.writeFileSync(appBuildGradlePath, appGradle, 'utf8');
  console.log(`Patched android/app/build.gradle (versionCode=${versionCode}, versionName=${appVersion}, minifyEnabled=false, shrinkResources=false, debuggable=false).`);
} else {
  console.warn('android/app/build.gradle not found; skipping Gradle version/release patch.');
}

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
        registerPlugin(TazeAlertsPlugin.class);
        registerPlugin(TazeDownloadsPlugin.class);
        super.onCreate(savedInstanceState);
        TazeMessagingService.channels(this);
        TazeMessagingService.manager(this).cancel(TazeMessagingService.LIVE,TazeMessagingService.CALL);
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
