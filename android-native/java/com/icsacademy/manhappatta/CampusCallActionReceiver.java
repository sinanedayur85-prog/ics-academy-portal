package com.icsacademy.manhappatta;

import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

public class CampusCallActionReceiver extends BroadcastReceiver {
    public static final String ACTION_DECLINE_CALL = "com.icsacademy.manhappatta.ACTION_DECLINE_CALL";

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        if (!ACTION_DECLINE_CALL.equals(intent.getAction())) return;

        final String callId = intent.getStringExtra(IncomingCallActivity.EXTRA_CALL_ID);
        final int notifyId = intent.getIntExtra(
            IncomingCallActivity.EXTRA_NOTIFY_ID,
            CampusFirebaseMessagingService.computeCallNotifyId(callId)
        );

        try {
            NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && notifyId != 0) {
                nm.cancel(notifyId);
            }
        } catch (Exception ignored) {
        }

        try {
            Intent cancelUi = new Intent(IncomingCallActivity.ACTION_CALL_CANCELLED);
            cancelUi.setPackage(context.getPackageName());
            if (callId != null) {
                cancelUi.putExtra(IncomingCallActivity.EXTRA_CALL_ID, callId);
            }
            context.sendBroadcast(cancelUi);
        } catch (Exception ignored) {
        }

        if (callId != null && !callId.trim().isEmpty()) {
            final PendingResult pendingResult = goAsync();
            new Thread(() -> {
                try {
                    CampusFirebaseMessagingService.markCallDeclinedSync(callId.trim());
                } catch (Exception ignored) {
                } finally {
                    try {
                        pendingResult.finish();
                    } catch (Exception ignored2) {
                    }
                }
            }).start();
        }
    }
}
