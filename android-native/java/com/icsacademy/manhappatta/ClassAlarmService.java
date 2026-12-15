package com.icsacademy.manhappatta;

import android.app.KeyguardManager;
import android.app.Notification;
import android.app.NotificationManager;
import android.app.Service;
import android.content.Context;
import android.content.Intent;
import android.content.pm.ServiceInfo;
import android.graphics.PixelFormat;
import android.media.AudioAttributes;
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;

import java.util.Locale;

public class ClassAlarmService extends Service {
    public static final String ACTION_START_ALARM = "com.icsacademy.manhappatta.ACTION_START_ALARM_SERVICE";
    public static final String ACTION_STOP_ALARM = "com.icsacademy.manhappatta.ACTION_STOP_ALARM_SERVICE";

    private static volatile boolean servicePlaying = false;
    private static volatile int activeNotifyId = 0;

    private AudioTrack chimeTrack = null;
    private Vibrator vibrator = null;
    private PowerManager.WakeLock cpuWakeLock = null;
    private TextToSpeech arabicTts = null;
    private View overlayView = null;
    private TextView overlayCountdownView = null;
    private int overlayRemainingSec = 30;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable autoStopRunnable = new Runnable() {
        @Override
        public void run() {
            stopPlaybackAndFinish(true);
        }
    };
    private final Runnable overlayCountdownRunnable = new Runnable() {
        @Override
        public void run() {
            if (!servicePlaying || overlayView == null) return;
            overlayRemainingSec--;
            if (overlayCountdownView != null) {
                overlayCountdownView.setText(ClassAlarmActivity.formatCountdown(Math.max(0, overlayRemainingSec)));
            }
            if (overlayRemainingSec <= 0) {
                stopPlaybackAndFinish(true);
                return;
            }
            handler.postDelayed(this, 1000L);
        }
    };

    public static boolean isPlayingForNotifyId(int nid) {
        return servicePlaying && (nid == 0 || activeNotifyId == nid);
    }

    public static void stopAlarm(Context context, boolean broadcastDismiss) {
        servicePlaying = false;
        int prevId = activeNotifyId;
        activeNotifyId = 0;
        if (context != null) {
            try {
                if (prevId != 0) {
                    NotificationManager nm = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) nm.cancel(prevId);
                }
            } catch (Exception ignored) {
            }
            try {
                Intent stopIntent = new Intent(context, ClassAlarmService.class);
                stopIntent.setAction(ACTION_STOP_ALARM);
                context.stopService(stopIntent);
            } catch (Exception ignored) {
            }
            if (broadcastDismiss) {
                try {
                    Intent dismissBroadcast = new Intent(ClassAlarmActivity.ACTION_ALARM_DISMISSED);
                    dismissBroadcast.setPackage(context.getPackageName());
                    context.sendBroadcast(dismissBroadcast);
                } catch (Exception ignored) {
                }
            }
        }
    }

    @Override
    public IBinder onBind(Intent intent) {
        return null;
    }

    private void startForegroundCompat(int notifyId, Notification notification) {
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                startForeground(notifyId, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PLAYBACK);
            } else {
                startForeground(notifyId, notification);
            }
        } catch (Exception e) {
            try {
                startForeground(notifyId, notification);
            } catch (Exception ignored) {
            }
        }
    }

    private boolean canDrawOverlayNow() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true;
        try {
            return Settings.canDrawOverlays(this);
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean isScreenUnlockedNow() {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
            boolean interactive = pm != null && pm.isInteractive();
            boolean keyguardLocked = km != null && km.isKeyguardLocked();
            return interactive && !keyguardLocked;
        } catch (Exception ignored) {
            return false;
        }
    }

    private boolean showDirectOverlayPopup(
        String alarmKind,
        String title,
        String body,
        String usthadName,
        String classLabel,
        String periodLabel,
        String subject,
        String timeRange,
        String hrefYes,
        String hrefNo,
        int durationSec,
        int notifyId
    ) {
        if (!canDrawOverlayNow()) return false;
        removeOverlayView();
        try {
            WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
            if (wm == null) return false;

            overlayRemainingSec = durationSec;
            TextView[] cdHolder = new TextView[1];
            final String safeHrefYes = (hrefYes != null && !hrefYes.trim().isEmpty()) ? hrefYes.trim() : "#usthad-attendance";
            final String safeHrefNo = (hrefNo != null && !hrefNo.trim().isEmpty()) ? hrefNo.trim() : safeHrefYes;

            View cardView = ClassAlarmActivity.buildAlarmCardView(
                this,
                alarmKind,
                title,
                body,
                usthadName,
                classLabel,
                periodLabel,
                subject,
                timeRange,
                durationSec,
                overlayRemainingSec,
                true,
                cdHolder,
                () -> openTargetFromOverlay(safeHrefYes, notifyId),
                () -> openTargetFromOverlay(safeHrefNo, notifyId),
                () -> stopPlaybackAndFinish(true)
            );

            int overlayType = Build.VERSION.SDK_INT >= Build.VERSION_CODES.O
                ? WindowManager.LayoutParams.TYPE_APPLICATION_OVERLAY
                : WindowManager.LayoutParams.TYPE_PHONE;

            WindowManager.LayoutParams lp = new WindowManager.LayoutParams(
                WindowManager.LayoutParams.MATCH_PARENT,
                WindowManager.LayoutParams.MATCH_PARENT,
                overlayType,
                WindowManager.LayoutParams.FLAG_LAYOUT_IN_SCREEN
                    | WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON,
                PixelFormat.TRANSLUCENT
            );
            lp.gravity = Gravity.CENTER;
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            }

            wm.addView(cardView, lp);
            overlayView = cardView;
            overlayCountdownView = cdHolder[0];
            handler.removeCallbacks(overlayCountdownRunnable);
            handler.postDelayed(overlayCountdownRunnable, 1000L);
            return true;
        } catch (Exception ignored) {
            removeOverlayView();
            return false;
        }
    }

    private void removeOverlayView() {
        handler.removeCallbacks(overlayCountdownRunnable);
        overlayCountdownView = null;
        if (overlayView != null) {
            try {
                WindowManager wm = (WindowManager) getSystemService(Context.WINDOW_SERVICE);
                if (wm != null) {
                    wm.removeViewImmediate(overlayView);
                }
            } catch (Exception ignored) {
            }
            overlayView = null;
        }
    }

    private void openTargetFromOverlay(String targetHref, int notifyId) {
        stopPlaybackAndFinish(false);
        try {
            String safeHref = ClassAlarmActivity.stripAlarmPopupParams(MainActivity.sanitizeTargetHref(targetHref));
            if (safeHref.isEmpty()) {
                safeHref = "#usthad-attendance";
            }
            Intent mainIntent = new Intent(this, MainActivity.class);
            mainIntent.setFlags(
                Intent.FLAG_ACTIVITY_NEW_TASK
                    | Intent.FLAG_ACTIVITY_SINGLE_TOP
                    | Intent.FLAG_ACTIVITY_CLEAR_TOP
            );
            mainIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, safeHref);
            mainIntent.putExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, notifyId);
            startActivity(mainIntent);
        } catch (Exception ignored) {
        }
    }

    @Override
    public int onStartCommand(Intent intent, int flags, int startId) {
        if (intent == null || ACTION_STOP_ALARM.equals(intent.getAction())) {
            stopPlaybackAndFinish(false);
            return START_NOT_STICKY;
        }

        String alarmKind = intent.getStringExtra(ClassAlarmActivity.EXTRA_ALARM_KIND);
        if (alarmKind == null || alarmKind.trim().isEmpty()) alarmKind = "class-start";
        String title = intent.getStringExtra(ClassAlarmActivity.EXTRA_TITLE);
        String body = intent.getStringExtra(ClassAlarmActivity.EXTRA_BODY);
        String classLabel = intent.getStringExtra(ClassAlarmActivity.EXTRA_CLASS_LABEL);
        String periodLabel = intent.getStringExtra(ClassAlarmActivity.EXTRA_PERIOD_LABEL);
        String subject = intent.getStringExtra(ClassAlarmActivity.EXTRA_SUBJECT);
        String timeRange = intent.getStringExtra(ClassAlarmActivity.EXTRA_TIME_RANGE);
        String hrefYes = intent.getStringExtra(ClassAlarmActivity.EXTRA_HREF_YES);
        String hrefNo = intent.getStringExtra(ClassAlarmActivity.EXTRA_HREF_NO);
        int durationSec = Math.max(15, Math.min(60, intent.getIntExtra(ClassAlarmActivity.EXTRA_DURATION_SECONDS, 30)));
        int notifyId = intent.getIntExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, 65001);
        boolean soundEnabled = intent.getBooleanExtra(ClassAlarmActivity.EXTRA_SOUND_ENABLED, true);
        boolean vibrationEnabled = intent.getBooleanExtra(ClassAlarmActivity.EXTRA_VIBRATION_ENABLED, true);
        String ringtone = intent.getStringExtra(ClassAlarmActivity.EXTRA_RINGTONE);
        if (ringtone == null || ringtone.trim().isEmpty()) ringtone = "chime";
        boolean isTestMode = intent.getBooleanExtra(ClassAlarmActivity.EXTRA_IS_TEST, false);
        String usthadName = ClassAlarmScheduler.getActorNameInPrefs(this);

        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager != null) {
            CampusFirebaseMessagingService.ensureAlarmChannelForContext(this, manager);
        }

        Intent fullScreenIntent = CampusFirebaseMessagingService.buildFullScreenAlarmActivityIntent(
            this,
            alarmKind,
            title,
            body,
            classLabel,
            periodLabel,
            subject,
            timeRange,
            hrefYes,
            hrefNo,
            durationSec,
            notifyId,
            soundEnabled,
            vibrationEnabled,
            ringtone,
            isTestMode
        );

        boolean canOverlay = canDrawOverlayNow();
        boolean unlocked = isScreenUnlockedNow();
        boolean overlayShown = false;

        // Dual-Engine Popup Renderer:
        // 1) Unlocked screen + Overlay permission -> Attach our exact dark app card directly via WindowManager
        //    AND use a silent low-priority foreground notification so ZERO phone notification banner peeks!
        //    (Bypasses Realme UI / ColorOS / MIUI / Android 14-15 background Activity launch blocks 100%.)
        // 2) Locked/Off screen (or overlay not yet granted) -> High-priority FullScreenIntent notification +
        //    ClassAlarmActivity with showWhenLocked + turnScreenOn!
        if (unlocked && canOverlay) {
            Notification silentNotif = CampusFirebaseMessagingService.buildSilentOverlayServiceNotification(
                this,
                fullScreenIntent,
                title,
                body,
                durationSec,
                notifyId
            );
            startForegroundCompat(notifyId, silentNotif);
            activeNotifyId = notifyId;
            servicePlaying = true;
            overlayShown = showDirectOverlayPopup(
                alarmKind,
                title,
                body,
                usthadName,
                classLabel,
                periodLabel,
                subject,
                timeRange,
                hrefYes,
                hrefNo,
                durationSec,
                notifyId
            );
        }

        if (!overlayShown) {
            Notification built = CampusFirebaseMessagingService.buildAlarmNotificationForContext(
                this,
                fullScreenIntent,
                alarmKind,
                title,
                body,
                hrefYes,
                hrefNo,
                durationSec,
                notifyId
            );
            startForegroundCompat(notifyId, built);
            activeNotifyId = notifyId;
            servicePlaying = true;
        }

        acquireWakeLocks(durationSec);
        startBackgroundAudioAndVibrate(alarmKind, ringtone, soundEnabled, vibrationEnabled);

        if (!overlayShown) {
            CampusFirebaseMessagingService.launchFullScreenAlarmPopupWithFallback(this, fullScreenIntent, notifyId);
            final Intent retryIntent = fullScreenIntent;
            final int retryNotifyId = notifyId;
            final String fKind = alarmKind;
            final String fTitle = title;
            final String fBody = body;
            final String fUsthad = usthadName;
            final String fClass = classLabel;
            final String fPeriod = periodLabel;
            final String fSubject = subject;
            final String fTime = timeRange;
            final String fYes = hrefYes;
            final String fNo = hrefNo;
            final int fDur = durationSec;
            handler.postDelayed(() -> {
                if (!servicePlaying || ClassAlarmActivity.isCurrentlyVisible() || overlayView != null) {
                    return;
                }
                // If OEM blocked ClassAlarmActivity on an unlocked screen, draw our direct app card overlay now!
                if (canDrawOverlayNow() && isScreenUnlockedNow()) {
                    boolean attached = showDirectOverlayPopup(
                        fKind, fTitle, fBody, fUsthad, fClass, fPeriod, fSubject, fTime, fYes, fNo, fDur, retryNotifyId
                    );
                    if (attached) {
                        Notification silentNotif = CampusFirebaseMessagingService.buildSilentOverlayServiceNotification(
                            ClassAlarmService.this, retryIntent, fTitle, fBody, fDur, retryNotifyId
                        );
                        startForegroundCompat(retryNotifyId, silentNotif);
                        return;
                    }
                }
                CampusFirebaseMessagingService.launchFullScreenAlarmPopupWithFallback(
                    ClassAlarmService.this,
                    retryIntent,
                    retryNotifyId
                );
            }, 340L);
        }

        handler.removeCallbacks(autoStopRunnable);
        handler.postDelayed(autoStopRunnable, durationSec * 1000L);
        return START_NOT_STICKY;
    }

    private void acquireWakeLocks(int durationSec) {
        try {
            PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm == null) return;
            if (cpuWakeLock != null && cpuWakeLock.isHeld()) {
                try {
                    cpuWakeLock.release();
                } catch (Exception ignored) {
                }
            }
            cpuWakeLock = pm.newWakeLock(PowerManager.PARTIAL_WAKE_LOCK, "ics:ClassAlarmCpuLock");
            cpuWakeLock.setReferenceCounted(false);
            cpuWakeLock.acquire((durationSec + 8L) * 1000L);

            if (!pm.isInteractive()) {
                @SuppressWarnings("deprecation")
                PowerManager.WakeLock screenWl = pm.newWakeLock(
                    PowerManager.FULL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
                    "ics:ClassAlarmScreenWake"
                );
                screenWl.acquire(10_000L);
            }
        } catch (Exception ignored) {
        }
    }

    private void startBackgroundAudioAndVibrate(String alarmKind, String ringtoneStyle, boolean soundEnabled, boolean vibrationEnabled) {
        stopAudioAndVibrateOnly();
        if (soundEnabled) {
            try {
                int sampleRate = 44100;
                short[] pcm = ClassAlarmActivity.synthesizeAppChimePcm(ringtoneStyle, sampleRate);
                int bufferBytes = pcm.length * 2;
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_ALARM)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                AudioFormat format = new AudioFormat.Builder()
                    .setEncoding(AudioFormat.ENCODING_PCM_16BIT)
                    .setSampleRate(sampleRate)
                    .setChannelMask(AudioFormat.CHANNEL_OUT_MONO)
                    .build();
                AudioTrack track = new AudioTrack(
                    attrs,
                    format,
                    bufferBytes,
                    AudioTrack.MODE_STATIC,
                    AudioManager.AUDIO_SESSION_ID_GENERATE
                );
                track.write(pcm, 0, pcm.length);
                track.setLoopPoints(0, pcm.length, -1);
                chimeTrack = track;
                track.play();
            } catch (Exception ignored) {
            }

            if ("ten-min-reminder".equals(alarmKind)) {
                speakArabicOrbitVoiceAsync();
            }
        }

        if (vibrationEnabled) {
            try {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator()) {
                    long[] pattern = new long[]{0L, 450L, 200L, 450L, 650L};
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                    } else {
                        vibrator.vibrate(pattern, 0);
                    }
                }
            } catch (Exception ignored) {
            }
        }
    }

    private void speakArabicOrbitVoiceAsync() {
        try {
            if (arabicTts != null) {
                arabicTts.stop();
                arabicTts.shutdown();
                arabicTts = null;
            }
            arabicTts = new TextToSpeech(this, status -> {
                if (status == TextToSpeech.SUCCESS && servicePlaying && arabicTts != null) {
                    try {
                        arabicTts.setLanguage(new Locale("ar"));
                        arabicTts.setSpeechRate(0.95f);
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                            AudioAttributes ttsAttrs = new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_ALARM)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                                .build();
                            arabicTts.setAudioAttributes(ttsAttrs);
                        }
                        handler.postDelayed(() -> {
                            if (servicePlaying && arabicTts != null) {
                                try {
                                    arabicTts.speak(
                                        "\u062a\u0630\u0643\u064a\u0631 \u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u062d\u0636\u0648\u0631. \u0647\u0644 \u0633\u062c\u0651\u0644\u062a \u062d\u0636\u0648\u0631 \u0627\u0644\u0637\u0644\u0627\u0628 \u0641\u064a \u0647\u0630\u0647 \u0627\u0644\u062d\u0635\u0629\u061f",
                                        TextToSpeech.QUEUE_FLUSH,
                                        null,
                                        "ics_orbit_ar"
                                    );
                                } catch (Exception ignored) {
                                }
                            }
                        }, 1600L);
                    } catch (Exception ignored) {
                    }
                }
            });
        } catch (Exception ignored) {
        }
    }

    private void stopAudioAndVibrateOnly() {
        try {
            if (chimeTrack != null) {
                try {
                    chimeTrack.pause();
                    chimeTrack.flush();
                    chimeTrack.stop();
                } catch (Exception ignored) {
                }
                try {
                    chimeTrack.release();
                } catch (Exception ignored) {
                }
                chimeTrack = null;
            }
        } catch (Exception ignored) {
        }
        try {
            if (vibrator != null) {
                vibrator.cancel();
            }
        } catch (Exception ignored) {
        }
        try {
            if (arabicTts != null) {
                arabicTts.stop();
                arabicTts.shutdown();
                arabicTts = null;
            }
        } catch (Exception ignored) {
        }
    }

    private void stopPlaybackAndFinish(boolean broadcastDismiss) {
        handler.removeCallbacks(autoStopRunnable);
        servicePlaying = false;
        int nid = activeNotifyId;
        activeNotifyId = 0;
        removeOverlayView();
        stopAudioAndVibrateOnly();
        try {
            if (cpuWakeLock != null && cpuWakeLock.isHeld()) {
                cpuWakeLock.release();
            }
            cpuWakeLock = null;
        } catch (Exception ignored) {
        }
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.N) {
                stopForeground(STOP_FOREGROUND_REMOVE);
            } else {
                stopForeground(true);
            }
        } catch (Exception ignored) {
        }
        try {
            if (nid != 0) {
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) nm.cancel(nid);
            }
        } catch (Exception ignored) {
        }
        if (broadcastDismiss) {
            try {
                Intent dismissBroadcast = new Intent(ClassAlarmActivity.ACTION_ALARM_DISMISSED);
                dismissBroadcast.setPackage(getPackageName());
                sendBroadcast(dismissBroadcast);
            } catch (Exception ignored) {
            }
        }
        stopSelf();
    }

    @Override
    public void onDestroy() {
        handler.removeCallbacks(autoStopRunnable);
        servicePlaying = false;
        activeNotifyId = 0;
        removeOverlayView();
        stopAudioAndVibrateOnly();
        try {
            if (cpuWakeLock != null && cpuWakeLock.isHeld()) {
                cpuWakeLock.release();
            }
            cpuWakeLock = null;
        } catch (Exception ignored) {
        }
        super.onDestroy();
    }
}
