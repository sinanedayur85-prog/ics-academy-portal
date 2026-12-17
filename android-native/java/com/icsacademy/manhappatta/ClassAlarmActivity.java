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
import android.media.AudioFormat;
import android.media.AudioManager;
import android.media.AudioTrack;
import android.media.MediaPlayer;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.VibrationEffect;
import android.os.Vibrator;
import android.speech.tts.TextToSpeech;
import android.text.TextUtils;
import android.util.TypedValue;
import android.view.Gravity;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import android.widget.ImageView;
import android.widget.LinearLayout;
import android.widget.ScrollView;
import android.widget.TextView;

import androidx.appcompat.app.AppCompatActivity;
import androidx.core.graphics.Insets;
import androidx.core.view.ViewCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsCompat;
import androidx.core.view.WindowInsetsControllerCompat;

import java.io.File;
import java.io.FileInputStream;
import java.util.Locale;

public class ClassAlarmActivity extends AppCompatActivity {
    public static final String EXTRA_ALARM_KIND = "ics_alarm_kind";
    public static final String EXTRA_TITLE = "ics_alarm_title";
    public static final String EXTRA_BODY = "ics_alarm_body";
    public static final String EXTRA_CLASS_LABEL = "ics_alarm_class_label";
    public static final String EXTRA_PERIOD_LABEL = "ics_alarm_period_label";
    public static final String EXTRA_SUBJECT = "ics_alarm_subject";
    public static final String EXTRA_TIME_RANGE = "ics_alarm_time_range";
    public static final String EXTRA_HREF_YES = "ics_alarm_href_yes";
    public static final String EXTRA_HREF_NO = "ics_alarm_href_no";
    public static final String EXTRA_DURATION_SECONDS = "ics_alarm_duration_seconds";
    public static final String EXTRA_NOTIFY_ID = "ics_alarm_notify_id";
    public static final String EXTRA_SOUND_ENABLED = "ics_alarm_sound_enabled";
    public static final String EXTRA_VIBRATION_ENABLED = "ics_alarm_vibration_enabled";
    public static final String EXTRA_RINGTONE = "ics_alarm_ringtone";
    public static final String EXTRA_IS_PREVIEW = "ics_alarm_is_preview";
    public static final String EXTRA_IS_TEST = "ics_alarm_is_test";
    public static final String EXTRA_USTHAD_NAME = "ics_alarm_usthad_name";
    public static final String ACTION_ALARM_DISMISSED = "com.icsacademy.manhappatta.ACTION_ALARM_DISMISSED";

    private static volatile boolean currentlyVisible = false;

    public static boolean isCurrentlyVisible() {
        return currentlyVisible;
    }

    private String alarmKind = "class-start";
    private String alarmTitle = "ICS Academy Class Alarm";
    private String alarmBody = "Time for class attendance";
    private String usthadName = "";
    private String classLabel = "";
    private String periodLabel = "";
    private String subject = "";
    private String timeRange = "";
    private String hrefYes = "#usthad-attendance";
    private String hrefNo = "#usthad-attendance";
    private int durationSeconds = 30;
    private int remainingSeconds = 30;
    private int notifyId = 65001;
    private boolean soundEnabled = true;
    private boolean vibrationEnabled = true;
    private String ringtoneStyle = "chime";
    private boolean isPreviewMode = false;
    private boolean isTestMode = false;

    private Typeface fontSoraBold = Typeface.DEFAULT_BOLD;
    private Typeface fontSoraSemiBold = Typeface.DEFAULT_BOLD;
    private Typeface fontPoppinsBold = Typeface.DEFAULT_BOLD;
    private Typeface fontPoppinsSemiBold = Typeface.DEFAULT_BOLD;
    private Typeface fontPoppinsRegular = Typeface.DEFAULT;
    private Typeface fontArabicBold = Typeface.DEFAULT_BOLD;
    private Typeface fontArabicRegular = Typeface.DEFAULT;

    private static AudioTrack activeChimeTrack = null;
    private MediaPlayer orbitMediaPlayer = null;
    private TextToSpeech fallbackTts = null;
    private int orbitSessionToken = 0;
    private Vibrator vibrator = null;
    private TextView countdownView = null;
    private final Handler handler = new Handler(Looper.getMainLooper());
    private boolean receiverRegistered = false;

    private final Runnable countdownTickRunnable = new Runnable() {
        @Override
        public void run() {
            remainingSeconds--;
            if (countdownView != null) {
                countdownView.setText(formatCountdown(Math.max(0, remainingSeconds)));
            }
            if (remainingSeconds <= 0) {
                stopRingAndVibrate();
                cancelAlarmNotification();
                finish();
                return;
            }
            handler.postDelayed(this, 1000L);
        }
    };

    private final BroadcastReceiver dismissReceiver = new BroadcastReceiver() {
        @Override
        public void onReceive(Context context, Intent intent) {
            if (intent == null) return;
            if (ACTION_ALARM_DISMISSED.equals(intent.getAction())) {
                stopRingAndVibrate();
                cancelAlarmNotification();
                finish();
            }
        }
    };

    public static int dp(Context ctx, int value) {
        return Math.round(value * ctx.getResources().getDisplayMetrics().density);
    }

    public static String formatCountdown(int seconds) {
        return String.format(Locale.US, "00:%02d", Math.max(0, seconds));
    }

    public static boolean containsArabic(String value) {
        if (value == null || value.isEmpty()) return false;
        for (int i = 0; i < value.length(); i++) {
            char ch = value.charAt(i);
            if (ch >= 0x0600 && ch <= 0x06FF) {
                return true;
            }
        }
        return false;
    }

    public static Typeface loadAppFont(Context ctx, String assetFileName, Typeface fallback) {
        try {
            String assetPath = assetFileName.startsWith("fonts/") ? assetFileName : ("fonts/" + assetFileName);
            Typeface loaded = Typeface.createFromAsset(ctx.getAssets(), assetPath);
            if (loaded != null) return loaded;
        } catch (Exception ignored) {
        }
        return fallback;
    }

    public static void applyArabicTypography(TextView tv, Typeface tf, boolean forceLeftAlign) {
        tv.setTypeface(tf);
        tv.setIncludeFontPadding(true);
        tv.setTextDirection(View.TEXT_DIRECTION_RTL);
        if (forceLeftAlign) {
            tv.setTextAlignment(View.TEXT_ALIGNMENT_GRAVITY);
            tv.setGravity(Gravity.LEFT | Gravity.CENTER_VERTICAL);
        }
    }

    public static String stripAlarmPopupParams(String href) {
        if (href == null || href.trim().isEmpty()) return "#usthad-attendance";
        String trimmed = href.trim();
        int qIdx = trimmed.indexOf('?');
        if (qIdx < 0) return trimmed;
        String base = trimmed.substring(0, qIdx);
        String query = trimmed.substring(qIdx + 1);
        String[] parts = query.split("&");
        StringBuilder clean = new StringBuilder();
        for (String part : parts) {
            if (part == null || part.isEmpty()) continue;
            if (part.startsWith("alarmPopup=") || part.startsWith("alarmKind=")) continue;
            if (clean.length() > 0) clean.append('&');
            clean.append(part);
        }
        return clean.length() > 0 ? (base + "?" + clean) : base;
    }

    private void initAppFonts() {
        fontSoraBold = loadAppFont(this, "fonts/Sora-Bold.ttf", Typeface.DEFAULT_BOLD);
        fontSoraSemiBold = loadAppFont(this, "fonts/Sora-SemiBold.ttf", fontSoraBold);
        fontPoppinsBold = loadAppFont(this, "fonts/Poppins-Bold.ttf", Typeface.DEFAULT_BOLD);
        fontPoppinsSemiBold = loadAppFont(this, "fonts/Poppins-SemiBold.ttf", fontPoppinsBold);
        fontPoppinsRegular = loadAppFont(this, "fonts/Poppins-Regular.ttf", Typeface.DEFAULT);
        fontArabicBold = loadAppFont(this, "fonts/UthmanTN1-Bold.ttf", Typeface.DEFAULT_BOLD);
        fontArabicRegular = loadAppFont(this, "fonts/UthmanTN1-Regular.ttf", fontArabicBold);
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
        window.setNavigationBarColor(Color.TRANSPARENT);
        WindowInsetsControllerCompat controller = WindowCompat.getInsetsController(window, window.getDecorView());
        if (controller != null) {
            controller.setAppearanceLightStatusBars(false);
            controller.setAppearanceLightNavigationBars(false);
        }

        initAppFonts();
        readAlarmExtras(getIntent());

        // Final safety guard: never display or ring if user disabled this alarm type in settings (except manual preview or test)
        if (!isPreviewMode && !isTestMode && !ClassAlarmScheduler.isAlarmKindEnabledInPrefs(this, alarmKind)) {
            cancelAlarmNotification();
            finish();
            return;
        }

        setContentView(buildAlarmPopupLayout());

        try {
            IntentFilter filter = new IntentFilter(ACTION_ALARM_DISMISSED);
            if (Build.VERSION.SDK_INT >= 33) {
                registerReceiver(dismissReceiver, filter, Context.RECEIVER_NOT_EXPORTED);
            } else {
                registerReceiver(dismissReceiver, filter);
            }
            receiverRegistered = true;
        } catch (Exception ignored) {
        }

        startAlarmSoundAndVibrate();
        handler.removeCallbacks(countdownTickRunnable);
        handler.postDelayed(countdownTickRunnable, 1000L);
    }

    @Override
    protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        readAlarmExtras(intent);
        if (!isPreviewMode && !isTestMode && !ClassAlarmScheduler.isAlarmKindEnabledInPrefs(this, alarmKind)) {
            stopRingAndVibrate();
            cancelAlarmNotification();
            finish();
            return;
        }
        setContentView(buildAlarmPopupLayout());
        startAlarmSoundAndVibrate();
        handler.removeCallbacks(countdownTickRunnable);
        handler.postDelayed(countdownTickRunnable, 1000L);
    }

    private void readAlarmExtras(Intent intent) {
        if (intent == null) return;
        String kind = intent.getStringExtra(EXTRA_ALARM_KIND);
        String title = intent.getStringExtra(EXTRA_TITLE);
        String body = intent.getStringExtra(EXTRA_BODY);
        String cls = intent.getStringExtra(EXTRA_CLASS_LABEL);
        String per = intent.getStringExtra(EXTRA_PERIOD_LABEL);
        String sub = intent.getStringExtra(EXTRA_SUBJECT);
        String tr = intent.getStringExtra(EXTRA_TIME_RANGE);
        String hy = intent.getStringExtra(EXTRA_HREF_YES);
        String hn = intent.getStringExtra(EXTRA_HREF_NO);
        String tone = intent.getStringExtra(EXTRA_RINGTONE);
        String uName = intent.getStringExtra(EXTRA_USTHAD_NAME);
        int dur = intent.getIntExtra(EXTRA_DURATION_SECONDS, 30);
        int nid = intent.getIntExtra(EXTRA_NOTIFY_ID, 65001);

        isPreviewMode = intent.getBooleanExtra(EXTRA_IS_PREVIEW, false);
        isTestMode = intent.getBooleanExtra(EXTRA_IS_TEST, false);
        alarmKind = (kind != null && !kind.trim().isEmpty()) ? kind.trim() : "class-start";
        alarmTitle = (title != null && !title.trim().isEmpty()) ? title.trim() : "ICS Academy Class Alarm";
        alarmBody = (body != null && !body.trim().isEmpty()) ? body.trim() : "Time for class attendance";
        String resolvedUsthad = (uName != null && !uName.trim().isEmpty())
            ? uName.trim()
            : ClassAlarmScheduler.getActorNameInPrefs(this);
        usthadName = !resolvedUsthad.isEmpty() ? resolvedUsthad : "ICS Academy Manhappatta";
        classLabel = cls != null ? cls.trim() : "";
        periodLabel = per != null ? per.trim() : "";
        subject = sub != null ? sub.trim() : "";
        timeRange = tr != null ? tr.trim() : "";
        hrefYes = (hy != null && !hy.trim().isEmpty()) ? hy.trim() : "#usthad-attendance";
        hrefNo = (hn != null && !hn.trim().isEmpty()) ? hn.trim() : hrefYes;
        durationSeconds = Math.max(15, Math.min(60, dur));
        remainingSeconds = durationSeconds;
        notifyId = nid;

        String prefTone = ClassAlarmScheduler.getRingtoneInPrefs(this);
        String resolvedTone = (tone != null && !tone.trim().isEmpty()) ? tone.trim() : prefTone;
        ringtoneStyle = ("classic".equals(resolvedTone) || "gentle".equals(resolvedTone)) ? resolvedTone : "chime";

        boolean prefSound = ClassAlarmScheduler.isSoundEnabledInPrefs(this);
        boolean prefVibrate = ClassAlarmScheduler.isVibrationEnabledInPrefs(this);
        if (isPreviewMode || isTestMode) {
            soundEnabled = intent.getBooleanExtra(EXTRA_SOUND_ENABLED, prefSound);
            vibrationEnabled = intent.getBooleanExtra(EXTRA_VIBRATION_ENABLED, prefVibrate);
        } else {
            soundEnabled = intent.hasExtra(EXTRA_SOUND_ENABLED)
                ? (intent.getBooleanExtra(EXTRA_SOUND_ENABLED, prefSound) && prefSound)
                : prefSound;
            vibrationEnabled = intent.hasExtra(EXTRA_VIBRATION_ENABLED)
                ? (intent.getBooleanExtra(EXTRA_VIBRATION_ENABLED, prefVibrate) && prefVibrate)
                : prefVibrate;
        }
    }

    public static GradientDrawable makeRoundedRect(Context ctx, int fillColor, int radiusDp, int strokeWidthDp, int strokeColor) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(fillColor);
        gd.setCornerRadius(dp(ctx, radiusDp));
        if (strokeWidthDp > 0) {
            gd.setStroke(dp(ctx, strokeWidthDp), strokeColor);
        }
        return gd;
    }

    public static GradientDrawable makeTopRoundedRect(Context ctx, int fillColor, int radiusDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(fillColor);
        float r = dp(ctx, radiusDp);
        gd.setCornerRadii(new float[]{r, r, r, r, 0f, 0f, 0f, 0f});
        return gd;
    }

    public static GradientDrawable makeBottomRoundedRect(Context ctx, int fillColor, int radiusDp) {
        GradientDrawable gd = new GradientDrawable();
        gd.setColor(fillColor);
        float r = dp(ctx, radiusDp);
        gd.setCornerRadii(new float[]{0f, 0f, 0f, 0f, r, r, r, r});
        return gd;
    }

    private View buildAlarmPopupLayout() {
        TextView[] countdownHolder = new TextView[1];
        View view = buildAlarmCardView(
            this,
            alarmKind,
            alarmTitle,
            alarmBody,
            usthadName,
            classLabel,
            periodLabel,
            subject,
            timeRange,
            durationSeconds,
            remainingSeconds,
            true,
            countdownHolder,
            () -> openTargetAndClose(hrefYes),
            () -> openTargetAndClose(hrefNo),
            () -> {
                stopRingAndVibrate();
                cancelAlarmNotification();
                finish();
            }
        );
        countdownView = countdownHolder[0];
        return view;
    }

    public static View buildAlarmCardView(
        Context ctx,
        String alarmKind,
        String alarmTitle,
        String alarmBody,
        String usthadName,
        String classLabel,
        String periodLabel,
        String subject,
        String timeRange,
        int durationSeconds,
        int remainingSeconds,
        boolean isOverlayBackdrop,
        TextView[] outCountdownView,
        Runnable onOpenYes,
        Runnable onOpenNo,
        Runnable onStop
    ) {
        String safeKind = (alarmKind != null && !alarmKind.trim().isEmpty()) ? alarmKind.trim() : "class-start";
        String safeTitle = (alarmTitle != null && !alarmTitle.trim().isEmpty()) ? alarmTitle.trim() : "ICS Academy Class Alarm";
        String safeBody = (alarmBody != null && !alarmBody.trim().isEmpty()) ? alarmBody.trim() : "Time for class attendance";
        String safeUsthad = (usthadName != null && !usthadName.trim().isEmpty()) ? usthadName.trim() : "ICS Academy Manhappatta";
        String safeClass = classLabel != null ? classLabel.trim() : "";
        String safePeriod = periodLabel != null ? periodLabel.trim() : "";
        String safeSubject = subject != null ? subject.trim() : "";
        String safeTimeRange = timeRange != null ? timeRange.trim() : "";

        Typeface fSoraBold = loadAppFont(ctx, "fonts/Sora-Bold.ttf", Typeface.DEFAULT_BOLD);
        Typeface fSoraSemiBold = loadAppFont(ctx, "fonts/Sora-SemiBold.ttf", fSoraBold);
        Typeface fPoppinsBold = loadAppFont(ctx, "fonts/Poppins-Bold.ttf", Typeface.DEFAULT_BOLD);
        Typeface fPoppinsSemiBold = loadAppFont(ctx, "fonts/Poppins-SemiBold.ttf", fPoppinsBold);
        Typeface fPoppinsRegular = loadAppFont(ctx, "fonts/Poppins-Regular.ttf", Typeface.DEFAULT);
        Typeface fArabicBold = loadAppFont(ctx, "fonts/UthmanTN1-Bold.ttf", Typeface.DEFAULT_BOLD);
        Typeface fArabicRegular = loadAppFont(ctx, "fonts/UthmanTN1-Regular.ttf", fArabicBold);

        boolean isFivePm = "five-pm-arabic".equals(safeKind);
        boolean isTenMin = "ten-min-reminder".equals(safeKind);

        int accentColor = isFivePm
            ? Color.parseColor("#34D399")
            : (isTenMin ? Color.parseColor("#FBBF24") : Color.parseColor("#38B6FF"));

        ScrollView scroll = new ScrollView(ctx);
        scroll.setFillViewport(true);
        if (isOverlayBackdrop) {
            // Semi-transparent dark scrim so our exact dark app card floats cleanly over any open app/home screen
            scroll.setBackgroundColor(Color.parseColor("#CC050A12"));
        } else {
            GradientDrawable backdropBg = new GradientDrawable(
                GradientDrawable.Orientation.TOP_BOTTOM,
                new int[]{
                    isFivePm ? Color.parseColor("#071513") : (isTenMin ? Color.parseColor("#141008") : Color.parseColor("#07111D")),
                    Color.parseColor("#0A0B0E"),
                    Color.parseColor("#0A0B0E")
                }
            );
            scroll.setBackground(backdropBg);
        }

        LinearLayout outer = new LinearLayout(ctx);
        outer.setOrientation(LinearLayout.VERTICAL);
        outer.setGravity(Gravity.CENTER);
        outer.setPadding(dp(ctx, 18), dp(ctx, 42), dp(ctx, 18), dp(ctx, 28));

        if (!isOverlayBackdrop) {
            ViewCompat.setOnApplyWindowInsetsListener(outer, (v, insets) -> {
                Insets bars = insets.getInsets(WindowInsetsCompat.Type.systemBars());
                v.setPadding(
                    dp(ctx, 18),
                    Math.max(dp(ctx, 36), bars.top + dp(ctx, 18)),
                    dp(ctx, 18),
                    Math.max(dp(ctx, 24), bars.bottom + dp(ctx, 18))
                );
                return insets;
            });
        }

        // Main ICS Academy Modal Card (#0B131B, 28dp corners, crisp 1dp border)
        LinearLayout card = new LinearLayout(ctx);
        card.setOrientation(LinearLayout.VERTICAL);
        card.setBackground(makeRoundedRect(ctx, Color.parseColor("#0B131B"), 28, 1, Color.parseColor("#1F2D3C")));
        card.setClipToOutline(true);
        card.setElevation(dp(ctx, 18));
        LinearLayout.LayoutParams cardLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );

        // 1. Top Header Band (#0E1B26)
        LinearLayout header = new LinearLayout(ctx);
        header.setOrientation(LinearLayout.HORIZONTAL);
        header.setGravity(Gravity.CENTER_VERTICAL);
        header.setBackground(makeTopRoundedRect(ctx, Color.parseColor("#0E1B26"), 28));
        header.setPadding(dp(ctx, 16), dp(ctx, 15), dp(ctx, 16), dp(ctx, 15));

        // Pure black circular ICS logo badge (transparent logo mark ONLY, zero white box behind logo)
        LinearLayout logoBox = new LinearLayout(ctx);
        logoBox.setGravity(Gravity.CENTER);
        GradientDrawable logoCircleBg = new GradientDrawable();
        logoCircleBg.setShape(GradientDrawable.OVAL);
        logoCircleBg.setColor(Color.BLACK);
        logoCircleBg.setStroke(dp(ctx, 1), Color.parseColor("#263445"));
        logoBox.setBackground(logoCircleBg);
        LinearLayout.LayoutParams logoBoxLp = new LinearLayout.LayoutParams(dp(ctx, 44), dp(ctx, 44));
        logoBoxLp.rightMargin = dp(ctx, 12);
        ImageView logoImg = new ImageView(ctx);
        logoImg.setImageResource(R.drawable.ics_logo_transparent);
        logoImg.setScaleType(ImageView.ScaleType.FIT_CENTER);
        logoBox.addView(logoImg, new LinearLayout.LayoutParams(dp(ctx, 28), dp(ctx, 28)));
        header.addView(logoBox, logoBoxLp);

        // Title & Usthad Name Column (strictly left-aligned directly beside the black ICS logo)
        LinearLayout headerTextCol = new LinearLayout(ctx);
        headerTextCol.setOrientation(LinearLayout.VERTICAL);
        headerTextCol.setGravity(Gravity.LEFT | Gravity.CENTER_VERTICAL);
        LinearLayout.LayoutParams headerTextLp = new LinearLayout.LayoutParams(
            0,
            LinearLayout.LayoutParams.WRAP_CONTENT,
            1.0f
        );
        headerTextLp.rightMargin = dp(ctx, 10);

        TextView alarmTypeLabel = new TextView(ctx);
        if (isFivePm) {
            alarmTypeLabel.setText("\u062a\u0630\u0643\u064a\u0631 \u0627\u0644\u062d\u0636\u0648\u0631 \u0627\u0644\u064a\u0648\u0645\u064a \u00b7 \u0665:\u0660\u0660 \u0645\u0633\u0627\u0621\u064b");
            applyArabicTypography(alarmTypeLabel, fArabicBold, true);
            alarmTypeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        } else if (isTenMin) {
            alarmTypeLabel.setText("\u062a\u0630\u0643\u064a\u0631 \u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u062d\u0636\u0648\u0631 \u00b7 +10m");
            applyArabicTypography(alarmTypeLabel, fArabicBold, true);
            alarmTypeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
        } else {
            alarmTypeLabel.setText("CLASS TIME ALARM");
            alarmTypeLabel.setTypeface(fSoraBold);
            alarmTypeLabel.setLetterSpacing(0.11f);
            alarmTypeLabel.setTextSize(TypedValue.COMPLEX_UNIT_SP, 11f);
            alarmTypeLabel.setTextAlignment(View.TEXT_ALIGNMENT_GRAVITY);
            alarmTypeLabel.setGravity(Gravity.LEFT | Gravity.CENTER_VERTICAL);
        }
        alarmTypeLabel.setTextColor(accentColor);
        alarmTypeLabel.setMaxLines(1);
        alarmTypeLabel.setEllipsize(TextUtils.TruncateAt.END);
        headerTextCol.addView(alarmTypeLabel, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        TextView academySub = new TextView(ctx);
        academySub.setText(safeUsthad);
        academySub.setTextColor(Color.parseColor("#CBD5E1"));
        if (containsArabic(safeUsthad)) {
            applyArabicTypography(academySub, fArabicRegular, true);
            academySub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 14.5f);
        } else {
            academySub.setTypeface(fPoppinsRegular);
            academySub.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
            academySub.setTextAlignment(View.TEXT_ALIGNMENT_GRAVITY);
            academySub.setGravity(Gravity.LEFT | Gravity.CENTER_VERTICAL);
        }
        academySub.setMaxLines(1);
        academySub.setEllipsize(TextUtils.TruncateAt.END);
        LinearLayout.LayoutParams academySubLp = new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        );
        academySubLp.topMargin = dp(ctx, 2);
        headerTextCol.addView(academySub, academySubLp);
        header.addView(headerTextCol, headerTextLp);

        // Right Countdown Block (Sora-Bold tabular 00:30)
        LinearLayout countdownCol = new LinearLayout(ctx);
        countdownCol.setOrientation(LinearLayout.VERTICAL);
        countdownCol.setGravity(Gravity.RIGHT | Gravity.CENTER_VERTICAL);

        TextView cdView = new TextView(ctx);
        cdView.setText(formatCountdown(remainingSeconds));
        cdView.setTextColor(Color.WHITE);
        cdView.setTypeface(fSoraBold);
        cdView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 21.5f);
        cdView.setFontFeatureSettings("tnum");
        cdView.setGravity(Gravity.RIGHT);
        countdownCol.addView(cdView);
        if (outCountdownView != null && outCountdownView.length > 0) {
            outCountdownView[0] = cdView;
        }

        TextView autoStopLbl = new TextView(ctx);
        boolean arabicAutoStop = isFivePm || isTenMin;
        autoStopLbl.setText(arabicAutoStop
            ? ("\u064a\u0646\u062a\u0647\u064a \u062e\u0644\u0627\u0644 " + durationSeconds + " \u062b")
            : ("Auto-stops in " + durationSeconds + "s"));
        autoStopLbl.setTextColor(Color.parseColor("#64748B"));
        if (arabicAutoStop) {
            autoStopLbl.setTypeface(fArabicRegular);
            autoStopLbl.setIncludeFontPadding(true);
            autoStopLbl.setTextDirection(View.TEXT_DIRECTION_RTL);
            autoStopLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
        } else {
            autoStopLbl.setTypeface(fPoppinsRegular);
            autoStopLbl.setTextSize(TypedValue.COMPLEX_UNIT_SP, 10f);
        }
        autoStopLbl.setTextAlignment(View.TEXT_ALIGNMENT_GRAVITY);
        autoStopLbl.setGravity(Gravity.RIGHT);
        countdownCol.addView(autoStopLbl);
        header.addView(countdownCol);

        card.addView(header, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        // Subtle Divider
        View topDiv = new View(ctx);
        topDiv.setBackgroundColor(Color.parseColor("#182534"));
        card.addView(topDiv, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(ctx, 1)));

        // 2. Center Body
        LinearLayout bodyWrap = new LinearLayout(ctx);
        bodyWrap.setOrientation(LinearLayout.VERTICAL);
        bodyWrap.setGravity(Gravity.CENTER_HORIZONTAL);
        bodyWrap.setPadding(dp(ctx, 22), dp(ctx, 24), dp(ctx, 22), dp(ctx, 24));

        if (isFivePm) {
            TextView questionView = new TextView(ctx);
            questionView.setText("\u0647\u0644 \u0642\u0645\u062a \u0628\u062a\u062f\u0631\u064a\u0633 \u0627\u0644\u062d\u0635\u0629 \u0627\u0644\u064a\u0648\u0645\u061f");
            questionView.setTextColor(Color.WHITE);
            applyArabicTypography(questionView, fArabicBold, false);
            questionView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 30f);
            questionView.setLineSpacing(dp(ctx, 4), 1.15f);
            questionView.setGravity(Gravity.CENTER);
            bodyWrap.addView(questionView, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ));

            TextView hintView = new TextView(ctx);
            hintView.setText("\u064a\u0648\u062c\u062f \u062a\u0633\u062c\u064a\u0644 \u062d\u0636\u0648\u0631 \u0645\u0639\u0644\u0642 \u0644\u0647\u0630\u0627 \u0627\u0644\u064a\u0648\u0645. \u0627\u062e\u062a\u0631 (\u0646\u0639\u0645) \u0623\u0648 (\u0644\u0627).");
            hintView.setTextColor(Color.parseColor("#CBD5E1"));
            applyArabicTypography(hintView, fArabicRegular, false);
            hintView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 15.5f);
            hintView.setLineSpacing(dp(ctx, 2), 1.2f);
            hintView.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams hintLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            hintLp.topMargin = dp(ctx, 8);
            bodyWrap.addView(hintView, hintLp);

            // Inner Class/Subject Info Box
            String metaInfo = buildMetaLineStatic(safeClass, safePeriod);
            if (!metaInfo.isEmpty() || !safeSubject.isEmpty()) {
                LinearLayout infoBox = new LinearLayout(ctx);
                infoBox.setOrientation(LinearLayout.VERTICAL);
                infoBox.setGravity(Gravity.CENTER_HORIZONTAL);
                infoBox.setBackground(makeRoundedRect(ctx, Color.parseColor("#111C28"), 16, 1, Color.parseColor("#1F2F42")));
                infoBox.setPadding(dp(ctx, 16), dp(ctx, 13), dp(ctx, 16), dp(ctx, 13));
                LinearLayout.LayoutParams infoBoxLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                );
                infoBoxLp.topMargin = dp(ctx, 18);

                if (!metaInfo.isEmpty()) {
                    TextView metaView = new TextView(ctx);
                    metaView.setText(metaInfo);
                    metaView.setTextColor(Color.parseColor("#38B6FF"));
                    metaView.setTypeface(fSoraSemiBold);
                    metaView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f);
                    metaView.setGravity(Gravity.CENTER);
                    infoBox.addView(metaView);
                }
                if (!safeSubject.isEmpty()) {
                    TextView subView = new TextView(ctx);
                    subView.setText(safeSubject);
                    subView.setTextColor(Color.WHITE);
                    boolean subArabic = containsArabic(safeSubject);
                    if (subArabic) {
                        applyArabicTypography(subView, fArabicBold, false);
                        subView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 22f);
                    } else {
                        subView.setTypeface(fSoraBold);
                        subView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16f);
                    }
                    subView.setGravity(Gravity.CENTER);
                    LinearLayout.LayoutParams subLp = new LinearLayout.LayoutParams(
                        LinearLayout.LayoutParams.WRAP_CONTENT,
                        LinearLayout.LayoutParams.WRAP_CONTENT
                    );
                    subLp.topMargin = dp(ctx, 5);
                    infoBox.addView(subView, subLp);
                }
                bodyWrap.addView(infoBox, infoBoxLp);
            }
        } else {
            // Class Start OR +10 Min Reminder — unified KFGQPC Uthman Taha Arabic card
            String metaInfo = buildMetaLineWithTimeStatic(safeClass, safePeriod, safeTimeRange);
            if (!metaInfo.isEmpty()) {
                TextView metaLine = new TextView(ctx);
                metaLine.setText("\u23F0  " + metaInfo);
                metaLine.setTextColor(accentColor);
                metaLine.setTypeface(fSoraSemiBold);
                metaLine.setTextSize(TypedValue.COMPLEX_UNIT_SP, 12.5f);
                metaLine.setGravity(Gravity.CENTER);
                bodyWrap.addView(metaLine, new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                ));
            }

            String primaryHeading = !safeSubject.isEmpty() ? safeSubject : safeTitle;
            boolean headingArabic = containsArabic(primaryHeading);
            TextView headingView = new TextView(ctx);
            headingView.setText(primaryHeading);
            headingView.setTextColor(Color.WHITE);
            if (headingArabic) {
                applyArabicTypography(headingView, fArabicBold, false);
                headingView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 33f);
            } else {
                headingView.setTypeface(fSoraBold);
                headingView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 24f);
            }
            headingView.setLineSpacing(dp(ctx, 4), 1.18f);
            headingView.setGravity(Gravity.CENTER);
            LinearLayout.LayoutParams headingLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            headingLp.topMargin = dp(ctx, 16);
            headingLp.bottomMargin = dp(ctx, 4);
            bodyWrap.addView(headingView, headingLp);

            if (isTenMin && !safeBody.isEmpty()) {
                boolean bodyArabic = containsArabic(safeBody);
                TextView bodyView = new TextView(ctx);
                bodyView.setText(safeBody);
                bodyView.setTextColor(Color.parseColor("#CBD5E1"));
                if (bodyArabic) {
                    applyArabicTypography(bodyView, fArabicRegular, false);
                    bodyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 16.5f);
                } else {
                    bodyView.setTypeface(fPoppinsRegular);
                    bodyView.setTextSize(TypedValue.COMPLEX_UNIT_SP, 13f);
                }
                bodyView.setLineSpacing(dp(ctx, 2), 1.2f);
                bodyView.setGravity(Gravity.CENTER);
                LinearLayout.LayoutParams bodyLp = new LinearLayout.LayoutParams(
                    LinearLayout.LayoutParams.MATCH_PARENT,
                    LinearLayout.LayoutParams.WRAP_CONTENT
                );
                bodyLp.topMargin = dp(ctx, 10);
                bodyWrap.addView(bodyView, bodyLp);
            }
        }

        card.addView(bodyWrap, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        // Subtle Divider before footer
        View botDiv = new View(ctx);
        botDiv.setBackgroundColor(Color.parseColor("#182534"));
        card.addView(botDiv, new LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, dp(ctx, 1)));

        // 3. Bottom Action Section (#091017)
        LinearLayout footer = new LinearLayout(ctx);
        footer.setOrientation(LinearLayout.VERTICAL);
        footer.setBackground(makeBottomRoundedRect(ctx, Color.parseColor("#091017"), 28));
        footer.setPadding(dp(ctx, 18), dp(ctx, 18), dp(ctx, 18), dp(ctx, 20));

        if (isFivePm) {
            // Side-by-side Yes (Emerald) & No (Red) using KFGQPC Uthman Taha Bold
            LinearLayout pairRow = new LinearLayout(ctx);
            pairRow.setOrientation(LinearLayout.HORIZONTAL);
            LinearLayout.LayoutParams pairRowLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            pairRowLp.bottomMargin = dp(ctx, 12);

            LinearLayout yesBtn = buildActionButtonStatic(
                ctx,
                "\u0646\u0639\u0645",
                Color.parseColor("#059669"),
                0,
                Color.WHITE,
                fArabicBold,
                22f,
                54,
                v -> {
                    if (onOpenYes != null) onOpenYes.run();
                }
            );
            LinearLayout.LayoutParams yesLp = new LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1.0f
            );
            yesLp.rightMargin = dp(ctx, 10);
            pairRow.addView(yesBtn, yesLp);

            LinearLayout noBtn = buildActionButtonStatic(
                ctx,
                "\u0644\u0627",
                Color.parseColor("#DC2626"),
                0,
                Color.WHITE,
                fArabicBold,
                22f,
                54,
                v -> {
                    if (onOpenNo != null) onOpenNo.run();
                }
            );
            LinearLayout.LayoutParams noLp = new LinearLayout.LayoutParams(
                0,
                LinearLayout.LayoutParams.WRAP_CONTENT,
                1.0f
            );
            pairRow.addView(noBtn, noLp);
            footer.addView(pairRow, pairRowLp);

            LinearLayout stopArabicBtn = buildActionButtonStatic(
                ctx,
                "\u0625\u064a\u0642\u0627\u0641 \u0627\u0644\u0645\u0646\u0628\u0647 \u0627\u0644\u0622\u0646",
                Color.parseColor("#1D242E"),
                Color.parseColor("#2B3542"),
                Color.parseColor("#E2E8F0"),
                fArabicBold,
                16.5f,
                48,
                v -> {
                    if (onStop != null) onStop.run();
                }
            );
            footer.addView(stopArabicBtn, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ));
        } else if (isTenMin) {
            LinearLayout openArabicBtn = buildActionButtonStatic(
                ctx,
                "\u0627\u0641\u062a\u062d \u0633\u062c\u0644 \u0627\u0644\u062d\u0636\u0648\u0631 \u0627\u0644\u0622\u0646",
                Color.parseColor("#0095F6"),
                0,
                Color.WHITE,
                fArabicBold,
                18f,
                54,
                v -> {
                    if (onOpenYes != null) onOpenYes.run();
                }
            );
            LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            openLp.bottomMargin = dp(ctx, 12);
            footer.addView(openArabicBtn, openLp);

            LinearLayout stopArabicBtn = buildActionButtonStatic(
                ctx,
                "\u0625\u064a\u0642\u0627\u0641 \u0627\u0644\u0645\u0646\u0628\u0647 \u0627\u0644\u0622\u0646",
                Color.parseColor("#1D242E"),
                Color.parseColor("#2B3542"),
                Color.parseColor("#F1F5F9"),
                fArabicBold,
                16.5f,
                50,
                v -> {
                    if (onStop != null) onStop.run();
                }
            );
            footer.addView(stopArabicBtn, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ));
        } else {
            LinearLayout openBtn = buildActionButtonStatic(
                ctx,
                "Open Class Attendance",
                Color.parseColor("#0095F6"),
                0,
                Color.WHITE,
                fPoppinsBold,
                15f,
                54,
                v -> {
                    if (onOpenYes != null) onOpenYes.run();
                }
            );
            LinearLayout.LayoutParams openLp = new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            );
            openLp.bottomMargin = dp(ctx, 12);
            footer.addView(openBtn, openLp);

            LinearLayout stopBtn = buildActionButtonStatic(
                ctx,
                "Stop Alarm",
                Color.parseColor("#1D242E"),
                Color.parseColor("#2B3542"),
                Color.parseColor("#F1F5F9"),
                fPoppinsSemiBold,
                14.5f,
                50,
                v -> {
                    if (onStop != null) onStop.run();
                }
            );
            footer.addView(stopBtn, new LinearLayout.LayoutParams(
                LinearLayout.LayoutParams.MATCH_PARENT,
                LinearLayout.LayoutParams.WRAP_CONTENT
            ));
        }

        card.addView(footer, new LinearLayout.LayoutParams(
            LinearLayout.LayoutParams.MATCH_PARENT,
            LinearLayout.LayoutParams.WRAP_CONTENT
        ));

        outer.addView(card, cardLp);
        scroll.addView(outer);
        return scroll;
    }

    private static String buildMetaLineStatic(String cls, String per) {
        StringBuilder sb = new StringBuilder();
        if (cls != null && !cls.isEmpty()) {
            sb.append("Class ").append(cls);
        }
        if (per != null && !per.isEmpty()) {
            if (sb.length() > 0) sb.append(" \u00b7 ");
            sb.append(per);
        }
        return sb.toString();
    }

    private static String buildMetaLineWithTimeStatic(String cls, String per, String tr) {
        String base = buildMetaLineStatic(cls, per);
        if (tr != null && !tr.isEmpty()) {
            if (!base.isEmpty()) {
                return base + " \u00b7 " + tr;
            }
            return tr;
        }
        return base;
    }

    private static LinearLayout buildActionButtonStatic(
        Context ctx,
        String labelText,
        int bgColor,
        int borderColor,
        int textColor,
        Typeface typeface,
        float textSizeSp,
        int minHeightDp,
        View.OnClickListener listener
    ) {
        LinearLayout btn = new LinearLayout(ctx);
        btn.setOrientation(LinearLayout.HORIZONTAL);
        btn.setGravity(Gravity.CENTER);
        btn.setMinimumHeight(dp(ctx, minHeightDp));
        btn.setPadding(dp(ctx, 20), dp(ctx, 11), dp(ctx, 20), dp(ctx, 11));
        btn.setBackground(makeRoundedRect(ctx, bgColor, 26, borderColor != 0 ? 1 : 0, borderColor));
        btn.setClickable(true);
        btn.setFocusable(true);
        btn.setOnClickListener(listener);

        TextView txt = new TextView(ctx);
        txt.setText(labelText);
        txt.setTextColor(textColor);
        txt.setTextSize(TypedValue.COMPLEX_UNIT_SP, textSizeSp);
        txt.setTypeface(typeface);
        if (containsArabic(labelText)) {
            txt.setIncludeFontPadding(true);
            txt.setTextDirection(View.TEXT_DIRECTION_RTL);
        }
        txt.setGravity(Gravity.CENTER);
        btn.addView(txt);
        return btn;
    }

    private void openTargetAndClose(String targetHref) {
        stopRingAndVibrate();
        cancelAlarmNotification();
        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                KeyguardManager km = (KeyguardManager) getSystemService(Context.KEYGUARD_SERVICE);
                if (km != null && km.isKeyguardLocked()) {
                    km.requestDismissKeyguard(this, null);
                }
            }
        } catch (Exception ignored) {
        }

        String safeHref = stripAlarmPopupParams(MainActivity.sanitizeTargetHref(targetHref));
        if (safeHref.isEmpty()) {
            safeHref = "#usthad-attendance";
        }

        Intent mainIntent = new Intent(this, MainActivity.class);
        mainIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        mainIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, safeHref);
        mainIntent.putExtra(EXTRA_NOTIFY_ID, notifyId);
        startActivity(mainIntent);
        finish();
    }

    public static short[] synthesizeAppChimePcm(String style, int sampleRate) {
        // Matches the exact 1.75s ICS Academy chime cadence & notes from the web app
        // (Academy Chime, Classic Bell, Gentle Pulse) so closed-app & in-app sound identical.
        int totalSamples = (int) Math.round(sampleRate * 1.75);
        double[] mix = new double[totalSamples];

        double[][] notes;
        boolean useTrianglePrimary;
        if ("classic".equals(style)) {
            useTrianglePrimary = true;
            notes = new double[][]{
                {880.00, 0.00, 0.22, 0.42},
                {1174.66, 0.24, 0.22, 0.42},
                {880.00, 0.50, 0.22, 0.42},
                {1174.66, 0.74, 0.34, 0.42}
            };
        } else if ("gentle".equals(style)) {
            useTrianglePrimary = false;
            notes = new double[][]{
                {523.25, 0.00, 0.48, 0.36},
                {659.25, 0.32, 0.55, 0.36}
            };
        } else {
            useTrianglePrimary = false;
            notes = new double[][]{
                {1046.50, 0.00, 0.34, 0.40},
                {1318.51, 0.22, 0.36, 0.40},
                {1567.98, 0.44, 0.52, 0.42}
            };
        }

        double twoPi = 2.0 * Math.PI;
        double invPi = 2.0 / Math.PI;
        for (double[] note : notes) {
            double freq = note[0];
            double startSec = note[1];
            double durSec = note[2];
            double gain = note[3];
            int startIdx = Math.max(0, (int) Math.round(startSec * sampleRate));
            int endIdx = Math.min(totalSamples, (int) Math.round((startSec + durSec + 0.02) * sampleRate));
            double attackSec = 0.022;
            double decayWindow = Math.max(0.05, durSec - attackSec);

            for (int i = startIdx; i < endIdx; i++) {
                double dt = (i - startIdx) / (double) sampleRate;
                if (dt < 0.0 || dt > durSec) continue;

                double env = dt < attackSec
                    ? (dt / attackSec)
                    : Math.exp(-5.2 * (dt - attackSec) / decayWindow);
                double harmEnv = dt < 0.018
                    ? (dt / 0.018)
                    : Math.exp(-7.0 * (dt - 0.018) / Math.max(0.04, durSec * 0.7));

                double phase1 = twoPi * freq * dt;
                double primaryWave = useTrianglePrimary
                    ? (invPi * Math.asin(Math.sin(phase1)))
                    : Math.sin(phase1);
                double harmonicWave = invPi * Math.asin(Math.sin(phase1 * 2.0));

                mix[i] += (primaryWave * gain * env) + (harmonicWave * (gain * 0.24) * harmEnv);
            }
        }

        short[] pcm = new short[totalSamples];
        for (int i = 0; i < totalSamples; i++) {
            double v = mix[i];
            if (v > 0.96) v = 0.96;
            else if (v < -0.96) v = -0.96;
            pcm[i] = (short) Math.round(v * 32767.0);
        }
        return pcm;
    }

    private void startAlarmSoundAndVibrate() {
        stopLocalRingAndVibrateOnly();
        // If ClassAlarmService foreground service is already playing this alarm, do NOT play a second overlapping track!
        if (!isPreviewMode && ClassAlarmService.isPlayingForNotifyId(notifyId)) {
            return;
        }
        boolean isTenMin = "ten-min-reminder".equals(alarmKind);
        if (soundEnabled) {
            if (isTenMin) {
                // +10m Reminder speaks ONLY the real Gemini Orbit Arabic voice (never the looping chime bell)
                String orbitPhrase = ClassAlarmService.buildArabicTenMinOrbitPhrase(subject, classLabel);
                playActivityOrbitVoiceAsync(orbitPhrase);
            } else {
                synchronized (ClassAlarmActivity.class) {
                    try {
                        int sampleRate = 44100;
                        short[] pcm = synthesizeAppChimePcm(ringtoneStyle, sampleRate);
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
                        activeChimeTrack = track;
                        track.play();
                    } catch (Exception ignored) {
                    }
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

    private void playActivityOrbitVoiceAsync(final String phrase) {
        final int token = ++orbitSessionToken;
        final Context appCtx = getApplicationContext() != null ? getApplicationContext() : this;
        new Thread(() -> {
            File audioFile = ClassAlarmService.fetchOrLoadCachedOrbitVoiceFile(appCtx, phrase);
            handler.post(() -> {
                if (isFinishing() || isDestroyed() || token != orbitSessionToken) return;
                if (audioFile != null && audioFile.exists() && audioFile.length() > 1000L) {
                    playActivityOrbitFile(audioFile, token, 0);
                } else {
                    speakActivityFallbackTts(phrase, token);
                }
            });
        }, "ics-activity-orbit").start();
    }

    private void playActivityOrbitFile(final File audioFile, final int token, final int playCount) {
        if (isFinishing() || isDestroyed() || token != orbitSessionToken) return;
        releaseActivityOrbitMediaPlayer();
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
                releaseActivityOrbitMediaPlayer();
                if (!isFinishing() && !isDestroyed() && token == orbitSessionToken && playCount < 1) {
                    handler.postDelayed(
                        () -> playActivityOrbitFile(audioFile, token, playCount + 1),
                        1600L
                    );
                }
            });
            mp.setOnErrorListener((player, what, extra) -> {
                releaseActivityOrbitMediaPlayer();
                return true;
            });
            mp.prepare();
            orbitMediaPlayer = mp;
            mp.start();
        } catch (Exception ignored) {
            releaseActivityOrbitMediaPlayer();
        }
    }

    private void releaseActivityOrbitMediaPlayer() {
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

    private void speakActivityFallbackTts(final String phrase, final int token) {
        // Strictly Orbit male voice only — never fall back to device TextToSpeech (which defaults to female voice on Android).
        // Play a single respectful Academy Chime alert so the +10m alarm is never dead-silent when Orbit TTS is offline/busy.
        if (isFinishing() || isDestroyed() || token != orbitSessionToken || !soundEnabled) return;
        synchronized (ClassAlarmActivity.class) {
            try {
                int sampleRate = 44100;
                short[] pcm = synthesizeAppChimePcm(ringtoneStyle, sampleRate);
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
                    pcm.length * 2,
                    AudioTrack.MODE_STATIC,
                    AudioManager.AUDIO_SESSION_ID_GENERATE
                );
                track.write(pcm, 0, pcm.length);
                activeChimeTrack = track;
                track.play();
            } catch (Exception ignored) {
            }
        }
    }

    private void stopLocalRingAndVibrateOnly() {
        orbitSessionToken++;
        releaseActivityOrbitMediaPlayer();
        try {
            if (fallbackTts != null) {
                fallbackTts.stop();
                fallbackTts.shutdown();
                fallbackTts = null;
            }
        } catch (Exception ignored) {
        }
        synchronized (ClassAlarmActivity.class) {
            try {
                if (activeChimeTrack != null) {
                    try {
                        activeChimeTrack.pause();
                        activeChimeTrack.flush();
                        activeChimeTrack.stop();
                    } catch (Exception ignored) {
                    }
                    try {
                        activeChimeTrack.release();
                    } catch (Exception ignored) {
                    }
                    activeChimeTrack = null;
                }
            } catch (Exception ignored) {
            }
        }
        try {
            if (vibrator != null) {
                vibrator.cancel();
            }
        } catch (Exception ignored) {
        }
    }

    private void stopRingAndVibrate() {
        stopLocalRingAndVibrateOnly();
        if (!isPreviewMode) {
            ClassAlarmService.stopAlarm(this, false);
        }
    }

    private void cancelAlarmNotification() {
        try {
            NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (nm != null && notifyId != 0) {
                nm.cancel(notifyId);
            }
        } catch (Exception ignored) {
        }
    }

    @Override
    protected void onStart() {
        super.onStart();
        currentlyVisible = true;
    }

    @Override
    protected void onResume() {
        super.onResume();
        currentlyVisible = true;
    }

    @Override
    protected void onStop() {
        currentlyVisible = false;
        super.onStop();
    }

    @Override
    protected void onDestroy() {
        currentlyVisible = false;
        handler.removeCallbacks(countdownTickRunnable);
        stopRingAndVibrate();
        if (receiverRegistered) {
            try {
                unregisterReceiver(dismissReceiver);
            } catch (Exception ignored) {
            }
            receiverRegistered = false;
        }
        super.onDestroy();
    }
}
