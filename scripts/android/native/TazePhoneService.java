package ir.tazesystem.app;

import android.app.*;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.media.AudioAttributes;
import android.media.AudioDeviceInfo;
import android.media.AudioFocusRequest;
import android.media.AudioManager;
import android.os.Build;
import android.os.IBinder;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;

// The WebView owns the SIP session. Never restart an empty process as a phone.
public final class TazePhoneService extends Service {
    private static final String CHANNEL = "taze_phone_active_v2";
    static volatile String mode = "off";
    private static volatile boolean audioActive = false;
    private static volatile boolean speakerEnabled = false;

    private AudioManager audioManager;
    private AudioFocusRequest audioFocusRequest;

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void ensureAudioManager() {
        if (audioManager == null) {
            audioManager = (AudioManager) getSystemService(Context.AUDIO_SERVICE);
        }
    }

    private void activateCallAudio() {
        ensureAudioManager();
        if (audioManager == null) return;
        try {
            if (!audioActive) {
                if (Build.VERSION.SDK_INT >= 26) {
                    AudioAttributes attrs = new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_VOICE_COMMUNICATION)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build();
                    audioFocusRequest = new AudioFocusRequest.Builder(AudioManager.AUDIOFOCUS_GAIN_TRANSIENT)
                        .setAudioAttributes(attrs)
                        .setWillPauseWhenDucked(false)
                        .build();
                    audioManager.requestAudioFocus(audioFocusRequest);
                } else {
                    //noinspection deprecation
                    audioManager.requestAudioFocus(null, AudioManager.STREAM_VOICE_CALL, AudioManager.AUDIOFOCUS_GAIN_TRANSIENT);
                }
                audioManager.setMode(AudioManager.MODE_IN_COMMUNICATION);
                audioActive = true;
            }
            applySpeakerRoute(this, speakerEnabled);
        } catch (RuntimeException ignored) {
            // Do not crash foreground service if vendor audio policy rejects focus changes.
        }
    }

    private void releaseCallAudio() {
        ensureAudioManager();
        if (audioManager == null) return;
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                audioManager.clearCommunicationDevice();
            } else {
                //noinspection deprecation
                audioManager.setSpeakerphoneOn(false);
            }
            if (audioActive) {
                audioManager.setMode(AudioManager.MODE_NORMAL);
                if (Build.VERSION.SDK_INT >= 26 && audioFocusRequest != null) {
                    audioManager.abandonAudioFocusRequest(audioFocusRequest);
                    audioFocusRequest = null;
                } else {
                    //noinspection deprecation
                    audioManager.abandonAudioFocus(null);
                }
            }
        } catch (RuntimeException ignored) {
            // Ignore cleanup errors on torn-down audio stacks.
        } finally {
            audioActive = false;
            speakerEnabled = false;
        }
    }

    static boolean applySpeakerRoute(Context context, boolean enabled) {
        if (context == null) return false;
        AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return false;
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                if (enabled) {
                    for (AudioDeviceInfo device : am.getAvailableCommunicationDevices()) {
                        if (device.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER) {
                            am.setCommunicationDevice(device);
                            speakerEnabled = true;
                            return true;
                        }
                    }
                    return false;
                } else {
                    am.clearCommunicationDevice();
                    speakerEnabled = false;
                    return false;
                }
            } else {
                //noinspection deprecation
                am.setSpeakerphoneOn(enabled);
                speakerEnabled = enabled;
                return enabled;
            }
        } catch (RuntimeException ignored) {
            return speakerEnabled;
        }
    }

    static boolean setSpeaker(Context context, boolean enabled) {
        speakerEnabled = enabled;
        return applySpeakerRoute(context, enabled);
    }

    static boolean isSpeakerOn(Context context) {
        if (context == null) return speakerEnabled;
        AudioManager am = (AudioManager) context.getSystemService(Context.AUDIO_SERVICE);
        if (am == null) return speakerEnabled;
        try {
            if (Build.VERSION.SDK_INT >= 31) {
                AudioDeviceInfo current = am.getCommunicationDevice();
                return current != null && current.getType() == AudioDeviceInfo.TYPE_BUILTIN_SPEAKER;
            }
            //noinspection deprecation
            return am.isSpeakerphoneOn();
        } catch (RuntimeException ignored) {
            return speakerEnabled;
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        boolean audio = intent != null && intent.getBooleanExtra("audio", false);
        String caller = intent != null ? safe(intent.getStringExtra("caller")) : "";
        String extension = intent != null ? safe(intent.getStringExtra("extension")) : "";
        long startedAtMs = intent != null ? intent.getLongExtra("startedAtMs", 0L) : 0L;

        if (audio) {
            activateCallAudio();
        } else {
            releaseCallAudio();
        }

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
            .setImportant(audio)
            .build();

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL)
            .setSmallIcon(audio ? R.drawable.ic_taze_call : R.drawable.ic_taze_notify)
            .setContentIntent(openVoipIntent)
            .setCategory(audio ? NotificationCompat.CATEGORY_CALL : NotificationCompat.CATEGORY_STATUS)
            .setColor(audio ? 0xFF16A34A : 0xFF475569)
            .setColorized(audio)
            .setOngoing(true)
            .setAutoCancel(false)
            .setOnlyAlertOnce(true)
            .setSilent(true)
            .setPriority(audio ? NotificationCompat.PRIORITY_HIGH : NotificationCompat.PRIORITY_DEFAULT)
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
                .setContentTitle(extension.isEmpty() ? "تلفن اینترنتی آمادهٔ تماس است" : "تلفن اینترنتی آماده (داخلی " + extension + ")")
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
            if (audio) releaseCallAudio();
            stopSelf(startId);
        }
        return START_NOT_STICKY;
    }

    @Override
    public void onDestroy() {
        releaseCallAudio();
        mode = "off";
        super.onDestroy();
    }

    private static String safe(String value) {
        return value == null ? "" : value.trim();
    }
}
