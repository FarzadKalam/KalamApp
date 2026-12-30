package ir.tazesystem.app;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

// The WebView owns the SIP session. Never restart an empty process as a phone.
public final class TazePhoneService extends Service {
    private static final String CHANNEL = "taze_phone_active_v2";
    static volatile String mode = "off";

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        boolean audio = intent != null && intent.getBooleanExtra("audio", false);
        String caller = intent != null ? safe(intent.getStringExtra("caller")) : "";
        String extension = intent != null ? safe(intent.getStringExtra("extension")) : "";
        long startedAtMs = intent != null ? intent.getLongExtra("startedAtMs", 0L) : 0L;

        if (Build.VERSION.SDK_INT >= 26) {
            NotificationChannel ch = new NotificationChannel(
                CHANNEL,
                "وضعیت تماس و تلفن اینترنتی",
                NotificationManager.IMPORTANCE_DEFAULT
            );
            ch.setSound(null, null);
            ch.enableVibration(false);
            ch.setShowBadge(false);
            TazeMessagingService.manager(this).createNotificationChannel(ch);
        }

        PendingIntent openVoipIntent = PendingIntent.getActivity(
            this,
            503,
            new Intent(this, MainActivity.class)
                .setAction("ir.tazesystem.app.OPEN_VOIP")
                .addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        PendingIntent hangupIntent = PendingIntent.getBroadcast(
            this,
            audio ? 504 : 505,
            new Intent(this, TazeActionReceiver.class)
                .setAction(audio ? "hangup_call" : "stop_standby"),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE
        );

        String personName = audio
            ? (caller.isEmpty() ? "تماس اینترنتی فعال" : caller)
            : (extension.isEmpty() ? "تلفن اینترنتی آمادهٔ تماس" : "تلفن آمادهٔ تماس (داخلی " + extension + ")");

        Person person = new Person.Builder()
            .setName(personName)
            .setImportant(true)
            .build();

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(audio ? R.drawable.ic_taze_call : R.drawable.ic_taze_notify)
            .setContentIntent(openVoipIntent)
            .setCategory(audio ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_STATUS)
            .setColor(0xFF16A34A)
            .setColorized(audio)
            .setOngoing(true)
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(NotificationCompat.PRIORITY_DEFAULT)
            .setForegroundServiceBehavior(NotificationCompat.FOREGROUND_SERVICE_IMMEDIATE);

        if (audio && startedAtMs == 0L) {
            builder.setContentTitle(personName)
                .setContentText("در حال شماره‌گیری…")
                .setShowWhen(false)
                .addAction(R.drawable.ic_taze_call, "لغو تماس", hangupIntent);
        } else if (audio) {
            builder.setStyle(NotificationCompat.CallStyle.forOngoingCall(person, hangupIntent))
                .setContentTitle(personName)
                .setContentText("در حال مکالمه • بازگشت به تماس")
                .setShowWhen(true)
                .setUsesChronometer(true)
                .setWhen(startedAtMs > 0L ? startedAtMs : System.currentTimeMillis());
        } else {
            builder
                .setContentTitle("تلفن اینترنتی آمادهٔ تماس است")
                .setContentText("برای برقراری تماس یا باز کردن شماره‌گیر لمس کنید")
                .setShowWhen(false)
                .addAction(R.drawable.ic_taze_call, "برقراری تماس", openVoipIntent);
        }

        Notification notification = builder.build();
        notification.flags |= Notification.FLAG_ONGOING_EVENT | Notification.FLAG_NO_CLEAR;

        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(
                    503,
                    notification,
                    audio
                        ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                        : ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE
                );
            } else if (Build.VERSION.SDK_INT >= 30) {
                startForeground(
                    503,
                    notification,
                    audio ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0
                );
            } else {
                startForeground(503, notification);
            }
            mode = audio ? "audio" : "standby";
        } catch (RuntimeException denied) {
            stopSelf(startId);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        mode = "off";
        super.onDestroy();
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }
}
