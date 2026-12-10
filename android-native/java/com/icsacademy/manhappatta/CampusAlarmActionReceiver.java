package com.icsacademy.manhappatta;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class CampusAlarmActionReceiver extends BroadcastReceiver {
    public static final String ACTION_DISMISS_ALARM = "com.icsacademy.manhappatta.ACTION_DISMISS_ALARM";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        if (!ACTION_DISMISS_ALARM.equals(intent.getAction())) return;

        int notifyId = intent.getIntExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, 0);
        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && notifyId != 0) {
                nm.cancel(notifyId);
            }
        } catch (Exception ignored) {
        }

        ClassAlarmService.stopAlarm(context, true);
    }
}
