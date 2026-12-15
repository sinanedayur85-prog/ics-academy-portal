package com.icsacademy.manhappatta;

import android.app.KeyguardManager;
import android.app.NotificationManager;
import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;
import android.content.IntentFilter;
import android.graphics.Color;
import android.graphics.Typeface;
import android.graphics.drawable.GradientDrawable;
import android.media.AudioAttributes;
import android.media.Ringtone;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.view.animation.AlphaAnimation;
import android.view.animation.Animation;
import android.widget.FrameLayout;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.view.WindowCompat;

import java.net.URLEncoder;

public class IncomingCallActivity extends AppCompatActivity {
    public static final String ACTION_CALL_CANCELLED = "com.icsacademy.manhappatta.ACTION_CALL_CANCELLED";
    public static final String EXTRA_CALL_ID = "ics_call_id";
    public static final String EXTRA_CALL_TYPE = "ics_call_type";
    public static final String EXTRA_CALLER_ID = "ics_caller_id";
    public static final String EXTRA_CALLER_NAME = "ics_caller_name";
    public static final String EXTRA_CALLER_SUBTITLE = "ics_caller_subtitle";
    public static final String EXTRA_CALLER_AVATAR = "ics_caller_avatar";
    public static final String EXTRA_ROOM_ID = "ics_room_id";
    public static final String EXTRA_NOTIFY_ID = "ics_call_notify_id";

    private String callId = "";
    private String callType = "voice";
    private String callerId = "";
    private String callerName = "ICS Academy";
    private String callerSubtitle = "";
    private String callerAvatarUrl = "";
    private String roomId = "";
    private int notifyId = 0;

    private Ringtone ringtone;
    private Vibrator vibrator;
    private boolean receiverRegistered = false;
    private Typeface fontSoraBold = Typeface.DEFAULT_BOLD;
    private Typeface fontPoppinsSemiBold = Typeface.DEFAULT_BOLD;
    private Typeface fontPoppinsRegular = Typeface.DEFAULT;
    private Typeface fontArabicBold = Typeface.DEFAULT_BOLD;
    private Typeface fontArabicRegular = Typeface.DEFAULT;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private final Runnable autoTimeoutRunnable = () -> {
        stopRingAndVibrate();
        cancelCallNotification();
        finish();
    };

    private final BroadcastReceiver cancelReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            String cancelledId = intent.getStringExtra(EXTRA_CALL_ID);
            if (cancelledId == null || cancelledId.isEmpty() || cancelledId.equals(callId)) {
                stopRingAndVibrate();
                cancelCallNotification();
                finish();
            }
        }
    };

    private int dp(int value) {
        return Math.round(TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value,
            getResources().getDisplayMetrics()
        ));
    }

    private String buildInitials(String name) {
        if (name == null || name.trim().isEmpty()) return "IC";
        String[] parts = name.trim().split("\\s+");
        StringBuilder sb = new StringBuilder();
        for (String p : parts) {
            if (p != null && !p.isEmpty()) {
                sb.append(Character.toUpperCase(p.charAt(0)));
                if (sb.length() >= 2) break;
            }
        }
        return sb.length() > 0 ? sb.toString() : "IC";
    }

    private boolean containsArabic(String value) {
        if (value == null || value.isEmpty()) return false;
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (ch >= 0x0600 && ch <= 0x06FF) return true;
        }
        return false;
    }

    private Typeface loadAppFont(String assetPath, Typeface fallback) {
        try {
            Typeface loaded = Typeface.createFromAsset(getAssets(), assetPath);
            if (loaded != null) return loaded;
        } catch (Exception ignored) {
        }
        return fallback;
    }

    private void initAppFonts() {
        fontSoraBold = loadAppFont("fonts/Sora-Bold.ttf", Typeface.DEFAULT_BOLD);
        fontPoppinsSemiBold = loadAppFont("fonts/Poppins-SemiBold.ttf", Typeface.DEFAULT_BOLD);
        fontPoppinsRegular = loadAppFont("fonts/Poppins-Regular.ttf", Typeface.DEFAULT);
        fontArabicBold = loadAppFont("fonts/UthmanTN1-Bold.ttf", Typeface.DEFAULT_BOLD);
        fontArabicRegular = loadAppFont("fonts/UthmanTN1-Regular.ttf", fontArabicBold);
    }

    @Override
    protected void onCreate(Bundle savedInstanceState) {
        super.onCreate(savedInstanceState);

        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O_MR1) {
            setShowWhenLocked(true);
            setTurnScreenOn(true);
        }
        Window window = getWindow();
        window.addFlags(
            WindowManager.LayoutParams.FLAG_KEEP_SCREEN_ON
                | WindowManager.LayoutParams.FLAG_SHOW_WHEN_LOCKED
                | WindowManager.LayoutParams.FLAG_TURN_SCREEN_ON
        );
        WindowCompat.setDecorFitsSystemWindows(window, false);
        window.setStatusBarColor(Color.TRANSPARENT);
        window.setNavigationBarColor(Color.parseColor("#040A08"));

        initAppFonts();
        readCallExtras(getIntent());
        setContentView(buildPhoneCallLayout());

        try {
            IntentFilter filter = new IntentFilter(ACTION_CALL_CANCELLED);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(cancelReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(cancelReceiver, filter);
            }
            receiverRegistered = true;
        } catch (Exception ignored) {
        }

        startRingAndVibrate();
        handler.postDelayed(autoTimeoutRunnable, 45_000L);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readCallExtras(intent);
        setContentView(buildPhoneCallLayout());
    }

    private void readCallExtras(Intent intent) {
        if (intent == null) return;
        String cid = intent.getStringExtra(EXTRA_CALL_ID);
        String ctype = intent.getStringExtra(EXTRA_CALL_TYPE);
        String crid = intent.getStringExtra(EXTRA_CALLER_ID);
        String cname = intent.getStringExtra(EXTRA_CALLER_NAME);
        String csub = intent.getStringExtra(EXTRA_CALLER_SUBTITLE);
        String cavatar = intent.getStringExtra(EXTRA_CALLER_AVATAR);
        String rid = intent.getStringExtra(EXTRA_ROOM_ID);
        int nid = intent.getIntExtra(EXTRA_NOTIFY_ID, 0);

        callId = cid != null ? cid.trim() : "";
        callType = "video".equalsIgnoreCase(ctype) ? "video" : "voice";
        callerId = crid != null ? crid.trim() : "";
        callerName = (cname != null && !cname.trim().isEmpty()) ? cname.trim() : "ICS Academy";
        callerSubtitle = csub != null ? csub.trim() : "";
        callerAvatarUrl = cavatar != null ? cavatar.trim() : "";
        roomId = rid != null ? rid.trim() : "";
        notifyId = nid != 0 ? nid : CampusFirebaseMessagingService.computeCallNotifyId(callId);
    }

    private View buildPhoneCallLayout() {
        GradientDrawable bg = new GradientDrawable(
            GradientDrawable.Orientation.TOP_BOTTOM,
            new int[]{
                Color.parseColor("#083327"),
                Color.parseColor("#061712"),
                Color.parseColor("#040807")
            }
        );

        LinearLayout root = new LinearLayout(this);
        root.setOrientation(LinearLayout.VERTICAL);
        root.setGravity(Gravity.CENTER_HORIZONTAL);
        root.setBackground(bg);
        root.setPadding(dp(28), dp(68), dp(28), dp(54));

        // Top Header Badge with pure black circular transparent ICS logo mark
        LinearLayout badgeRow = new LinearLayout(this);
        badgeRow.setOrientation(LinearLayout.HORIZONTAL);
        badgeRow.setGravity(Gravity.CENTER_VERTICAL);
        badgeRow.setPadding(dp(8), dp(6), dp(14), dp(6));
        GradientDrawable badgeBg = new GradientDrawable();
        badgeBg.setColor(Color.parseColor("#2210B981"));
        badgeBg.setCornerRadius(dp(999));
        badgeBg.setStroke(dp(1), Color.parseColor("#4434D399"));
        badgeRow.setBackground(badgeBg);

        LinearLayout logoCircle = new LinearLayout(this);
        logoCircle.setGravity(Gravity.CENTER);
        GradientDrawable blackCircle = new GradientDrawable();
        blackCircle.setShape(GradientDrawable.OVAL);
        blackCircle.setColor(Color.BLACK);
        logoCircle.setBackground(blackCircle);
        LinearLayout.LayoutParams logoCircleLp = new LinearLayout.LayoutParams(dp(26), dp(26));
        logoCircleLp.rightMargin = dp(8);
        ImageView logoImg = new ImageView(this);
        logoImg.setImageResource(R.drawable.ics_logo_transparent);
        logoImg.setScaleType(ImageView.ScaleType.FIT_CENTER);
        logoCircle.addView(logoImg, new LinearLayout.LayoutParams(dp(18), dp(18)));
        badgeRow.addView(logoCircle, logoCircleLp);

        TextView badge = new TextView(this);
        badge.setText("video".equals(callType) ? "ICS ACADEMY  •  INCOMING VIDEO CALL" : "ICS ACADEMY  •  INCOMING VOICE CALL");
        badge.setTextColor(Color.parseColor("#6EE7B7"));
        badge.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11.5f);
        badge.setTypeface(fontSoraBold);
        badge.setLetterSpacing(0.10f);
        badgeRow.addView(badge);
        root.addView(badgeRow);

        // Spacer
        View topSpacer = new View(this);
        root.addView(topSpacer, new LinearLayout.LayoutParams(1, dp(52)));

        // Pulsing Avatar Ring + Circle
        FrameLayout avatarFrame = new FrameLayout(this);
        LinearLayout.LayoutParams avatarFrameLp = new LinearLayout.LayoutParams(dp(146), dp(146));
        avatarFrameLp.gravity = Gravity.CENTER_HORIZONTAL;

        View pulseRing = new View(this);
        GradientDrawable ringBg = new GradientDrawable();
        ringBg.setShape(GradientDrawable.OVAL);
        ringBg.setColor(Color.parseColor("#2210B981"));
        ringBg.setStroke(dp(2), Color.parseColor("#6634D399"));
        pulseRing.setBackground(ringBg);
        FrameLayout.LayoutParams ringLp = new FrameLayout.LayoutParams(dp(146), dp(146));
        ringLp.gravity = Gravity.CENTER;
        avatarFrame.addView(pulseRing, ringLp);

        AlphaAnimation pulseAnim = new AlphaAnimation(0.35f, 1.0f);
        pulseAnim.setDuration(900);
        pulseAnim.setRepeatMode(Animation.REVERSE);
        pulseAnim.setRepeatCount(Animation.INFINITE);
        pulseRing.startAnimation(pulseAnim);

        final TextView avatarText = new TextView(this);
        avatarText.setText(buildInitials(callerName));
        avatarText.setTextColor(Color.WHITE);
        avatarText.setTextSize(TypedValue.COMPLEX_UNIT_SP, 40);
        avatarText.setTypeface(Typeface.DEFAULT_BOLD);
        avatarText.setGravity(Gravity.CENTER);
        GradientDrawable avatarCircle = new GradientDrawable(
            GradientDrawable.Orientation.TL_BR,
            new int[]{Color.parseColor("#10B981"), Color.parseColor("#047857")}
        );
        avatarCircle.setShape(GradientDrawable.OVAL);
        avatarCircle.setStroke(dp(3), Color.parseColor("#A7F3D0"));
        avatarText.setBackground(avatarCircle);
        FrameLayout.LayoutParams circleLp = new FrameLayout.LayoutParams(dp(116), dp(116));
        circleLp.gravity = Gravity.CENTER;
        avatarFrame.addView(avatarText, circleLp);

        final ImageView avatarImage = new ImageView(this);
        avatarImage.setScaleType(ImageView.ScaleType.FIT_CENTER);
        avatarImage.setVisibility(View.GONE);
        avatarFrame.addView(avatarImage, circleLp);

        final String lookupCallerId = callerId;
        final String lookupCallerAvatar = callerAvatarUrl;
        if (!lookupCallerId.isEmpty() || !lookupCallerAvatar.isEmpty()) {
            new Thread(() -> {
                try {
                    android.graphics.Bitmap bmp = CampusFirebaseMessagingService.resolvePersonCircularAvatarBitmap(
                        IncomingCallActivity.this.getApplicationContext(),
                        lookupCallerId,
                        lookupCallerAvatar
                    );
                    if (bmp != null) {
                        runOnUiThread(() -> {
                            try {
                                avatarImage.setImageBitmap(bmp);
                                avatarImage.setVisibility(View.VISIBLE);
                                avatarText.setVisibility(View.GONE);
                            } catch (Exception ignored) {
                            }
                        });
                    }
                } catch (Exception ignored) {
                }
            }).start();
        }

        root.addView(avatarFrame, avatarFrameLp);

        // Caller Name (uses KFGQPC Uthman Taha Naskh automatically for Arabic names)
        TextView nameView = new TextView(this);
        nameView.setText(callerName);
        nameView.setTextColor(Color.WHITE);
        if (containsArabic(callerName)) {
            nameView.setTypeface(fontArabicBold);
            nameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 32);
            nameView.setIncludeFontPadding(true);
            nameView.setTextDirection(View.TEXT_DIRECTION_RTL);
        } else {
            nameView.setTypeface(fontSoraBold);
            nameView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 28);
        }
        nameView.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams nameLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        nameLp.topMargin = dp(26);
        root.addView(nameView, nameLp);

        // Caller Subtitle
        if (!callerSubtitle.isEmpty()) {
            TextView subView = new TextView(this);
            subView.setText(callerSubtitle);
            subView.setTextColor(Color.parseColor("#A7F3D0"));
            if (containsArabic(callerSubtitle)) {
                subView.setTypeface(fontArabicRegular);
                subView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 17);
                subView.setIncludeFontPadding(true);
                subView.setTextDirection(View.TEXT_DIRECTION_RTL);
            } else {
                subView.setTypeface(fontPoppinsRegular);
                subView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
            }
            subView.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            subLp.topMargin = dp(6);
            root.addView(subView, subLp);
        }

        // Ringing Label
        TextView ringingLabel = new TextView(this);
        ringingLabel.setText("Ringing...");
        ringingLabel.setTextColor(Color.parseColor("#94A3B8"));
        ringingLabel.setTypeface(fontPoppinsSemiBold);
        ringingLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        ringingLabel.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams ringTextLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        ringTextLp.topMargin = dp(12);
        root.addView(ringingLabel, ringTextLp);

        // Flexible middle spacer to push buttons to bottom like native Phone app
        View flexSpacer = new View(this);
        LinearLayout.LayoutParams flexLp = new LinearLayout.LayoutParams(1, 0, 1.0f);
        root.addView(flexSpacer, flexLp);

        // Bottom Action Row: Decline (Left, Red) + Accept (Right, Green)
        LinearLayout actionsRow = new LinearLayout(this);
        actionsRow.setOrientation(LinearLayout.HORIZONTAL);
        actionsRow.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams rowLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        rowLp.bottomMargin = dp(18);

        LinearLayout declineCol = buildCallActionColumn(
            R.drawable.ic_call_decline,
            Color.parseColor("#EF4444"),
            "Decline",
            v -> handleDeclineCall()
        );
        LinearLayout.LayoutParams colLp1 = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.0f);
        actionsRow.addView(declineCol, colLp1);

        LinearLayout acceptCol = buildCallActionColumn(
            R.drawable.ic_call_accept,
            Color.parseColor("#10B981"),
            "Accept",
            v -> handleAcceptCall()
        );
        LinearLayout.LayoutParams colLp2 = new LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1.0f);
        actionsRow.addView(acceptCol, colLp2);

        root.addView(actionsRow, rowLp);
        return root;
    }

    private LinearLayout buildCallActionColumn(int iconResId, int circleColor, String labelText, View.OnClickListener listener) {
        LinearLayout col = new LinearLayout(this);
        col.setOrientation(LinearLayout.VERTICAL);
        col.setGravity(Gravity.CENTER_HORIZONTAL);

        FrameLayout btn = new FrameLayout(this);
        GradientDrawable circle = new GradientDrawable();
        circle.setShape(GradientDrawable.OVAL);
        circle.setColor(circleColor);
        btn.setBackground(circle);
        btn.setClickable(true);
        btn.setFocusable(true);
        btn.setOnClickListener(listener);
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
            btn.setElevation(dp(8));
        }

        ImageView icon = new ImageView(this);
        icon.setImageResource(iconResId);
        icon.setColorFilter(Color.WHITE);
        FrameLayout.LayoutParams iconLp = new FrameLayout.LayoutParams(dp(34), dp(34));
        iconLp.gravity = Gravity.CENTER;
        btn.addView(icon, iconLp);

        col.addView(btn, new LinearLayout.LayoutParams(dp(76), dp(76)));

        TextView label = new TextView(this);
        label.setText(labelText);
        label.setTextColor(Color.WHITE);
        label.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15);
        label.setTypeface(Typeface.DEFAULT_BOLD);
        label.setGravity(Gravity.CENTER);
        LinearLayout.LayoutParams lblLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.WRAP_CONTENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        lblLp.topMargin = dp(12);
        col.addView(label, lblLp);

        return col;
    }

    private void startRingAndVibrate() {
        stopRingAndVibrate();
        try {
            Uri ringtoneUri = RingtoneManager.getActualDefaultRingtoneUri(this, RingtoneManager.TYPE_RINGTONE);
            if (ringtoneUri == null) {
                ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            }
            if (ringtoneUri != null) {
                ringtone = RingtoneManager.getRingtone(getApplicationContext(), ringtoneUri);
                if (ringtone != null) {
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                        ringtone.setAudioAttributes(
                            new AudioAttributes.Builder()
                                .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                                .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                                .build()
                        );
                    }
                    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.P) {
                        ringtone.setLooping(true);
                    }
                    ringtone.play();
                }
            }
        } catch (Exception ignored) {
        }

        try {
            vibrator = (Vibrator) getSystemService(Context.VIBRATOR_SERVICE);
            if (vibrator != null && vibrator.hasVibrator()) {
                long[] pattern = new long[]{0L, 650L, 450L, 650L, 1200L};
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                    vibrator.vibrate(VibrationEffect.createWaveform(pattern, 0));
                } else {
                    vibrator.vibrate(pattern, 0);
                }
            }
        } catch (Exception ignored) {
        }
    }

    private void stopRingAndVibrate() {
        try {
            if (ringtone != null && ringtone.isPlaying()) {
                ringtone.stop();
            }
            ringtone = null;
        } catch (Exception ignored) {
        }
        try {
            if (vibrator != null) {
                vibrator.cancel();
            }
        } catch (Exception ignored) {
        }
    }

    private void cancelCallNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && notifyId != 0) {
                nm.cancel(notifyId);
            }
        } catch (Exception ignored) {
        }
    }

    private void handleAcceptCall() {
        stopRingAndVibrate();
        cancelCallNotification();

        String href = "#campus-chat";
        try {
            StringBuilder sb = new StringBuilder("#campus-chat?");
            boolean hasParam = false;
            if (!roomId.isEmpty()) {
                sb.append("room=").append(URLEncoder.encode(roomId, "UTF-8"));
                hasParam = true;
            }
            if (!callId.isEmpty()) {
                if (hasParam) sb.append("&");
                sb.append("callId=").append(URLEncoder.encode(callId, "UTF-8"));
                hasParam = true;
            }
            if (hasParam) sb.append("&");
            sb.append("callAction=accept");
            href = sb.toString();
        } catch (Exception ignored) {
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                if (km != null && km.isKeyguardLocked()) {
                    km.requestDismissKeyguard(this, null);
                }
            }
        } catch (Exception ignored) {
        }

        Intent mainIntent = new Intent(this, MainActivity.class);
        mainIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        mainIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, href);
        mainIntent.putExtra(EXTRA_CALL_ID, callId);
        mainIntent.putExtra(EXTRA_NOTIFY_ID, notifyId);
        startActivity(mainIntent);
        finish();
    }

    private void handleDeclineCall() {
        stopRingAndVibrate();
        cancelCallNotification();
        final String cid = callId;
        if (cid != null && !cid.isEmpty()) {
            new Thread(() -> CampusFirebaseMessagingService.markCallDeclinedSync(cid)).start();
        }
        finish();
    }

    @Override
    protected void onDestroy() {
        handler.removeCallbacks(autoTimeoutRunnable);
        stopRingAndVibrate();
        if (receiverRegistered) {
            try {
                unregisterReceiver(cancelReceiver);
            } catch (Exception ignored) {
            }
            receiverRegistered = false;
        }
        super.onDestroy();
    }
}
