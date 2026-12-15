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
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Handler;
import android.os.IBinder;
import android.os.Looper;
import android.os.PowerManager;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.provider.Settings;
import android.speech.tts.TextToSpeech;
import android.util.Base64;
import android.view.Gravity;
import android.view.View;
import android.view.WindowManager;
import android.widget.TextView;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.InputStreamReader;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

public class ClassAlarmService extends Service {
    public static final String ACTION_START_ALARM = "com.icsacademy.manhappatta.ACTION_START_ALARM_SERVICE";
    public static final String ACTION_STOP_ALARM = "com.icsacademy.manhappatta.ACTION_STOP_ALARM_SERVICE";
    private static final String ORBIT_TTS_ENDPOINT = "https://ics-academy-manhappatta.vercel.app/api/ai/tts";
    private static final String ORBIT_TTS_ORIGIN = "https://ics-academy-manhappatta.vercel.app";
    private static final String ORBIT_CACHE_DIR = "orbit_tts_cache";
    private static final Object ORBIT_CACHE_LOCK = new Object();

    private static volatile boolean servicePlaying = false;
    private static volatile int activeNotifyId = 0;

    private AudioTrack chimeTrack = null;
    private MediaPlayer orbitMediaPlayer = null;
    private Vibrator vibrator = null;
    private PowerManager.WakeLock cpuWakeLock = null;
    private TextToSpeech arabicTts = null;
    private View overlayView = null;
    private TextView overlayCountdownView = null;
    private int overlayRemainingSec = 30;
    private int orbitPlaySessionToken = 0;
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
        startBackgroundAudioAndVibrate(alarmKind, ringtone, soundEnabled, vibrationEnabled, subject, classLabel);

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

    public static String buildArabicTenMinOrbitPhrase(String subject, String classLabel) {
        String cleanSubject = subject != null ? subject.trim() : "";
        String cleanClass = classLabel != null ? classLabel.trim() : "";
        String label = !cleanSubject.isEmpty()
            ? cleanSubject
            : (!cleanClass.isEmpty()
                ? ("\u0627\u0644\u0635\u0641 " + cleanClass)
                : "\u0647\u0630\u0647 \u0627\u0644\u062d\u0635\u0629");
        return "\u064a\u0627 \u0645\u062f\u0631\u0633\u060c \u064a\u0631\u062c\u0649 \u062a\u0633\u062c\u064a\u0644 \u062d\u0636\u0648\u0631 \u0637\u0644\u0627\u0628 \u0641\u0635\u0644 " + label + " \u0627\u0644\u064a\u0648\u0645.";
    }

    private static String sha256Hex(String input) {
        try {
            MessageDigest md = MessageDigest.getInstance("SHA-256");
            byte[] digest = md.digest(input.getBytes(StandardCharsets.UTF_8));
            StringBuilder sb = new StringBuilder(digest.length * 2);
            for (byte b : digest) {
                sb.append(String.format(Locale.US, "%02x", b & 0xff));
            }
            return sb.toString().substring(0, 24);
        } catch (Exception ignored) {
            return String.valueOf(Math.abs(input.hashCode()));
        }
    }

    private static void pruneOrbitCacheDir(File cacheDir) {
        try {
            File[] files = cacheDir.listFiles();
            if (files == null || files.length <= 40) return;
            Arrays.sort(files, (a, b) -> Long.compare(a.lastModified(), b.lastModified()));
            int toDelete = files.length - 32;
            for (int i = 0; i < toDelete; i++) {
                try {
                    files[i].delete();
                } catch (Exception ignored) {
                }
            }
        } catch (Exception ignored) {
        }
    }

    public static File fetchOrLoadCachedOrbitVoiceFile(Context ctx, String phrase) {
        if (ctx == null || phrase == null || phrase.trim().isEmpty()) return null;
        String cleanPhrase = phrase.trim();
        try {
            File cacheDir = new File(ctx.getFilesDir(), ORBIT_CACHE_DIR);
            if (!cacheDir.exists()) {
                cacheDir.mkdirs();
            }
            String hash = sha256Hex(cleanPhrase);
            String key = "orbit_v4_" + hash;
            File wavFile = new File(cacheDir, key + ".wav");
            File mp3File = new File(cacheDir, key + ".mp3");
            synchronized (ORBIT_CACHE_LOCK) {
                if (wavFile.exists() && wavFile.length() > 1000L) {
                    wavFile.setLastModified(System.currentTimeMillis());
                    return wavFile;
                }
                if (mp3File.exists() && mp3File.length() > 1000L) {
                    mp3File.setLastModified(System.currentTimeMillis());
                    return mp3File;
                }
            }

            // Tier 1: Check pre-bundled offline Orbit MP3 inside APK assets (instant, zero network)
            String[] assetCandidates = new String[]{
                "public/audio/orbit/alarm/orbit_" + hash + ".mp3",
                "public/audio/orbit/alarm/" + hash + ".mp3",
            };
            for (String assetPath : assetCandidates) {
                try (InputStream assetIn = ctx.getAssets().open(assetPath)) {
                    File tmp = new File(cacheDir, mp3File.getName() + "." + Thread.currentThread().getId() + ".asset.tmp");
                    try (FileOutputStream fos = new FileOutputStream(tmp)) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = assetIn.read(buf)) > 0) {
                            fos.write(buf, 0, n);
                        }
                    }
                    if (tmp.exists() && tmp.length() > 1000L) {
                        synchronized (ORBIT_CACHE_LOCK) {
                            if (tmp.renameTo(mp3File) || (mp3File.exists() && mp3File.length() > 1000L)) {
                                return mp3File;
                            }
                            tmp.delete();
                        }
                    }
                } catch (Exception ignored) {
                }
            }

            HttpURLConnection conn = null;
            try {
                URL url = new URL(ORBIT_TTS_ENDPOINT);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("POST");
                conn.setConnectTimeout(8000);
                conn.setReadTimeout(20000);
                conn.setDoOutput(true);
                conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                conn.setRequestProperty("Accept", "application/json");
                conn.setRequestProperty("Origin", ORBIT_TTS_ORIGIN);

                JSONObject bodyObj = new JSONObject();
                bodyObj.put("text", cleanPhrase);
                bodyObj.put("language", "ar");
                bodyObj.put("voiceName", "Orbit");
                byte[] payloadBytes = bodyObj.toString().getBytes(StandardCharsets.UTF_8);
                try (OutputStream os = conn.getOutputStream()) {
                    os.write(payloadBytes);
                }

                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {
                    StringBuilder sb = new StringBuilder();
                    try (InputStream is = conn.getInputStream();
                         BufferedReader br = new BufferedReader(new InputStreamReader(is, StandardCharsets.UTF_8))) {
                        String line;
                        while ((line = br.readLine()) != null) {
                            sb.append(line);
                        }
                    }
                    JSONObject res = new JSONObject(sb.toString());
                    String audioB64 = res.optString("audioBase64", "").trim();
                    String mimeType = res.optString("mimeType", "audio/wav").toLowerCase(Locale.US);
                    String voiceUsed = res.optString("voiceUsed", "").trim();
                    if (!audioB64.isEmpty()) {
                        byte[] audioBytes = Base64.decode(audioB64, Base64.DEFAULT);
                        if (audioBytes != null && audioBytes.length > 1000) {
                            boolean isMp3 = mimeType.contains("mpeg") || mimeType.contains("mp3");
                            boolean isVerifiedOrbit = "Orbit".equalsIgnoreCase(voiceUsed);
                            if (isVerifiedOrbit) {
                                File target = isMp3 ? mp3File : wavFile;
                                File tmp = new File(cacheDir, target.getName() + "." + Thread.currentThread().getId() + ".tmp");
                                try (FileOutputStream fos = new FileOutputStream(tmp)) {
                                    fos.write(audioBytes);
                                }
                                synchronized (ORBIT_CACHE_LOCK) {
                                    if (target.exists() && target.length() > 1000L) {
                                        tmp.delete();
                                        target.setLastModified(System.currentTimeMillis());
                                        return target;
                                    }
                                    if (tmp.renameTo(target) || (target.exists() && target.length() > 1000L)) {
                                        pruneOrbitCacheDir(cacheDir);
                                        return target;
                                    }
                                    tmp.delete();
                                }
                            }
                        }
                    }
                }
            } finally {
                if (conn != null) {
                    try {
                        conn.disconnect();
                    } catch (Exception ignored) {
                    }
                }
            }

            // Offline failsafe: if network failed, try generic pre-bundled Arabic Orbit clip if present in APK
            try (InputStream genericIn = ctx.getAssets().open("public/audio/orbit/alarm/generic.mp3")) {
                File genericFile = new File(cacheDir, "orbit_generic_ar.mp3");
                if (!genericFile.exists() || genericFile.length() <= 1000L) {
                    File tmp = new File(cacheDir, "orbit_generic_ar." + Thread.currentThread().getId() + ".tmp");
                    try (FileOutputStream fos = new FileOutputStream(tmp)) {
                        byte[] buf = new byte[8192];
                        int n;
                        while ((n = genericIn.read(buf)) > 0) {
                            fos.write(buf, 0, n);
                        }
                    }
                    synchronized (ORBIT_CACHE_LOCK) {
                        if (!tmp.renameTo(genericFile) && tmp.exists()) {
                            tmp.delete();
                        }
                    }
                }
                if (genericFile.exists() && genericFile.length() > 1000L) {
                    return genericFile;
                }
            } catch (Exception ignored) {
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    public static void prefetchOrbitVoiceForScheduleAsync(Context ctx, JSONArray slots) {
        if (ctx == null) return;
        final Context appCtx = ctx.getApplicationContext() != null ? ctx.getApplicationContext() : ctx;
        final Set<String> phrases = new HashSet<>();
        if (slots != null) {
            for (int i = 0; i < slots.length() && phrases.size() < 11; i++) {
                JSONObject slot = slots.optJSONObject(i);
                if (slot == null) continue;
                JSONArray classes = slot.optJSONArray("classes");
                if (classes == null) continue;
                for (int cIdx = 0; cIdx < classes.length() && phrases.size() < 11; cIdx++) {
                    JSONObject c = classes.optJSONObject(cIdx);
                    if (c == null) continue;
                    String subject = c.optString("subject", "").trim();
                    String className = c.optString("className", "").trim();
                    phrases.add(buildArabicTenMinOrbitPhrase(subject, className));
                }
            }
        }
        phrases.add(buildArabicTenMinOrbitPhrase("\u0641\u062a\u062d \u0627\u0644\u0645\u0639\u064a\u0646", "BS 3"));
        new Thread(() -> {
            for (String p : phrases) {
                try {
                    fetchOrLoadCachedOrbitVoiceFile(appCtx, p);
                } catch (Exception ignored) {
                }
            }
        }, "ics-orbit-prefetch").start();
    }

    private void startBackgroundAudioAndVibrate(
        String alarmKind,
        String ringtoneStyle,
        boolean soundEnabled,
        boolean vibrationEnabled,
        String subject,
        String classLabel
    ) {
        stopAudioAndVibrateOnly();
        boolean isTenMin = "ten-min-reminder".equals(alarmKind);
        if (soundEnabled) {
            if (isTenMin) {
                // +10m Reminder uses ONLY the real Arabic Orbit voice (never the looping chime bell)
                String orbitPhrase = buildArabicTenMinOrbitPhrase(subject, classLabel);
                playRealArabicOrbitVoiceAsync(orbitPhrase);
            } else {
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
            }
        }

        if (vibrationEnabled) {
            try {
                vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
                if (vibrator != null && vibrator.hasVibrator()) {
                    long[] pattern = isTenMin
                        ? new long[]{0L, 260L, 140L, 260L}
                        : new long[]{0L, 450L, 200L, 450L, 650L};
                    int repeatIdx = isTenMin ? -1 : 0;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        vibrator.vibrate(VibrationEffect.createWaveform(pattern, repeatIdx));
                    } else {
                        vibrator.vibrate(pattern, repeatIdx);
                    }
                }
            } catch (Exception ignored) {
            }
        }
    }

    private void playRealArabicOrbitVoiceAsync(final String phrase) {
        final int sessionToken = ++orbitPlaySessionToken;
        final Context appCtx = getApplicationContext() != null ? getApplicationContext() : this;
        new Thread(() -> {
            File audioFile = fetchOrLoadCachedOrbitVoiceFile(appCtx, phrase);
            handler.post(() -> {
                if (!servicePlaying || sessionToken != orbitPlaySessionToken) return;
                if (audioFile != null && audioFile.exists() && audioFile.length() > 1000L) {
                    playOrbitAudioFileOnAlarmStream(audioFile, sessionToken, 0);
                } else {
                    speakArabicFallbackTtsAsync(phrase, sessionToken);
                }
            });
        }, "ics-orbit-play").start();
    }

    private void playOrbitAudioFileOnAlarmStream(final File audioFile, final int sessionToken, final int playCount) {
        if (!servicePlaying || sessionToken != orbitPlaySessionToken) return;
        releaseOrbitMediaPlayer();
        try {
            MediaPlayer mp = new MediaPlayer();
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                mp.setAudioAttributes(
                    new AudioAttributes.Builder()
                        .setUsage(AudioAttributes.USAGE_ALARM)
                        .setContentType(AudioAttributes.CONTENT_TYPE_SPEECH)
                        .build()
                );
            } else {
                @SuppressWarnings("deprecation")
                int streamAlarm = AudioManager.STREAM_ALARM;
                mp.setAudioStreamType(streamAlarm);
            }
            try (FileInputStream fis = new FileInputStream(audioFile)) {
                mp.setDataSource(fis.getFD());
            }
            mp.setVolume(1.0f, 1.0f);
            mp.setOnCompletionListener(player -> {
                releaseOrbitMediaPlayer();
                // Repeat once cleanly after a short pause if the alarm card is still open
                if (servicePlaying && sessionToken == orbitPlaySessionToken && playCount < 1) {
                    handler.postDelayed(
                        () -> playOrbitAudioFileOnAlarmStream(audioFile, sessionToken, playCount + 1),
                        1600L
                    );
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                releaseOrbitMediaPlayer();
                return true;
            });
            mp.prepare();
            orbitMediaPlayer = mp;
            mp.start();
        } catch (Exception ignored) {
            releaseOrbitMediaPlayer();
        }
    }

    private void releaseOrbitMediaPlayer() {
        try {
            if (orbitMediaPlayer != null) {
                try {
                    if (orbitMediaPlayer.isPlaying()) {
                        orbitMediaPlayer.stop();
                    }
                } catch (Exception ignored) {
                }
                try {
                    orbitMediaPlayer.release();
                } catch (Exception ignored) {
                }
                orbitMediaPlayer = null;
            }
        } catch (Exception ignored) {
        }
    }

    private void speakArabicFallbackTtsAsync(final String phrase, final int sessionToken) {
        // Strictly Orbit male voice only — never fall back to device TextToSpeech (which defaults to female voice on Android).
    }

    private void stopAudioAndVibrateOnly() {
        orbitPlaySessionToken++;
        releaseOrbitMediaPlayer();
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
