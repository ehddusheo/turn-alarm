package kr.turn.alarm;

import android.Manifest;
import android.app.AlarmManager;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.pm.PackageManager;
import android.os.Build;

import org.json.JSONObject;

public final class AlarmReceiver extends BroadcastReceiver {
    static final String ALERTS = "turn_scheduled_v1";
    static final String FOLLOW_UP = "turn_snooze_v1";

    static void createChannels(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        NotificationChannel alerts = new NotificationChannel(ALERTS, "첫컷 예약 알림", NotificationManager.IMPORTANCE_DEFAULT);
        alerts.setDescription("일정의 첫 예약 시각에 한 번 알립니다.");
        alerts.enableVibration(false);
        manager.createNotificationChannel(alerts);
        NotificationChannel followUp = new NotificationChannel(FOLLOW_UP, "첫컷 미룬 일정", NotificationManager.IMPORTANCE_LOW);
        followUp.setDescription("미룬 일정은 소리 없이 알립니다.");
        followUp.setSound(null, null);
        followUp.enableVibration(false);
        manager.createNotificationChannel(followUp);
    }

    static boolean notificationsAllowed(Context context) {
        if (Build.VERSION.SDK_INT >= 33 && context.checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) return false;
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        return manager != null && manager.areNotificationsEnabled();
    }

    static boolean channelAllowed(Context context) {
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return false;
        NotificationChannel channel = manager.getNotificationChannel(ALERTS);
        return channel != null && channel.getImportance() != NotificationManager.IMPORTANCE_NONE;
    }

    static void notifyOnce(Context context, JSONObject event) {
        createChannels(context);
        NotificationManager manager = context.getSystemService(NotificationManager.class);
        if (manager == null) return;
        String id = event.optString("id");
        String channel = event.optInt("snoozes") > 0 ? FOLLOW_UP : ALERTS;
        PendingIntent capture = Schedule.captureIntent(context, id);
        Notification notification = new Notification.Builder(context, channel)
                .setSmallIcon(R.drawable.ic_turn_notification)
                .setContentTitle(event.optString("title"))
                .setContentText("사진 찍고 시작해요.")
                .setContentIntent(capture)
                .addAction(new Notification.Action.Builder(null, "사진 찍기", capture).build())
                .setCategory(Notification.CATEGORY_REMINDER)
                .setVisibility(Notification.VISIBILITY_PRIVATE)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .build();
        try { manager.notify(id, 1, notification); }
        catch (SecurityException ignored) { /* Notification access can be revoked while an alarm is firing. */ }
    }

    @Override public void onReceive(Context context, Intent intent) {
        String action = intent.getAction();
        if (Schedule.FIRE.equals(action)) {
            String id = intent.getStringExtra(Schedule.EXTRA_ID);
            if (id != null) {
                Schedule.fire(context, id, intent.getLongExtra(Schedule.EXTRA_DUE, 0));
                FocusService.onAlarm();
            }
        } else if (Intent.ACTION_BOOT_COMPLETED.equals(action)
                || AlarmManager.ACTION_SCHEDULE_EXACT_ALARM_PERMISSION_STATE_CHANGED.equals(action)) {
            createChannels(context);
            Schedule.rearm(context);
        }
    }
}
