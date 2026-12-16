package com.icsacademy.manhappatta;

import android.Manifest;
import android.app.AlarmManager;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.ContentResolver;
import android.content.ContentValues;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.content.pm.PackageManager;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.CancellationSignal;
import android.os.Environment;
import android.os.ParcelFileDescriptor;
import android.os.PowerManager;
import android.print.PageRange;
import android.print.PrintAttributes;
import android.print.PrintDocumentAdapter;
import android.print.PrintDocumentInfo;
import android.print.PrintManager;
import android.provider.MediaStore;
import android.provider.Settings;
import android.speech.RecognizerIntent;
import android.util.Base64;
import android.view.KeyEvent;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.webkit.JavascriptInterface;
import android.webkit.PermissionRequest;
import android.webkit.WebView;
import android.widget.Toast;

import android.window.OnBackInvokedCallback;
import android.window.OnBackInvokedDispatcher;

import androidx.activity.OnBackPressedCallback;
import androidx.annotation.RequiresApi;
import androidx.core.app.ActivityCompat;
import androidx.core.app.NotificationCompat;
import androidx.core.app.NotificationManagerCompat;
import androidx.core.app.Person;
import androidx.core.content.ContextCompat;
import androidx.core.content.FileProvider;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import com.getcapacitor.BridgeActivity;
import com.getcapacitor.BridgeWebChromeClient;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Set;

import org.json.JSONArray;
import org.json.JSONObject;

public class MainActivity extends BridgeActivity {
    public static final String EXTRA_TARGET_HREF = "ics_target_href";
    private static final String CHANNEL_ID = "ics_academy_updates";
    private static final int GROUPED_NOTIFICATION_ID = 1001;
    private static final int REQ_VOICE_RECOGNITION = 2002;
    private static final long PENDING_HREF_TTL_MS = 60_000L;
    private static volatile boolean activityInForeground = false;
    private static volatile MainActivity activeInstance = null;
    private static volatile String pendingNotificationHref = "";
    private static volatile long pendingNotificationTsMs = 0L;
    private int lastStatusBarHeightDp = 28;
    private final ArrayList<String> groupedNotificationLines = new ArrayList<>();
    private long groupedNotificationLatestTs = 0L;
    private OnBackPressedCallback icsBackCallback = null;
    private Object icsBackInvokedCallback = null;
    private long lastNativeBackDispatchMs = 0L;
    private long lastFallbackBackTapMs = 0L;

    public static boolean isActivityInForeground() {
        return activityInForeground;
    }

    public static void dispatchIncomingCallToForeground(final String callId, final String roomId) {
        final MainActivity inst = activeInstance;
        if (inst == null || inst.bridge == null || inst.bridge.getWebView() == null) return;
        final WebView webView = inst.bridge.getWebView();
        final String safeCall = (callId != null ? callId.trim() : "").replace("\\", "\\\\").replace("'", "\\'");
        final String safeRoom = (roomId != null ? roomId.trim() : "").replace("\\", "\\\\").replace("'", "\\'");
        if (safeCall.isEmpty()) return;
        final String js = "try{window.dispatchEvent(new CustomEvent('ics-incoming-call-push',{detail:{callId:'" + safeCall + "',roomId:'" + safeRoom + "'}}));}catch(e){}";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private static String escapeJsSingleQuoted(String raw) {
        if (raw == null) return "";
        return raw.trim()
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", " ")
            .replace("\r", "");
    }

    public static void dispatchClassAlarmToForeground(
        final String alarmKind,
        final String classLabel,
        final String periodLabel,
        final String subject,
        final String timeRange,
        final String href,
        final int durationSeconds,
        final String notificationId
    ) {
        final MainActivity inst = activeInstance;
        if (inst == null || inst.bridge == null || inst.bridge.getWebView() == null) return;
        final WebView webView = inst.bridge.getWebView();
        final String js = "try{window.dispatchEvent(new CustomEvent('ics-class-alarm-push',{detail:{"
            + "alarmKind:'" + escapeJsSingleQuoted(alarmKind) + "',"
            + "classLabel:'" + escapeJsSingleQuoted(classLabel) + "',"
            + "periodLabel:'" + escapeJsSingleQuoted(periodLabel) + "',"
            + "subject:'" + escapeJsSingleQuoted(subject) + "',"
            + "timeRange:'" + escapeJsSingleQuoted(timeRange) + "',"
            + "href:'" + escapeJsSingleQuoted(href) + "',"
            + "durationSeconds:" + Math.max(15, Math.min(60, durationSeconds)) + ","
            + "notificationId:'" + escapeJsSingleQuoted(notificationId) + "'"
            + "}}));}catch(e){}";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    public static String sanitizeTargetHref(String raw) {
        if (raw == null) return "";
        String clean = raw.trim();
        if (clean.length() < 2 || clean.length() > 240) return "";
        if (!clean.startsWith("#")) return "";
        if (!clean.matches("^#[a-zA-Z0-9_?=&%-]{1,239}$")) return "";
        return clean;
    }

    public static String cleanNotificationTitle(String raw) {
        if (raw == null) return "ICS Academy";
        String clean = raw.trim();
        String lower = clean.toLowerCase(java.util.Locale.US);
        if (lower.startsWith("new message from ")) {
            clean = clean.substring("new message from ".length()).trim();
        }
        return clean.isEmpty() ? "ICS Academy" : clean;
    }

    private void storePendingNotificationHref(String safeHref) {
        long nowMs = System.currentTimeMillis();
        pendingNotificationHref = safeHref;
        pendingNotificationTsMs = nowMs;
        try {
            android.content.SharedPreferences prefs = getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            prefs.edit()
                .putString("pendingNotificationHref", safeHref)
                .putLong("pendingNotificationTsMs", nowMs)
                .apply();
        } catch (Exception ignored) {
        }
    }

    private void clearPendingNotificationHref() {
        pendingNotificationHref = "";
        pendingNotificationTsMs = 0L;
        try {
            android.content.SharedPreferences prefs = getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            prefs.edit()
                .remove("pendingNotificationHref")
                .remove("pendingNotificationTsMs")
                .apply();
        } catch (Exception ignored) {
        }
    }

    private String readPendingNotificationHref(boolean consume) {
        String href = pendingNotificationHref;
        long ts = pendingNotificationTsMs;
        if (href == null || href.isEmpty()) {
            try {
                android.content.SharedPreferences prefs = getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
                href = prefs.getString("pendingNotificationHref", "");
                ts = prefs.getLong("pendingNotificationTsMs", 0L);
            } catch (Exception ignored) {
                href = "";
                ts = 0L;
            }
        }
        String safe = sanitizeTargetHref(href);
        if (safe.isEmpty() || (ts > 0L && (System.currentTimeMillis() - ts) > PENDING_HREF_TTL_MS)) {
            clearPendingNotificationHref();
            return "";
        }
        if (consume) {
            clearPendingNotificationHref();
        }
        return safe;
    }

    private void dispatchNotificationHrefToWebView(final WebView webView, final String safeHref) {
        if (webView == null || safeHref == null || safeHref.isEmpty()) return;
        final String escaped = safeHref
            .replace("\\", "\\\\")
            .replace("'", "\\'")
            .replace("\n", "");
        final String js = "try{window.dispatchEvent(new CustomEvent('ics-notification-open',{detail:{href:'" + escaped + "'}}));}catch(e){}";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void captureNotificationIntent(Intent intent, boolean dispatchImmediately) {
        if (intent == null) return;
        try {
            String rawHref = intent.getStringExtra(EXTRA_TARGET_HREF);
            if (rawHref == null || rawHref.trim().isEmpty()) {
                rawHref = intent.getStringExtra("href");
            }
            String safeHref = sanitizeTargetHref(rawHref);
            if (safeHref.isEmpty()) return;

            int callNotifyId = intent.getIntExtra(IncomingCallActivity.EXTRA_NOTIFY_ID, 0);
            String callIdExtra = intent.getStringExtra(IncomingCallActivity.EXTRA_CALL_ID);
            if (callNotifyId != 0 || (callIdExtra != null && !callIdExtra.isEmpty())) {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null && callNotifyId != 0) {
                        nm.cancel(callNotifyId);
                    }
                    Intent cancelBroadcast = new Intent(IncomingCallActivity.ACTION_CALL_CANCELLED);
                    cancelBroadcast.setPackage(getPackageName());
                    if (callIdExtra != null) {
                        cancelBroadcast.putExtra(IncomingCallActivity.EXTRA_CALL_ID, callIdExtra);
                    }
                    sendBroadcast(cancelBroadcast);
                } catch (Exception ignored) {
                }
            }

            int alarmNotifyId = intent.getIntExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, 0);
            if (alarmNotifyId != 0) {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (nm != null) {
                        nm.cancel(alarmNotifyId);
                    }
                    ClassAlarmService.stopAlarm(this, true);
                } catch (Exception ignored) {
                }
            }

            intent.removeExtra(EXTRA_TARGET_HREF);
            intent.removeExtra("href");
            intent.removeExtra(IncomingCallActivity.EXTRA_NOTIFY_ID);
            intent.removeExtra(IncomingCallActivity.EXTRA_CALL_ID);
            intent.removeExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID);
            storePendingNotificationHref(safeHref);

            if (dispatchImmediately && this.bridge != null && this.bridge.getWebView() != null) {
                final WebView webView = this.bridge.getWebView();
                dispatchNotificationHrefToWebView(webView, safeHref);
                webView.postDelayed(() -> {
                    String stillPending = readPendingNotificationHref(false);
                    if (!stillPending.isEmpty()) {
                        dispatchNotificationHrefToWebView(webView, stillPending);
                    }
                }, 350);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        captureNotificationIntent(getIntent(), false);
        createNotificationChannel();
        requestAppPermissionsIfNeeded();
        clearGroupedSystemNotifications();
        CampusFirebaseMessagingService.syncTopicsForIdentity(this);
        CampusFirebaseMessagingService.syncCurrentTokenToServer(this);
        CampusBackgroundNotificationService.schedulePeriodic(this);
        ClassAlarmScheduler.rescheduleFromPrefs(this);
        registerTopBackCallback();

        Window window = getWindow();
        window.getDecorView().setBackgroundColor(Color.parseColor("#0A0B0E"));
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.addFlags(WindowManager.LayoutParams.FLAG_DRAWS_SYSTEM_BAR_BACKGROUNDS);
        window.clearFlags(WindowManager.LayoutParams.FLAG_TRANSLUCENT_STATUS);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.parseColor("#0A0B0E"));

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
            WindowManager.LayoutParams lp = window.getAttributes();
            lp.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            window.setAttributes(lp);
        }

        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
        }

        if (this.bridge != null && this.bridge.getWebView() != null) {
            final WebView webView = this.bridge.getWebView();
            webView.setBackgroundColor(Color.parseColor("#0A0B0E"));
            webView.getSettings().setJavaScriptEnabled(true);
            webView.getSettings().setDomStorageEnabled(true);
            webView.getSettings().setMediaPlaybackRequiresUserGesture(false);
            webView.addJavascriptInterface(new ICSNativeBridge(), "ICSNativeBridge");

            // Ensure WebView grants getUserMedia microphone and camera requests when app permission is granted
            webView.setWebChromeClient(new BridgeWebChromeClient(this.bridge) {
                @Override
                public void onPermissionRequest(final PermissionRequest request) {
                    runOnUiThread(() -> {
                        try {
                            ArrayList<String> missingPerms = new ArrayList<>();
                            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                                != PackageManager.PERMISSION_GRANTED) {
                                missingPerms.add(Manifest.permission.RECORD_AUDIO);
                            }
                            if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.CAMERA)
                                != PackageManager.PERMISSION_GRANTED) {
                                missingPerms.add(Manifest.permission.CAMERA);
                            }
                            if (!missingPerms.isEmpty()) {
                                ActivityCompat.requestPermissions(
                                    MainActivity.this,
                                    missingPerms.toArray(new String[0]),
                                    1002
                                );
                            }
                            request.grant(request.getResources());
                        } catch (Exception e) {
                            super.onPermissionRequest(request);
                        }
                    });
                }
            });

            ViewCompat.setOnApplyWindowInsetsListener(webView, (v, windowInsets) -> {
                Insets insets = windowInsets.getInsets(WindowInsetsCompat.Type.systemBars() | WindowInsetsCompat.Type.displayCutout());
                float density = getResources().getDisplayMetrics().density;
                int topDp = Math.max(24, Math.round(insets.top / (density > 0 ? density : 1f)));
                lastStatusBarHeightDp = topDp;
                injectStatusBarHeight(webView, topDp);
                return WindowInsetsCompat.CONSUMED;
            });

            webView.postDelayed(() -> injectStatusBarHeight(webView, lastStatusBarHeightDp), 300);
            webView.postDelayed(() -> injectStatusBarHeight(webView, lastStatusBarHeightDp), 1200);
            webView.postDelayed(() -> injectStatusBarHeight(webView, lastStatusBarHeightDp), 2500);
            webView.postDelayed(() -> injectStatusBarHeight(webView, lastStatusBarHeightDp), 4500);

            if (!readPendingNotificationHref(false).isEmpty()) {
                webView.postDelayed(() -> {
                    String pending = readPendingNotificationHref(false);
                    if (!pending.isEmpty()) {
                        dispatchNotificationHrefToWebView(webView, pending);
                    }
                }, 700);
                webView.postDelayed(() -> {
                    String pending = readPendingNotificationHref(false);
                    if (!pending.isEmpty()) {
                        dispatchNotificationHrefToWebView(webView, pending);
                    }
                }, 1800);
            }
        }
    }

    private void createNotificationChannel() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
            NotificationChannel channel = new NotificationChannel(
                CHANNEL_ID,
                "ICS Academy Announcements & Attendance",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Notifications for Usthad announcements, holidays, and attendance updates");
            channel.enableVibration(true);
            NotificationManager manager = getSystemService(NotificationManager.class);
            if (manager != null) {
                manager.createNotificationChannel(channel);
            }
        }
    }

    private void requestAppPermissionsIfNeeded() {
        ArrayList<String> permsToRequest = new ArrayList<>();
        if (Build.VERSION.SDK_INT >= 33) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS)
                != PackageManager.PERMISSION_GRANTED) {
                permsToRequest.add(Manifest.permission.POST_NOTIFICATIONS);
            }
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.RECORD_AUDIO)
            != PackageManager.PERMISSION_GRANTED) {
            permsToRequest.add(Manifest.permission.RECORD_AUDIO);
        }
        if (ContextCompat.checkSelfPermission(this, Manifest.permission.CAMERA)
            != PackageManager.PERMISSION_GRANTED) {
            permsToRequest.add(Manifest.permission.CAMERA);
        }
        if (!permsToRequest.isEmpty()) {
            ActivityCompat.requestPermissions(
                this,
                permsToRequest.toArray(new String[0]),
                1001
            );
        }
    }

    @Override
    protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode == REQ_VOICE_RECOGNITION && this.bridge != null && this.bridge.getWebView() != null) {
            final WebView webView = this.bridge.getWebView();
            String spokenText = "";
            if (resultCode == RESULT_OK && data != null) {
                ArrayList<String> matches = data.getStringArrayListExtra(RecognizerIntent.EXTRA_RESULTS);
                if (matches != null && !matches.isEmpty() && matches.get(0) != null) {
                    spokenText = matches.get(0);
                }
            }
            final String escaped = spokenText
                .replace("\\", "\\\\")
                .replace("'", "\\'")
                .replace("\n", " ");
            final String js = "window.dispatchEvent(new CustomEvent('ics-native-voice-result',{detail:{text:'" + escaped + "'}}));";
            webView.post(() -> webView.evaluateJavascript(js, null));
        }
    }

    private void injectStatusBarHeight(final WebView webView, final int topDp) {
        if (webView == null) return;
        final String js = "try{document.documentElement.style.setProperty('--android-status-bar-height','" + topDp + "px');}catch(e){}";
        webView.post(() -> webView.evaluateJavascript(js, null));
    }

    private void registerTopBackCallback() {
        try {
            if (icsBackCallback == null) {
                icsBackCallback = new OnBackPressedCallback(true) {
                    @Override
                    public void handleOnBackPressed() {
                        handleNativeBackPress();
                    }
                };
                getOnBackPressedDispatcher().addCallback(this, icsBackCallback);
            } else {
                icsBackCallback.setEnabled(true);
            }
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && icsBackInvokedCallback == null) {
                icsBackInvokedCallback = registerApi33BackCallback();
            }
        } catch (Exception ignored) {
        }
    }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private Object registerApi33BackCallback() {
        try {
            OnBackInvokedCallback cb = new OnBackInvokedCallback() {
                @Override
                public void onBackInvoked() {
                    handleNativeBackPress();
                }
            };
            getOnBackInvokedDispatcher().registerOnBackInvokedCallback(
                OnBackInvokedDispatcher.PRIORITY_OVERLAY,
                cb
            );
            return cb;
        } catch (Exception ignored) {
            return null;
        }
    }

    @RequiresApi(Build.VERSION_CODES.TIRAMISU)
    private void unregisterApi33BackCallback(Object cbObj) {
        try {
            if (cbObj instanceof OnBackInvokedCallback) {
                getOnBackInvokedDispatcher().unregisterOnBackInvokedCallback((OnBackInvokedCallback) cbObj);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    @SuppressWarnings("deprecation")
    public void onBackPressed() {
        handleNativeBackPress();
    }

    @Override
    public boolean onKeyDown(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK) {
            event.startTracking();
            return true;
        }
        return super.onKeyDown(keyCode, event);
    }

    @Override
    public boolean onKeyUp(int keyCode, KeyEvent event) {
        if (keyCode == KeyEvent.KEYCODE_BACK && event.isTracking() && !event.isCanceled()) {
            handleNativeBackPress();
            return true;
        }
        return super.onKeyUp(keyCode, event);
    }

    private void handleNativeBackPress() {
        long dispatchNow = System.currentTimeMillis();
        if ((dispatchNow - lastNativeBackDispatchMs) < 220L) {
            return;
        }
        lastNativeBackDispatchMs = dispatchNow;

        if (bridge != null && bridge.getWebView() != null) {
            final WebView webView = bridge.getWebView();
            webView.post(() -> webView.evaluateJavascript(
                "(function(){try{if(typeof window.__icsHandleNativeBack==='function'){return window.__icsHandleNativeBack()?'handled':'exit';}}catch(e){}return 'fallback';})()",
                result -> {
                    if (result != null && result.contains("fallback")) {
                        long now = System.currentTimeMillis();
                        if (lastFallbackBackTapMs > 0L && (now - lastFallbackBackTapMs) >= 280L && (now - lastFallbackBackTapMs) <= 2200L) {
                            lastFallbackBackTapMs = 0L;
                            moveTaskToBack(true);
                            finish();
                        } else {
                            lastFallbackBackTapMs = now;
                            Toast.makeText(MainActivity.this, "Tap again to exit", Toast.LENGTH_SHORT).show();
                        }
                    }
                }
            ));
        } else {
            long now = System.currentTimeMillis();
            if (lastFallbackBackTapMs > 0L && (now - lastFallbackBackTapMs) >= 280L && (now - lastFallbackBackTapMs) <= 2200L) {
                lastFallbackBackTapMs = 0L;
                moveTaskToBack(true);
                finish();
            } else {
                lastFallbackBackTapMs = now;
                Toast.makeText(MainActivity.this, "Tap again to exit", Toast.LENGTH_SHORT).show();
            }
        }
    }

    @Override
    public void onResume() {
        super.onResume();
        activeInstance = this;
        activityInForeground = true;
        if (icsBackCallback != null) {
            icsBackCallback.setEnabled(true);
        }
        clearGroupedSystemNotifications();
        CampusFirebaseMessagingService.syncTopicsForIdentity(this);
        CampusFirebaseMessagingService.syncCurrentTokenToServer(this);
    }

    @Override
    public void onPause() {
        activityInForeground = false;
        super.onPause();
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        clearGroupedSystemNotifications();
        captureNotificationIntent(intent, true);
    }

    @Override
    public void onStop() {
        activityInForeground = false;
        super.onStop();
        try {
            android.content.SharedPreferences prefs = getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            prefs.edit().putLong("lastActiveMs", System.currentTimeMillis()).apply();
        } catch (Exception ignored) {
        }
        CampusBackgroundNotificationService.schedulePeriodic(this);
        CampusBackgroundNotificationService.scheduleQuickCheck(this);
    }

    @Override
    public void onDestroy() {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU && icsBackInvokedCallback != null) {
            unregisterApi33BackCallback(icsBackInvokedCallback);
            icsBackInvokedCallback = null;
        }
        if (activeInstance == this) {
            activeInstance = null;
        }
        super.onDestroy();
    }

    private void clearGroupedSystemNotifications() {
        synchronized (groupedNotificationLines) {
            groupedNotificationLines.clear();
            groupedNotificationLatestTs = 0L;
        }
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                manager.cancel(GROUPED_NOTIFICATION_ID);
            }
        } catch (Exception ignored) {
        }
        CampusFirebaseMessagingService.clearPendingNotifications(this);
    }

    public class ICSNativeBridge {
        @JavascriptInterface
        public int getStatusBarHeightDp() {
            return lastStatusBarHeightDp;
        }

        @JavascriptInterface
        public void requestMicrophonePermission() {
            runOnUiThread(() -> {
                if (ContextCompat.checkSelfPermission(MainActivity.this, Manifest.permission.RECORD_AUDIO)
                    != PackageManager.PERMISSION_GRANTED) {
                    ActivityCompat.requestPermissions(
                        MainActivity.this,
                        new String[]{Manifest.permission.RECORD_AUDIO},
                        1002
                    );
                }
            });
        }

        @JavascriptInterface
        public boolean startVoiceInput(final String langCode) {
            try {
                Intent intent = new Intent(RecognizerIntent.ACTION_RECOGNIZE_SPEECH);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE_MODEL, RecognizerIntent.LANGUAGE_MODEL_FREE_FORM);
                intent.putExtra(RecognizerIntent.EXTRA_LANGUAGE, (langCode != null && !langCode.isEmpty()) ? langCode : "en-IN");
                intent.putExtra(RecognizerIntent.EXTRA_PROMPT, "Speak to Da'wa College Chatbot");
                startActivityForResult(intent, REQ_VOICE_RECOGNITION);
                return true;
            } catch (Exception e) {
                return false;
            }
        }

        @JavascriptInterface
        public void setStatusBarTheme(final boolean isDark) {
            runOnUiThread(() -> {
                Window window = getWindow();
                WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
                if (controller != null) {
                    controller.setAppearanceLightStatusBars(!isDark);
                }
            });
        }

        @JavascriptInterface
        public void clearNotifications() {
            runOnUiThread(() -> clearGroupedSystemNotifications());
        }

        @JavascriptInterface
        public void syncNotificationIdentity(
            final String actorId,
            final String actorName,
            final String role,
            final String className,
            final String assignedClassesJson
        ) {
            try {
                if (actorId == null || actorId.trim().isEmpty()) return;
                android.content.SharedPreferences prefs = getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
                android.content.SharedPreferences.Editor editor = prefs.edit()
                    .putString("actorId", actorId.trim())
                    .putString("actorName", actorName != null ? actorName.trim() : "")
                    .putString("role", role != null ? role.trim() : "student")
                    .putString("className", className != null ? className.trim() : "")
                    .putString("assignedClassesJson", assignedClassesJson != null ? assignedClassesJson : "[]");
                if (!prefs.contains("lastActiveMs")) {
                    editor.putLong("lastActiveMs", System.currentTimeMillis());
                }
                editor.apply();
                CampusFirebaseMessagingService.syncTopicsForIdentity(MainActivity.this);
                CampusFirebaseMessagingService.syncCurrentTokenToServer(MainActivity.this);
                CampusBackgroundNotificationService.schedulePeriodic(MainActivity.this);
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void scheduleUsthadAlarms(final String scheduleJson) {
            try {
                ClassAlarmScheduler.saveAndSchedule(MainActivity.this, scheduleJson);
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void stopActiveAlarm() {
            try {
                ClassAlarmService.stopAlarm(MainActivity.this, true);
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public String getAlarmPermissionStatus() {
            JSONObject obj = new JSONObject();
            try {
                boolean notifEnabled = NotificationManagerCompat.from(MainActivity.this).areNotificationsEnabled();
                boolean exactAlarmAllowed = true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                    AlarmManager am = (AlarmManager) getSystemService(Context.ALARM_SERVICE);
                    exactAlarmAllowed = am == null || am.canScheduleExactAlarms();
                }
                boolean fullScreenAllowed = canUseFullScreenIntent();
                boolean overlayAllowed = canDrawOverlays();
                boolean batteryIgnored = true;
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    PowerManager pm = (PowerManager) getSystemService(Context.POWER_SERVICE);
                    batteryIgnored = pm == null || pm.isIgnoringBatteryOptimizations(getPackageName());
                }
                obj.put("notificationsEnabled", notifEnabled);
                obj.put("exactAlarmAllowed", exactAlarmAllowed);
                obj.put("fullScreenIntentAllowed", fullScreenAllowed);
                obj.put("overlayAllowed", overlayAllowed);
                obj.put("batteryOptimizationIgnored", batteryIgnored);
                obj.put("androidSdk", Build.VERSION.SDK_INT);
            } catch (Exception ignored) {
            }
            return obj.toString();
        }

        @JavascriptInterface
        public boolean canDrawOverlays() {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                try {
                    return Settings.canDrawOverlays(MainActivity.this);
                } catch (Exception ignored) {
                    return false;
                }
            }
            return true;
        }

        @JavascriptInterface
        public void openOverlayPermissionSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        Intent intent = new Intent(
                            Settings.ACTION_MANAGE_OVERLAY_PERMISSION,
                            Uri.parse("package:" + getPackageName())
                        );
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                        return;
                    }
                } catch (Exception ignored) {
                }
                openAppInfoSettings();
            });
        }

        @JavascriptInterface
        public void openExactAlarmSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                        return;
                    }
                } catch (Exception ignored) {
                }
                openAppInfoSettings();
            });
        }

        @JavascriptInterface
        public void requestIgnoreBatteryOptimizations() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        Intent intent = new Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                        return;
                    }
                } catch (Exception ignored) {
                }
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                        Intent fallback = new Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS);
                        fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(fallback);
                        return;
                    }
                } catch (Exception ignored) {
                }
                openAppInfoSettings();
            });
        }

        @JavascriptInterface
        public void openNotificationSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                        return;
                    }
                } catch (Exception ignored) {
                }
                openAppInfoSettings();
            });
        }

        @JavascriptInterface
        public void openAppInfoSettings() {
            runOnUiThread(() -> {
                try {
                    Intent fallback = new Intent(Settings.ACTION_APPLICATION_DETAILS_SETTINGS);
                    fallback.setData(Uri.parse("package:" + getPackageName()));
                    fallback.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                    startActivity(fallback);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public boolean scheduleClosedAppTestAlarm(final int delaySeconds, final String ringtone, final boolean soundEnabled, final boolean vibrationEnabled) {
            try {
                return ClassAlarmScheduler.scheduleClosedAppTestAlarm(
                    MainActivity.this,
                    delaySeconds,
                    ringtone,
                    soundEnabled,
                    vibrationEnabled,
                    "class-start"
                );
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public boolean scheduleClosedAppTestAlarmWithKind(final int delaySeconds, final String ringtone, final boolean soundEnabled, final boolean vibrationEnabled, final String alarmKind) {
            try {
                return ClassAlarmScheduler.scheduleClosedAppTestAlarm(
                    MainActivity.this,
                    delaySeconds,
                    ringtone,
                    soundEnabled,
                    vibrationEnabled,
                    alarmKind
                );
            } catch (Exception ignored) {
                return false;
            }
        }

        @JavascriptInterface
        public void previewNativeAlarmPopup(final String alarmJson) {
            runOnUiThread(() -> {
                try {
                    JSONObject obj = (alarmJson != null && !alarmJson.trim().isEmpty())
                        ? new JSONObject(alarmJson.trim())
                        : new JSONObject();
                    String kind = obj.optString("alarmKind", "class-start");
                    String title = obj.optString("title", "ICS Academy Class Alarm");
                    String body = obj.optString("body", "Time for class attendance");
                    String usthadName = obj.optString("usthadName", ClassAlarmScheduler.getActorNameInPrefs(MainActivity.this));
                    String classLabel = obj.optString("classLabel", "BS 3");
                    String periodLabel = obj.optString("periodLabel", "Period 1");
                    String subject = obj.optString("subject", "Scheduled Class");
                    String timeRange = obj.optString("timeRange", "08:00 - 08:45 am");
                    int durationSec = Math.max(15, Math.min(60, obj.optInt("durationSeconds", 30)));
                    String ringtone = obj.optString("ringtone", ClassAlarmScheduler.getRingtoneInPrefs(MainActivity.this));
                    boolean soundEnabled = obj.optBoolean("soundEnabled", ClassAlarmScheduler.isSoundEnabledInPrefs(MainActivity.this));
                    boolean vibrationEnabled = obj.optBoolean("vibrationEnabled", ClassAlarmScheduler.isVibrationEnabledInPrefs(MainActivity.this));

                    Intent previewIntent = new Intent(MainActivity.this, ClassAlarmActivity.class);
                    previewIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_ALARM_KIND, kind);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_TITLE, title);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_BODY, body);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_USTHAD_NAME, usthadName);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_CLASS_LABEL, classLabel);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_PERIOD_LABEL, periodLabel);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_SUBJECT, subject);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_TIME_RANGE, timeRange);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_HREF_YES, "#usthad-attendance");
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_HREF_NO, "#usthad-attendance");
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_DURATION_SECONDS, durationSec);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, 0);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_SOUND_ENABLED, soundEnabled);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_VIBRATION_ENABLED, vibrationEnabled);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_RINGTONE, ringtone);
                    previewIntent.putExtra(ClassAlarmActivity.EXTRA_IS_PREVIEW, true);
                    startActivity(previewIntent);
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public boolean canUseFullScreenIntent() {
            if (Build.VERSION.SDK_INT >= 34) {
                try {
                    NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    return nm == null || nm.canUseFullScreenIntent();
                } catch (Exception ignored) {
                    return true;
                }
            }
            return true;
        }

        @JavascriptInterface
        public void openFullScreenIntentSettings() {
            runOnUiThread(() -> {
                try {
                    if (Build.VERSION.SDK_INT >= 34) {
                        Intent intent = new Intent(Settings.ACTION_MANAGE_APP_USE_FULL_SCREEN_INTENT);
                        intent.setData(Uri.parse("package:" + getPackageName()));
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    } else {
                        Intent intent = new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS);
                        intent.putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName());
                        intent.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK);
                        startActivity(intent);
                    }
                } catch (Exception ignored) {
                    openAppInfoSettings();
                }
            });
        }

        @JavascriptInterface
        public String peekPendingNotificationHref() {
            return readPendingNotificationHref(false);
        }

        @JavascriptInterface
        public String consumePendingNotificationHref() {
            return readPendingNotificationHref(true);
        }

        @JavascriptInterface
        public void showNotification(final String title, final String message) {
            showNotificationWithHref(title, message, "#notices");
        }

        @JavascriptInterface
        public void showChatNotification(
            final String title,
            final String message,
            final String href,
            final String senderId,
            final String senderAvatarUrl
        ) {
            showChatNotificationWithTime(title, message, href, senderId, senderAvatarUrl, 0L);
        }

        @JavascriptInterface
        public void showChatNotificationWithTime(
            final String title,
            final String message,
            final String href,
            final String senderId,
            final String senderAvatarUrl,
            final long eventTimestampMs
        ) {
            final String safeTitle = cleanNotificationTitle(title);
            final String safeMessage = (message != null) ? message.trim() : "";
            final String rawSafeHref = sanitizeTargetHref(href);
            final String finalHref = rawSafeHref.isEmpty() ? "#campus-chat" : rawSafeHref;
            final String finalSenderId = (senderId != null) ? senderId.trim() : "";
            final String finalSenderAvatar = (senderAvatarUrl != null) ? senderAvatarUrl.trim() : "";
            new Thread(() -> CampusFirebaseMessagingService.postWhatsAppChatNotification(
                MainActivity.this.getApplicationContext(),
                safeTitle,
                safeMessage,
                finalHref,
                "",
                "",
                "",
                finalSenderId,
                finalSenderAvatar,
                eventTimestampMs
            )).start();
        }

        @JavascriptInterface
        public void showNotificationWithHref(final String title, final String message, final String href) {
            showNotificationWithHrefAndTime(title, message, href, 0L);
        }

        @JavascriptInterface
        public void showNotificationWithHrefAndTime(
            final String title,
            final String message,
            final String href,
            final long eventTimestampMs
        ) {
            String preHref = sanitizeTargetHref(href);
            if (preHref.startsWith("#campus-chat")) {
                showChatNotificationWithTime(title, message, preHref, "", "", eventTimestampMs);
                return;
            }
            runOnUiThread(() -> {
                try {
                    String safeTitle = cleanNotificationTitle(title);
                    String safeMessage = (message != null) ? message.trim() : "";
                    String safeHref = sanitizeTargetHref(href);
                    if (safeHref.isEmpty()) safeHref = "#notices";

                    long nowMs = System.currentTimeMillis();
                    long resolvedTs = (eventTimestampMs > 1_500_000_000_000L)
                        ? Math.min(eventTimestampMs, nowMs)
                        : nowMs;

                    String combinedLine = safeMessage.isEmpty() ? safeTitle : (safeTitle + ": " + safeMessage);

                    int totalCount;
                    long effectiveGroupTs;
                    ArrayList<String> snapshotLines;
                    synchronized (groupedNotificationLines) {
                        groupedNotificationLines.add(combinedLine);
                        while (groupedNotificationLines.size() > 10) {
                            groupedNotificationLines.remove(0);
                        }
                        if (resolvedTs > groupedNotificationLatestTs) {
                            groupedNotificationLatestTs = resolvedTs;
                        }
                        effectiveGroupTs = groupedNotificationLatestTs > 1_500_000_000_000L
                            ? groupedNotificationLatestTs
                            : nowMs;
                        totalCount = groupedNotificationLines.size();
                        snapshotLines = new ArrayList<>(groupedNotificationLines);
                    }

                    Intent intent = new Intent(MainActivity.this, MainActivity.class);
                    intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                    intent.putExtra(EXTRA_TARGET_HREF, safeHref);
                    int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                        ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                        : PendingIntent.FLAG_UPDATE_CURRENT;
                    PendingIntent pendingIntent = PendingIntent.getActivity(MainActivity.this, GROUPED_NOTIFICATION_ID, intent, flags);

                    String headerTitle = totalCount == 1
                        ? safeTitle
                        : ("ICS Academy • " + totalCount + " New Updates");
                    String contentPreview = totalCount == 1
                        ? safeMessage
                        : combinedLine;

                    NotificationCompat.InboxStyle inboxStyle = new NotificationCompat.InboxStyle()
                        .setBigContentTitle(headerTitle);
                    for (String line : snapshotLines) {
                        inboxStyle.addLine(line);
                    }
                    if (totalCount > 1) {
                        inboxStyle.setSummaryText(totalCount + " updates");
                    }

                    Bitmap icsLogoBmp = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
                    NotificationCompat.Builder builder = new NotificationCompat.Builder(MainActivity.this, CHANNEL_ID)
                        .setSmallIcon(R.drawable.ic_stat_ics)
                        .setLargeIcon(icsLogoBmp)
                        .setColor(Color.parseColor("#009245"))
                        .setContentTitle(headerTitle)
                        .setContentText(contentPreview)
                        .setStyle(inboxStyle)
                        .setGroup(CampusFirebaseMessagingService.ICS_NOTIF_GROUP_KEY)
                        .setWhen(effectiveGroupTs)
                        .setShowWhen(true)
                        .setNumber(totalCount)
                        .setOnlyAlertOnce(true)
                        .setPriority(NotificationCompat.PRIORITY_HIGH)
                        .setAutoCancel(true)
                        .setContentIntent(pendingIntent);

                    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (manager != null) {
                        manager.notify(GROUPED_NOTIFICATION_ID, builder.build());
                    }
                } catch (Exception ignored) {
                }
            });
        }

        @JavascriptInterface
        public String getNativeDeliveredNotificationIdsJson() {
            JSONArray arr = new JSONArray();
            try {
                SharedPreferences prefs = MainActivity.this.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
                Set<String> seen;
                synchronized (CampusFirebaseMessagingService.class) {
                    seen = new HashSet<String>(prefs.getStringSet("seenNotifIds", new HashSet<String>()));
                }
                for (String id : seen) {
                    if (id != null && !id.trim().isEmpty()) {
                        arr.put(id.trim());
                    }
                }
            } catch (Exception ignored) {
            }
            return arr.toString();
        }

        @JavascriptInterface
        public String getNativeFiredAlarmTagsJson() {
            return ClassAlarmScheduler.getFiredAlarmTagsJson(MainActivity.this);
        }

        @JavascriptInterface
        public void markNativeNotificationSeen(final String notifId) {
            if (notifId == null || notifId.trim().isEmpty()) return;
            final String cleanId = notifId.trim();
            try {
                SharedPreferences prefs = MainActivity.this.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
                synchronized (CampusFirebaseMessagingService.class) {
                    Set<String> seen = new HashSet<String>(prefs.getStringSet("seenNotifIds", new HashSet<String>()));
                    if (seen.contains(cleanId)) return;
                    seen.add(cleanId);
                    if (seen.size() > 160) {
                        ArrayList<String> list = new ArrayList<String>(seen);
                        seen = new HashSet<String>(list.subList(list.size() - 120, list.size()));
                    }
                    prefs.edit().putStringSet("seenNotifIds", seen).apply();
                }
            } catch (Exception ignored) {
            }
        }

        @JavascriptInterface
        public void clearWebCacheAndReload() {
            runOnUiThread(() -> {
                if (bridge != null && bridge.getWebView() != null) {
                    WebView webView = bridge.getWebView();
                    webView.clearCache(true);
                    webView.reload();
                }
            });
        }

        @JavascriptInterface
        public void downloadAndInstallApk(final String apkUrl) {
            runOnUiThread(() -> {
                try {
                    if (bridge != null && bridge.getWebView() != null) {
                        WebView webView = bridge.getWebView();
                        webView.clearCache(true);
                        webView.reload();
                    }
                    Toast.makeText(MainActivity.this, "ICS Academy updated!", Toast.LENGTH_SHORT).show();
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "Update error: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }

        @JavascriptInterface
        public boolean supportsNativeBack() {
            return true;
        }

        @JavascriptInterface
        public void exitApp() {
            runOnUiThread(() -> {
                try {
                    moveTaskToBack(true);
                    finish();
                } catch (Exception ignored) {
                    finish();
                }
            });
        }

        @JavascriptInterface
        public void printCurrentPage(final String jobName) {
            runOnUiThread(() -> {
                if (bridge == null || bridge.getWebView() == null) return;
                WebView webView = bridge.getWebView();
                PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
                if (printManager != null) {
                    String safeJob = (jobName != null && !jobName.isEmpty()) ? jobName : "ICS_Academy_Document";
                    PrintDocumentAdapter adapter = webView.createPrintDocumentAdapter(safeJob);
                    printManager.print(safeJob, adapter, new PrintAttributes.Builder().build());
                }
            });
        }

        @JavascriptInterface
        public void saveAndOpenFile(final String base64Data, final String fileName, final String mimeType, final String action) {
            runOnUiThread(() -> {
                try {
                    String cleanBase64 = base64Data;
                    if (cleanBase64.contains(",")) {
                        cleanBase64 = cleanBase64.substring(cleanBase64.indexOf(",") + 1);
                    }
                    byte[] bytes = Base64.decode(cleanBase64, Base64.DEFAULT);
                    String safeName = (fileName != null && !fileName.trim().isEmpty())
                        ? fileName.replaceAll("[^a-zA-Z0-9._-]", "_")
                        : ("ICS_Academy_" + System.currentTimeMillis() + ".pdf");
                    String resolvedMime = (mimeType != null && !mimeType.trim().isEmpty())
                        ? mimeType
                        : "application/pdf";

                    File cacheDir = new File(getCacheDir(), "shared_pdfs");
                    if (!cacheDir.exists()) cacheDir.mkdirs();
                    final File cacheFile = new File(cacheDir, safeName);
                    try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                        fos.write(bytes);
                        fos.flush();
                    }

                    if ("print".equalsIgnoreCase(action) && resolvedMime.contains("pdf")) {
                        printPdfFile(cacheFile, safeName);
                        return;
                    }

                    Uri publicDownloadUri = null;
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
                        ContentValues values = new ContentValues();
                        values.put(MediaStore.Downloads.DISPLAY_NAME, safeName);
                        values.put(MediaStore.Downloads.MIME_TYPE, resolvedMime);
                        values.put(MediaStore.Downloads.RELATIVE_PATH, Environment.DIRECTORY_DOWNLOADS + "/ICS-Academy");
                        ContentResolver resolver = getContentResolver();
                        publicDownloadUri = resolver.insert(MediaStore.Downloads.EXTERNAL_CONTENT_URI, values);
                        if (publicDownloadUri != null) {
                            try (OutputStream os = resolver.openOutputStream(publicDownloadUri)) {
                                if (os != null) {
                                    os.write(bytes);
                                    os.flush();
                                }
                            }
                        }
                    } else {
                        File dlDir = Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_DOWNLOADS);
                        if (!dlDir.exists()) dlDir.mkdirs();
                        File outFile = new File(dlDir, safeName);
                        try (FileOutputStream fos = new FileOutputStream(outFile)) {
                            fos.write(bytes);
                            fos.flush();
                        }
                    }

                    Toast.makeText(MainActivity.this, "Saved to Downloads: " + safeName, Toast.LENGTH_LONG).show();

                    Uri shareUri = FileProvider.getUriForFile(
                        MainActivity.this,
                        getPackageName() + ".fileprovider",
                        cacheFile
                    );

                    Intent viewIntent = new Intent(Intent.ACTION_VIEW);
                    viewIntent.setDataAndType(shareUri, resolvedMime);
                    viewIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION | Intent.FLAG_ACTIVITY_NEW_TASK);

                    if (viewIntent.resolveActivity(getPackageName() != null ? getPackageManager() : null) != null) {
                        startActivity(Intent.createChooser(viewIntent, safeName));
                    } else {
                        Intent shareIntent = new Intent(Intent.ACTION_SEND);
                        shareIntent.setType(resolvedMime);
                        shareIntent.putExtra(Intent.EXTRA_STREAM, shareUri);
                        shareIntent.addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
                        startActivity(Intent.createChooser(shareIntent, safeName));
                    }
                } catch (Exception e) {
                    Toast.makeText(MainActivity.this, "File error: " + e.getMessage(), Toast.LENGTH_LONG).show();
                }
            });
        }

        private void printPdfFile(final File pdfFile, final String jobName) {
            PrintManager printManager = (PrintManager) getSystemService(Context.PRINT_SERVICE);
            if (printManager == null) return;

            PrintDocumentAdapter adapter = new PrintDocumentAdapter() {
                @Override
                public void onLayout(PrintAttributes oldAttributes, PrintAttributes newAttributes, CancellationSignal cancellationSignal, LayoutResultCallback callback, Bundle extras) {
                    if (cancellationSignal.isCanceled()) {
                        callback.onLayoutCancelled();
                        return;
                    }
                    PrintDocumentInfo info = new PrintDocumentInfo.Builder(jobName)
                        .setContentType(PrintDocumentInfo.CONTENT_TYPE_DOCUMENT)
                        .setPageCount(PrintDocumentInfo.PAGE_COUNT_UNKNOWN)
                        .build();
                    callback.onLayoutFinished(info, true);
                }

                @Override
                public void onWrite(PageRange[] pages, ParcelFileDescriptor destination, CancellationSignal cancellationSignal, WriteResultCallback callback) {
                    try (InputStream in = new FileInputStream(pdfFile);
                         OutputStream out = new FileOutputStream(destination.getFileDescriptor())) {
                        byte[] buf = new byte[8192];
                        int len;
                        while ((len = in.read(buf)) > 0) {
                            if (cancellationSignal.isCanceled()) {
                                callback.onWriteCancelled();
                                return;
                            }
                            out.write(buf, 0, len);
                        }
                        callback.onWriteFinished(new PageRange[]{PageRange.ALL_PAGES});
                    } catch (Exception e) {
                        callback.onWriteFailed(e.getMessage());
                    }
                }
            };

            printManager.print(jobName, adapter, new PrintAttributes.Builder().build());
        }
    }
}
