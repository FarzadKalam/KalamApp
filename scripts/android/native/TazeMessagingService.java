package ir.tazesystem.app;

import android.app.*;
import android.content.*;
import android.os.Build;
import android.os.Bundle;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.service.notification.StatusBarNotification;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.app.RemoteInput;
import com.google.firebase.messaging.RemoteMessage;
import com.capacitorjs.plugins.pushnotifications.MessagingService;
import java.util.Map;

public class TazeMessagingService extends MessagingService {
    static final int MESSAGE = 501, CALL = 502;
    static final String LIVE = "taze_live_call";

    static NotificationManager manager(Context c) {
        return (NotificationManager)c.getSystemService(Context.NOTIFICATION_SERVICE);
    }

    static void channels(Context c) {
        if (Build.VERSION.SDK_INT < 26) return;
        String[][] names = {{"messages","پیام‌ها و گفتگوها"},{"calls","گزارش تماس‌ها"},
            {"tasks","فعالیت‌ها و ارجاعات"},{"agents","ایجنت‌های هوشمند"},{"system","اعلان‌های سیستم"},
            {"ringing","تماس ورودی"},{"missed","تماس‌های ازدست‌رفته"}};
        for (String[] entry : names) {
            NotificationChannel ch = new NotificationChannel("taze_"+entry[0],entry[1],
                "system".equals(entry[0]) ? NotificationManager.IMPORTANCE_DEFAULT : NotificationManager.IMPORTANCE_HIGH);
            if ("ringing".equals(entry[0])) {
                ch.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE),
                    new AudioAttributes.Builder().setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE).build());
                ch.enableVibration(true);
            }
            manager(c).createNotificationChannel(ch);
        }
    }

    static PendingIntent intent(Context c, Bundle args, String action) {
        Intent i = new Intent(c, TazeActionActivity.class).putExtras(args).setAction(action);
        i.setData(new android.net.Uri.Builder().scheme("taze").authority("notification")
            .appendPath(args.getString("tag","")).appendPath(args.getString("itemId","")).appendPath(action).build());
        int flags = "reply".equals(action) ? (Build.VERSION.SDK_INT >= 31 ? PendingIntent.FLAG_MUTABLE : 0) : PendingIntent.FLAG_IMMUTABLE;
        return PendingIntent.getActivity(c,0,i,flags|PendingIntent.FLAG_UPDATE_CURRENT|PendingIntent.FLAG_ONE_SHOT);
    }

    static NotificationCompat.Builder base(Context c, Bundle args, String channel) {
        return new NotificationCompat.Builder(c,channel).setSmallIcon(R.drawable.ic_taze_notify)
            .setColor(0xfff82377).setPriority(NotificationCompat.PRIORITY_HIGH)
            .setVisibility(NotificationCompat.VISIBILITY_PRIVATE).setContentIntent(intent(c,args,"open"));
    }

    @Override public void onMessageReceived(RemoteMessage remote) {
        Map<String,String> data = remote.getData();
        if (!"1".equals(data.get("taze"))) { super.onMessageReceived(remote); return; }
        channels(this);
        Bundle args = new Bundle();
        for (Map.Entry<String,String> entry : data.entrySet()) args.putString(entry.getKey(),entry.getValue());
        String tag = args.getString("tag",""), title = args.getString("title","پیام جدید");
        String channel = args.getString("channel","taze_messages"), body = args.getString("body","");
        NotificationCompat.Builder b = base(this,args,channel).setContentTitle(title).setContentText(body)
            .setAutoCancel(true).setSubText(args.getString("label","تازه سیستم"));
        if ("taze_messages".equals(channel)) {
            NotificationCompat.MessagingStyle style = null;
            if (Build.VERSION.SDK_INT >= 23) {
                for (StatusBarNotification active : manager(this).getActiveNotifications()) {
                    if (tag.equals(active.getTag()) && active.getId() == MESSAGE) {
                        style = NotificationCompat.MessagingStyle.extractMessagingStyleFromNotification(active.getNotification());
                        break;
                    }
                }
            }
            if (style == null) style = new NotificationCompat.MessagingStyle(new Person.Builder().setName("من").build());
            if ("1".equals(data.get("group"))) style.setGroupConversation(true).setConversationTitle(title);
            style.addMessage(body,remote.getSentTime(),new Person.Builder().setName(args.getString("sender",title)).build());
            b.setStyle(style).setNumber(style.getMessages().size()).setCategory(NotificationCompat.CATEGORY_MESSAGE);
        } else if ("taze_missed".equals(channel)) {
            b.setCategory("missed_call").setStyle(new NotificationCompat.BigTextStyle().bigText(body));
        }
        String actions = args.getString("actions","");
        if (actions.contains("reply") && Build.VERSION.SDK_INT >= 24)
            b.addAction(new NotificationCompat.Action.Builder(0,"پاسخ",intent(this,args,"reply"))
                .addRemoteInput(new RemoteInput.Builder("text").setLabel("پاسخ شما").build())
                .setSemanticAction(NotificationCompat.Action.SEMANTIC_ACTION_REPLY).build());
        if (actions.contains("read")) b.addAction(0,"خوانده شد",intent(this,args,"read"));
        if (actions.contains("like")) b.addAction(0,"پسندیدن",intent(this,args,"like"));
        if (manager(this).areNotificationsEnabled()) manager(this).notify(tag,MESSAGE,b.build());
    }

    static void ring(Context c, String id, String caller) {
        channels(c);
        Bundle args = new Bundle();
        args.putString("tag",LIVE);
        args.putString("itemId",id);
        PendingIntent answer = intent(c,args,"answer"), decline = intent(c,args,"decline");
        Person person = new Person.Builder().setName(caller.isEmpty() ? "تماس ورودی" : caller).setImportant(true).build();
        NotificationCompat.Builder b = base(c,args,"taze_ringing").setCategory(NotificationCompat.CATEGORY_CALL)
            .setTimeoutAfter(60000).setOngoing(true).setOnlyAlertOnce(true)
            .setStyle(NotificationCompat.CallStyle.forIncomingCall(person,decline,answer))
            .setContentTitle("تماس ورودی").setContentText(caller);
        if (Build.VERSION.SDK_INT < 26) b.setSound(RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE));
        if (manager(c).areNotificationsEnabled()) manager(c).notify(LIVE,CALL,b.build());
    }
}
