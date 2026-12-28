package ir.tazesystem.app;

import android.app.*;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;

// The WebView owns the SIP session. Never restart an empty process as a phone.
public final class TazePhoneService extends Service {
    private static final String CHANNEL = "taze_phone_status";
    static volatile String mode = "off";

    @Override public IBinder onBind(Intent intent) { return null; }

    @Override public int onStartCommand(Intent intent, int flags, int startId) {
        boolean audio = intent != null && intent.getBooleanExtra("audio", false);
        if (Build.VERSION.SDK_INT >= 26) {
            TazeMessagingService.manager(this).createNotificationChannel(
                new NotificationChannel(CHANNEL, "وضعیت تلفن اینترنتی", NotificationManager.IMPORTANCE_LOW));
        }
        PendingIntent open = PendingIntent.getActivity(this, 503,
            new Intent(this, MainActivity.class).addFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP),
            PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
        Notification notification = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(R.drawable.ic_taze_notify).setContentIntent(open)
            .setContentTitle(audio ? "تماس اینترنتی در جریان است" : "تلفن اینترنتی آمادهٔ دریافت تماس است")
            .setContentText(audio ? "برای مدیریت تماس به برنامه برگردید" : "برای خاموش کردن آماده‌باش به پنل تلفن بروید")
            .setOnlyAlertOnce(true).setSilent(true).setOngoing(true).setShowWhen(false)
            .setPriority(NotificationCompat.PRIORITY_LOW).build();
        try {
            if (Build.VERSION.SDK_INT >= 34) {
                startForeground(503, notification, audio ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE
                    : ServiceInfo.FOREGROUND_SERVICE_TYPE_SPECIAL_USE);
            } else if (Build.VERSION.SDK_INT >= 30) {
                startForeground(503, notification, audio ? ServiceInfo.FOREGROUND_SERVICE_TYPE_MICROPHONE : 0);
            } else startForeground(503, notification);
            mode = audio ? "audio" : "standby";
        } catch (RuntimeException denied) {
            stopSelf(startId);
        }
        return START_NOT_STICKY;
    }

    @Override public void onDestroy() {
        mode = "off";
        super.onDestroy();
    }
}
