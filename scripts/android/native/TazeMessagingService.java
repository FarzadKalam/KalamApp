package ir.tazesystem.app;

import android.app.*;
import android.content.*;
import android.graphics.Bitmap;
import androidx.core.graphics.drawable.IconCompat;
import android.graphics.BitmapFactory;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import androidx.core.content.FileProvider;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import com.google.firebase.messaging.RemoteMessage;
import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.util.Map;

public class TazeMessagingService extends MessagingService {
    static final int MESSAGE = 501, CALL = 502;
    static final String LIVE = "taze_live_call";
    private static final int MAX_PREVIEW_BYTES = 2 * 1024 * 1024;
    private static final int MAX_PREVIEW_DIM = 720;

    static NotificationManager manager(Context c) {
        return (NotificationManager) c.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        String[][] names = {
            {"messages", "پیام‌ها و گفتگوها"},
            {"calls", "گزارش تماس‌ها"},
            {"tasks", "فعالیت‌ها و ارجاعات"},
            {"agents", "ایجنت‌های هوشمند"},
            {"system", "اعلان‌های سیستم"},
            {"ringing", "تماس ورودی"},
            {"missed", "تماس‌های ازدست‌رفته"},
        };
        for (String[] entry : names) {
            NotificationChannel ch = new NotificationChannel(
                "taze_" + entry[0],
                entry[1],
                "system".equals(entry[0]) ? NotificationManager.IMPORTANCE_DEFAULT : NotificationManager.IMPORTANCE_HIGH
            );
            if ("ringing".equals(entry[0])) {
                ch.setSound(
                    RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build()
                );
                ch.enableVibration(true);
            }
            manager(c).createNotificationChannel(ch);
        }
    }

    private static int reqCode(String tag, String itemId, String action) {
        String raw = safe(tag) + "|" + safe(itemId) + "|" + safe(action);
        int h = raw.hashCode() & 0x7FFFFFFF;
        return h == 0 ? 1 : h;
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }

    static PendingIntent openMainIntent(
        Context c,
        String route,
        String org,
        String viewer,
        String tag,
        String itemId,
        String actionKey
    ) {
        Intent i = new Intent(c, MainActivity.class)
            .setAction("ir.tazesystem.app.OPEN_ROUTE")
            .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        i.putExtra("route", route);
        i.putExtra("org", org);
        i.putExtra("viewer", viewer);
        i.putExtra("cancelTag", tag);
        i.putExtra("itemId", itemId);
        i.setData(new Uri.Builder().scheme("taze").authority("open")
            .appendPath(safe(tag))
            .appendPath(safe(itemId))
            .appendPath(safe(actionKey))
            .build());
        return PendingIntent.getActivity(
            c,
            reqCode(tag, itemId, actionKey),
            i,
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
    }

    static PendingIntent broadcastIntent(Context c, Bundle args, String action, boolean mutable) {
        Intent i = new Intent(c, TazeActionReceiver.class)
            .putExtras(args)
            .setAction(action);
        String tag = args.getString("tag", "");
        String itemId = args.getString("itemId", "");
        i.setData(new Uri.Builder().scheme("taze").authority("bg")
            .appendPath(tag)
            .appendPath(itemId)
            .appendPath(action)
            .build());
        int mutFlag = (mutable && Build.VERSION.SDK_INT >= 31)
            ? PendingIntent.FLAG_MUTABLE
            : PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getBroadcast(
            c,
            reqCode(tag, itemId, "bg_" + action),
            i,
            mutFlag | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    static PendingIntent activityIntent(Context c, Bundle args, String action, boolean mutable) {
        Intent i = new Intent(c, TazeActionActivity.class)
            .putExtras(args)
            .setAction(action);
        String tag = args.getString("tag", "");
        String itemId = args.getString("itemId", "");
        i.setData(new Uri.Builder().scheme("taze").authority("notification")
            .appendPath(tag)
            .appendPath(itemId)
            .appendPath(action)
            .build());
        int mutFlag = (mutable && Build.VERSION.SDK_INT >= 31)
            ? PendingIntent.FLAG_MUTABLE
            : PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(
            c,
            reqCode(tag, itemId, "act_" + action),
            i,
            mutFlag | PendingIntent.FLAG_UPDATE_CURRENT
        );
    }

    static NotificationCompat.Builder base(Context c, Bundle args, String channel, int smallIcon, int color) {
        PendingIntent contentIntent = openMainIntent(
            c,
            args.getString("route", "/messages"),
            args.getString("org", ""),
            args.getString("viewer", ""),
            args.getString("tag", ""),
            args.getString("itemId", ""),
            "open"
        );
        return new NotificationCompat.Builder(c, channel)
            .setSmallIcon(smallIcon)
            .setColor(color)
            .setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE)
            .setContentIntent(contentIntent);
    }

    private static final java.util.concurrent.ExecutorService RING_EXECUTOR = java.util.concurrent.Executors.newSingleThreadExecutor();

    private static Bitmap circularAvatar(Bitmap source) {
        if (source == null) return null;
        int size = Math.min(source.getWidth(), source.getHeight());
        if (size <= 0) return null;
        Bitmap result = Bitmap.createBitmap(size, size, Bitmap.Config.ARGB_8888);
        android.graphics.Canvas canvas = new android.graphics.Canvas(result);
        android.graphics.Paint paint = new android.graphics.Paint(android.graphics.Paint.ANTI_ALIAS_FLAG);
        float radius = size / 2f;
        canvas.drawCircle(radius, radius, radius, paint);
        paint.setXfermode(new android.graphics.PorterDuffXfermode(android.graphics.PorterDuff.Mode.SRC_IN));
        canvas.drawBitmap(source, (size - source.getWidth()) / 2f, (size - source.getHeight()) / 2f, paint);
        return result;
    }

    private static Bitmap downloadPreviewBitmap(String mediaUrl) {
        if (mediaUrl == null || !mediaUrl.startsWith("https://")) return null;
        String currentUrl = mediaUrl;
        for (int redirect = 0; redirect < 2; redirect++) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(currentUrl);
                if (!"https".equalsIgnoreCase(url.getProtocol())) return null;
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(3000);
                conn.setReadTimeout(3500);
                conn.setInstanceFollowRedirects(false);
                int status = conn.getResponseCode();
                if (status >= 300 && status < 400 && redirect == 0) {
                    String location = conn.getHeaderField("Location");
                    if (location == null || !location.startsWith("https://")) return null;
                    currentUrl = location;
                    continue;
                }
                if (status != 200) return null;
                int contentLength = conn.getContentLength();
                if (contentLength > MAX_PREVIEW_BYTES) return null;

                ByteArrayOutputStream out = new ByteArrayOutputStream();
                byte[] buf = new byte[8192];
                int total = 0;
                try (InputStream in = conn.getInputStream()) {
                    int n;
                    while ((n = in.read(buf)) != -1) {
                        total += n;
                        if (total > MAX_PREVIEW_BYTES) return null;
                        out.write(buf, 0, n);
                    }
                }
                byte[] raw = out.toByteArray();
                if (raw.length == 0) return null;

                BitmapFactory.Options bounds = new BitmapFactory.Options();
                bounds.inJustDecodeBounds = true;
                BitmapFactory.decodeByteArray(raw, 0, raw.length, bounds);
                if (bounds.outWidth <= 0 || bounds.outHeight <= 0) return null;

                int sample = 1;
                while (bounds.outWidth / sample > MAX_PREVIEW_DIM || bounds.outHeight / sample > MAX_PREVIEW_DIM) {
                    sample *= 2;
                }
                BitmapFactory.Options decodeOpts = new BitmapFactory.Options();
                decodeOpts.inSampleSize = sample;
                return BitmapFactory.decodeByteArray(raw, 0, raw.length, decodeOpts);
            } catch (Exception ignored) {
                return null;
            } finally {
                if (conn != null) conn.disconnect();
            }
        }
        return null;
    }

    private static Uri savePreviewToCacheUri(Context c, String tag, Bitmap bitmap) {
        try {
            File cacheDir = c.getCacheDir();
            long cutoff = System.currentTimeMillis() - 24L * 60L * 60L * 1000L;
            File[] existing = cacheDir.listFiles();
            if (existing != null) {
                for (File f : existing) {
                    if (f.getName().startsWith("taze_preview_") && f.lastModified() < cutoff) {
                        //noinspection ResultOfMethodCallIgnored
                        f.delete();
                    }
                }
            }
            int hash = Math.abs((safe(tag) + "_" + System.currentTimeMillis()).hashCode());
            File outFile = new File(cacheDir, "taze_preview_" + hash + ".jpg");
            try (FileOutputStream fos = new FileOutputStream(outFile)) {
                bitmap.compress(Bitmap.CompressFormat.JPEG, 82, fos);
            }
            Uri uri = FileProvider.getUriForFile(c, c.getPackageName() + ".fileprovider", outFile);
            c.grantUriPermission("com.android.systemui", uri, Intent.FLAG_GRANT_READ_URI_PERMISSION);
            return uri;
        } catch (Exception ignored) {
            return null;
        }
    }

    @Override
    public void onMessageReceived(RemoteMessage remote) {
        Map<String, String> data = remote.getData();
        if (!"1".equals(data.get("taze"))) {
            super.onMessageReceived(remote);
            return;
        }
        channels(this);
        Bundle args = new Bundle();
        for (Map.Entry<String, String> entry : data.entrySet()) {
            args.putString(entry.getKey(), entry.getValue());
        }

        renderInbox(this, args, remote.getSentTime());
    }

    static void renderInbox(Context context, Bundle args, long sentTime) {
        String tag = safe(args.getString("tag", ""));
        String title = args.getString("title", "پیام جدید");
        String channel = args.getString("channel", "taze_messages");
        if ("taze_messages".equals(channel)) {
            TazeAlertsPlugin.dispatchMessageReceived(args.getString("org"), args.getString("viewer"));
        }
        String body = args.getString("body", "");
        String org = safe(args.getString("org", ""));
        String viewer = safe(args.getString("viewer", ""));
        String itemId = safe(args.getString("itemId", ""));
        String label = args.getString("label", "تازه سیستم");
        String actionToken = safe(args.getString("actionToken", ""));
        String bgReply = safe(args.getString("bgReply", "0"));
        String linkKind = safe(args.getString("linkKind", ""));
        String linkRoute = safe(args.getString("linkRoute", ""));
        String linkUrl = safe(args.getString("linkUrl", ""));
        String linkLabel = safe(args.getString("linkLabel", ""));
        String linkBadge = safe(args.getString("linkBadge", ""));
        String mediaType = safe(args.getString("mediaType", ""));
        String mediaUrl = safe(args.getString("mediaUrl", ""));

        boolean hasLink = !linkKind.isEmpty() && (!linkRoute.isEmpty() || !linkUrl.isEmpty());
        int smallIcon = hasLink
            ? R.drawable.ic_taze_link
            : ("taze_missed".equals(channel) || "taze_calls".equals(channel)
                ? R.drawable.ic_taze_call
                : R.drawable.ic_taze_notify);
        int accentColor = hasLink ? 0xFF0284C7 : 0xFFF82377;
        String subText = hasLink
            ? ("🔗 " + label + (linkBadge.isEmpty() ? "" : " • " + linkBadge))
            : label;

        Bitmap avatarBitmap = circularAvatar(downloadPreviewBitmap(args.getString("avatarUrl", "")));
        Bitmap previewBitmap = null;
        if ("image".equals(mediaType) && mediaUrl.startsWith("https://")) {
            previewBitmap = downloadPreviewBitmap(mediaUrl);
        }

        NotificationCompat.Builder b = base(context, args, channel, smallIcon, accentColor)
            .setContentTitle(title)
            .setContentText(body)
            .setAutoCancel(true)
            .setSubText(subText);
        if (avatarBitmap != null) {
            b.setLargeIcon(avatarBitmap);
        } else if (previewBitmap != null) {
            b.setLargeIcon(previewBitmap);
        }

        if ("taze_messages".equals(channel)) {
            NotificationCompat.MessagingStyle style = null;
            if (Build.VERSION.SDK_INT >= 23) {
                for (StatusBarNotification active : manager(context).getActiveNotifications()) {
                    if (tag.equals(active.getTag()) && active.getId() == MESSAGE) {
                        style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(active.getNotification());
                        break;
                    }
                }
            }
            if (style == null) {
                style = new NotificationCompat.MessagingStyle(new Person.Builder().setName("من").build());
            }
            style.setGroupConversation("1".equals(args.getString("group"))).setConversationTitle(title);
            Person.Builder senderBuilder = new Person.Builder().setName(args.getString("sender", title));
            if (avatarBitmap != null) senderBuilder.setIcon(IconCompat.createWithBitmap(avatarBitmap));
            Person senderPerson = senderBuilder.build();
            NotificationCompat.MessagingStyle.Message msg = new NotificationCompat.MessagingStyle.Message(
                body,
                sentTime,
                senderPerson
            );
            boolean inlineImageAttached = false;
            if (previewBitmap != null && Build.VERSION.SDK_INT >= 28) {
                Uri contentUri = savePreviewToCacheUri(context, tag, previewBitmap);
                if (contentUri != null) {
                    msg.setData("image/jpeg", contentUri);
                    inlineImageAttached = true;
                }
            }
            style.addMessage(msg);
            if (previewBitmap != null && !inlineImageAttached && Build.VERSION.SDK_INT < 28 && style.getMessages().size() == 1) {
                b.setStyle(new NotificationCompat.BigPictureStyle()
                    .bigPicture(previewBitmap)
                    .bigLargeIcon((Bitmap) null)
                    .setSummaryText(body));
            } else {
                b.setStyle(style);
            }
            b.setNumber(style.getMessages().size()).setCategory(NotificationCompat.CATEGORY_MESSAGE);
        } else if ("taze_missed".equals(channel)) {
            b.setCategory("missed_call").setStyle(new NotificationCompat.BigTextStyle().bigText(body));
            String number = safe(args.getString("callbackNumber", ""));
            String callId = safe(args.getString("callbackId", ""));
            if (number.matches("[+]?[0-9]{3,16}") && callId.matches("[a-fA-F0-9-]{36}")) {
                b.addAction(R.drawable.ic_taze_call, "تماس از برنامه", openMainIntent(context,
                    "/contact-center?callback=" + callId, org, viewer, tag, itemId, "callback"));
                Intent dial = new Intent(Intent.ACTION_DIAL, Uri.fromParts("tel", number, null));
                b.addAction(R.drawable.ic_taze_call, "خط شخصی", PendingIntent.getActivity(context,
                    callId.hashCode(), dial, PendingIntent.FLAG_IMMUTABLE | PendingIntent.FLAG_UPDATE_CURRENT));
            }
        } else if (previewBitmap != null) {
            b.setStyle(new NotificationCompat.BigPictureStyle()
                .bigPicture(previewBitmap)
                .bigLargeIcon((Bitmap) null)
                .setSummaryText(body));
        }

        String actions = args.getString("actions", "");
        int actionCount = 0;

        if (actions.contains("reply") && Build.VERSION.SDK_INT >= 24 && actionCount < 3) {
            PendingIntent replyIntent = ("1".equals(bgReply) && !actionToken.isEmpty())
                ? broadcastIntent(context, args, "reply", true)
                : activityIntent(context, args, "reply", true);
            b.addAction(new NotificationCompat.Action.Builder(0, "پاسخ", replyIntent)
                .addRemoteInput(new RemoteInput.Builder("text").setLabel("پاسخ شما").build())
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY)
                .build());
            actionCount++;
        }

        if (actions.contains("read") && actionCount < 3) {
            PendingIntent readIntent = !actionToken.isEmpty()
                ? broadcastIntent(context, args, "read", false)
                : activityIntent(context, args, "read", false);
            b.addAction(0, "خوانده شد", readIntent);
            actionCount++;
        }

        if (actions.contains("link") && hasLink && actionCount < 3) {
            String btnLabel = !linkLabel.isEmpty()
                ? linkLabel
                : ("record".equals(linkKind) ? "باز کردن رکورد" : "باز کردن لینک");
            if (!linkRoute.isEmpty()) {
                b.addAction(R.drawable.ic_taze_link, btnLabel,
                    openMainIntent(context, linkRoute, org, viewer, tag, itemId, "open_link"));
                actionCount++;
            } else if (linkUrl.startsWith("https://") || linkUrl.startsWith("http://")) {
                b.addAction(R.drawable.ic_taze_link, btnLabel, activityIntent(context, args, "open_link", false));
                actionCount++;
            }
        } else if (actions.contains("like") && !hasLink && actionCount < 3) {
            PendingIntent likeIntent = !actionToken.isEmpty()
                ? broadcastIntent(context, args, "like", false)
                : activityIntent(context, args, "like", false);
            b.addAction(0, "پسندیدن", likeIntent);
            actionCount++;
        }

        if (manager(context).areNotificationsEnabled()) {
            postOnce(context, org, viewer, itemId, tag, b.build());
        }
    }

    // Both delivery paths run in the application process. Serialize only the final post.
    private static synchronized void postOnce(Context context, String org, String viewer,
            String item, String tag, android.app.Notification notification) {
        if (org.isEmpty() || viewer.isEmpty() || item.isEmpty()) {
            manager(context).notify(tag, MESSAGE, notification);
            return;
        }
        android.content.SharedPreferences seen = context.getSharedPreferences("inbox_seen_v1", Context.MODE_PRIVATE);
        String key = org + ":" + viewer + ":" + item;
        long now = System.currentTimeMillis();
        long previous = seen.getLong(key, 0);
        if (previous > 0 && now >= previous && now - previous < 86400000L) return;
        manager(context).notify(tag, MESSAGE, notification);
        android.content.SharedPreferences.Editor edit = seen.edit();
        java.util.Map<String, ?> entries = seen.getAll();
        if (entries.size() >= 512) {
            String oldest = null;
            long min = Long.MAX_VALUE;
            for (String k : entries.keySet()) {
                long at = seen.getLong(k, 0);
                if (at < min) { min = at; oldest = k; }
            }
            if (oldest != null) edit.remove(oldest);
        }
        edit.putLong(key, now).apply();
    }

    static void ring(Context c, String id, String caller) {
        ring(c, id, caller, "");
    }

    static void ring(Context c, String id, String caller, String avatarUrl) {
        final Context app = c.getApplicationContext();
        final String safeCaller = caller == null ? "" : caller.trim();
        final String safeAvatar = avatarUrl == null ? "" : avatarUrl.trim();
        postRingNotification(app, id, safeCaller, null);
        if (safeAvatar.startsWith("https://")) {
            RING_EXECUTOR.execute(() -> {
                Bitmap avatar = circularAvatar(downloadPreviewBitmap(safeAvatar));
                if (avatar != null) {
                    postRingNotification(app, id, safeCaller, avatar);
                }
            });
        }
    }

    private static void postRingNotification(Context c, String id, String caller, Bitmap avatarBitmap) {
        channels(c);
        Bundle args = new Bundle();
        args.putString("tag", LIVE);
        args.putString("itemId", id);
        PendingIntent answer = activityIntent(c, args, "answer", false);
        PendingIntent decline = activityIntent(c, args, "decline", false);
        Person.Builder personBuilder = new Person.Builder()
            .setName(caller.isEmpty() ? "تماس ورودی" : caller)
            .setImportant(true);
        if (avatarBitmap != null) {
            personBuilder.setIcon(IconCompat.createWithBitmap(avatarBitmap));
        }
        Person person = personBuilder.build();
        PendingIntent openVoip = PendingIntent.getActivity(
            c,
            CALL,
            new Intent(c, MainActivity.class)
                .setAction("ir.tazesystem.app.OPEN_VOIP")
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );
        NotificationCompat.Builder b = base(c, args, "taze_ringing", R.drawable.ic_taze_call, 0xFFF82377)
            .setContentIntent(openVoip)
            .setFullScreenIntent(openVoip, true)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setTimeoutAfter(180000)
            .setOngoing(true)
            .setOnlyAlertOnce(true)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(person, decline, answer))
            .setContentTitle("تماس ورودی")
            .setContentText(caller.isEmpty() ? "تماس ورودی" : caller);
        if (avatarBitmap != null) {
            b.setLargeIcon(avatarBitmap);
        }
        if (Build.VERSION.SDK_INT < 26) {
            b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
        }
        if (manager(c).areNotificationsEnabled()) {
            manager(c).notify(LIVE, CALL, b.build());
        }
    }
}
