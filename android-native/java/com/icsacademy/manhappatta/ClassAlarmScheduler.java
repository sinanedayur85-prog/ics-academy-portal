package com.icsacademy.manhappatta;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.Calendar;
import java.util.HashSet;
import java.util.Iterator;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Set;
import java.util.TimeZone;

public class ClassAlarmScheduler {
    private static final String PREFS_NAME = "ics_notif_prefs";
    private static final String KEY_SCHEDULE_JSON = "usthadAlarmScheduleJson";
    private static final String KEY_REQUEST_CODES = "usthadAlarmReqCodes";
    private static final String KEY_FIRED_TAGS = "usthadFiredAlarmTags";

    public static synchronized boolean markAndCheckAlreadyFired(Context context, String notifId) {
        if (context == null || notifId == null || notifId.trim().isEmpty()) return false;
        String cleanTag = notifId.trim();
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_FIRED_TAGS, "");
            List<String> tags = new ArrayList<>();
            if (raw != null && !raw.isEmpty()) {
                String[] parts = raw.split("\n");
                for (String p : parts) {
                    if (!p.isEmpty()) {
                        if (p.equals(cleanTag)) {
                            return true;
                        }
                        tags.add(p);
                    }
                }
            }
            tags.add(cleanTag);
            int start = Math.max(0, tags.size() - 80);
            StringBuilder sb = new StringBuilder();
            for (int i = start; i < tags.size(); i++) {
                if (sb.length() > 0) sb.append("\n");
                sb.append(tags.get(i));
            }
            prefs.edit().putString(KEY_FIRED_TAGS, sb.toString()).apply();
        } catch (Exception ignored) {
        }
        return false;
    }

    public static synchronized String getFiredAlarmTagsJson(Context context) {
        JSONArray arr = new JSONArray();
        if (context == null) return arr.toString();
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_FIRED_TAGS, "");
            if (raw != null && !raw.isEmpty()) {
                String[] parts = raw.split("\n");
                for (String p : parts) {
                    if (p != null && !p.trim().isEmpty()) {
                        arr.put(p.trim());
                    }
                }
            }
        } catch (Exception ignored) {
        }
        return arr.toString();
    }

    public static boolean isAlarmKindEnabledInPrefs(Context context, String alarmKind) {
        if (context == null) return false;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_SCHEDULE_JSON, "");
            if (saved == null || saved.trim().isEmpty()) {
                return false;
            }
            JSONObject root = new JSONObject(saved.trim());
            String actorId = root.optString("actorId", "").trim();
            if (actorId.isEmpty()) {
                return false;
            }
            JSONObject settings = root.optJSONObject("settings");
            if (settings == null) {
                return true;
            }
            String onLeaveDateKey = settings.optString("onLeaveDateKey", "").trim();
            if (!onLeaveDateKey.isEmpty()) {
                Calendar todayCal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
                if (onLeaveDateKey.equals(formatDateKey(todayCal))) {
                    return false;
                }
            }
            String kind = alarmKind != null ? alarmKind.trim() : "class-start";
            if ("five-pm-arabic".equals(kind)) {
                return settings.optBoolean("fivePmArabicCheckEnabled", true);
            }
            if ("ten-min-reminder".equals(kind)) {
                return settings.optBoolean("tenMinOrbitVoiceEnabled", true);
            }
            return settings.optBoolean("classAlarmEnabled", true);
        } catch (Exception ignored) {
            return true;
        }
    }

    public static boolean isSoundEnabledInPrefs(Context context) {
        if (context == null) return true;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_SCHEDULE_JSON, "");
            if (saved == null || saved.trim().isEmpty()) return true;
            JSONObject root = new JSONObject(saved.trim());
            JSONObject settings = root.optJSONObject("settings");
            return settings == null || settings.optBoolean("soundEnabled", true);
        } catch (Exception ignored) {
            return true;
        }
    }

    public static boolean isVibrationEnabledInPrefs(Context context) {
        if (context == null) return true;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_SCHEDULE_JSON, "");
            if (saved == null || saved.trim().isEmpty()) return true;
            JSONObject root = new JSONObject(saved.trim());
            JSONObject settings = root.optJSONObject("settings");
            return settings == null || settings.optBoolean("vibrationEnabled", true);
        } catch (Exception ignored) {
            return true;
        }
    }

    public static String getRingtoneInPrefs(Context context) {
        if (context == null) return "chime";
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_SCHEDULE_JSON, "");
            if (saved == null || saved.trim().isEmpty()) return "chime";
            JSONObject root = new JSONObject(saved.trim());
            JSONObject settings = root.optJSONObject("settings");
            String tone = settings != null ? settings.optString("ringtone", "chime").trim() : "chime";
            return ("classic".equals(tone) || "gentle".equals(tone)) ? tone : "chime";
        } catch (Exception ignored) {
            return "chime";
        }
    }

    public static String getActorNameInPrefs(Context context) {
        if (context == null) return "";
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_SCHEDULE_JSON, "");
            if (saved != null && !saved.trim().isEmpty()) {
                JSONObject root = new JSONObject(saved.trim());
                String fromSchedule = root.optString("actorName", "").trim();
                if (!fromSchedule.isEmpty()) return fromSchedule;
            }
            String fromIdentity = prefs.getString("actorName", "");
            if (fromIdentity != null && !fromIdentity.trim().isEmpty()) {
                return fromIdentity.trim();
            }
        } catch (Exception ignored) {
        }
        return "";
    }

    public static void saveAndSchedule(Context context, String scheduleJson) {
        if (context == null) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            if (scheduleJson == null || scheduleJson.trim().isEmpty()) {
                prefs.edit().remove(KEY_SCHEDULE_JSON).apply();
                cancelAllScheduled(context);
                dismissActiveAlarmUi(context);
                return;
            }
            String cleanJson = scheduleJson.trim();
            prefs.edit().putString(KEY_SCHEDULE_JSON, cleanJson).apply();
            scheduleFromJson(context, cleanJson);
            try {
                JSONObject root = new JSONObject(cleanJson);
                String actorId = root.optString("actorId", "").trim();
                JSONObject settings = root.optJSONObject("settings");
                boolean anyEnabled = !actorId.isEmpty() && (
                    settings == null
                        || settings.optBoolean("classAlarmEnabled", true)
                        || settings.optBoolean("tenMinOrbitVoiceEnabled", true)
                        || settings.optBoolean("fivePmArabicCheckEnabled", true)
                );
                if (!anyEnabled) {
                    dismissActiveAlarmUi(context);
                } else if (settings == null || settings.optBoolean("tenMinOrbitVoiceEnabled", true)) {
                    ClassAlarmService.prefetchOrbitVoiceForScheduleAsync(context, root.optJSONArray("slots"));
                }
            } catch (Exception ignored) {
            }
        } catch (Exception ignored) {
        }
    }

    private static void dismissActiveAlarmUi(Context context) {
        try {
            ClassAlarmService.stopAlarm(context, true);
        } catch (Exception ignored) {
        }
    }

    public static boolean scheduleClosedAppTestAlarm(
        Context context,
        int delaySeconds,
        String ringtone,
        boolean soundEnabled,
        boolean vibrationEnabled
    ) {
        return scheduleClosedAppTestAlarm(context, delaySeconds, ringtone, soundEnabled, vibrationEnabled, "class-start");
    }

    public static boolean scheduleClosedAppTestAlarm(
        Context context,
        int delaySeconds,
        String ringtone,
        boolean soundEnabled,
        boolean vibrationEnabled,
        String alarmKind
    ) {
        if (context == null) return false;
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return false;
        try {
            int safeDelay = Math.max(5, Math.min(30, delaySeconds));
            long triggerAtMs = System.currentTimeMillis() + (safeDelay * 1000L);
            String resolvedKind = "five-pm-arabic".equals(alarmKind)
                ? "five-pm-arabic"
                : ("ten-min-reminder".equals(alarmKind) ? "ten-min-reminder" : "class-start");
            boolean isFivePm = "five-pm-arabic".equals(resolvedKind);
            boolean isTenMin = "ten-min-reminder".equals(resolvedKind);
            int reqCode = isFivePm ? 71998 : (isTenMin ? 71997 : 71999);

            if (isTenMin) {
                ClassAlarmService.prefetchOrbitVoiceForScheduleAsync(context, null);
            }

            String testSubject = "\u0641\u062a\u062d \u0627\u0644\u0645\u0639\u064a\u0646";
            Intent intent = new Intent(context, ClassAlarmReceiver.class);
            intent.setAction("com.icsacademy.manhappatta.ACTION_LOCAL_CLASS_ALARM_TEST_" + reqCode);
            intent.putExtra("notificationId", "closed_app_test_" + resolvedKind + "_" + triggerAtMs);
            intent.putExtra("alarmKind", resolvedKind);
            intent.putExtra("title", isFivePm
                ? "\u0647\u0644 \u0623\u062e\u0630\u062a \u0627\u0644\u062f\u0631\u0633 \u0627\u0644\u064a\u0648\u0645\u061f"
                : (isTenMin
                    ? "\u062a\u0630\u0643\u064a\u0631 \u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u062d\u0636\u0648\u0631 \u00b7 Orbit"
                    : "Class Time Test \u2022 ICS Academy"));
            intent.putExtra("body", isFivePm
                ? ("BS 3 \u2014 " + testSubject)
                : (isTenMin
                    ? ClassAlarmService.buildArabicTenMinOrbitPhrase(testSubject, "BS 3")
                    : "Closed-app alarm test succeeded!"));
            intent.putExtra("classLabel", "BS 3");
            intent.putExtra("periodLabel", isFivePm
                ? "Period 9 (5:00 PM Test)"
                : (isTenMin ? "Period 9 (+10m Orbit Test)" : "Period 9 (Test)"));
            intent.putExtra("subject", testSubject);
            intent.putExtra("timeRange", isFivePm ? "5:00 PM Daily Check" : "2:30 pm \u2013 3:15 pm");
            intent.putExtra("hrefYes", "#usthad-attendance");
            intent.putExtra("hrefNo", "#usthad-attendance");
            intent.putExtra("durationSeconds", isFivePm ? 30 : 20);
            intent.putExtra("isTestAlarm", true);
            intent.putExtra("ringtone", ringtone != null ? ringtone : "chime");
            intent.putExtra("soundEnabled", soundEnabled);
            intent.putExtra("vibrationEnabled", vibrationEnabled);

            int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getBroadcast(context, reqCode, intent, pendingFlags);

            Intent showIntent = new Intent(context, MainActivity.class);
            showIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, "#usthad-attendance");
            PendingIntent showPi = PendingIntent.getActivity(context, reqCode + 10, showIntent, pendingFlags);

            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                    AlarmManager.AlarmClockInfo clockInfo = new AlarmManager.AlarmClockInfo(triggerAtMs, showPi);
                    am.setAlarmClock(clockInfo, pi);
                    return true;
                }
            } catch (SecurityException ignored) {
            } catch (Exception ignored) {
            }

            try {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                    return true;
                } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                    am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                    return true;
                }
            } catch (SecurityException ignored) {
                if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                    am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
                    return true;
                }
            }
            am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            return true;
        } catch (Exception ignored) {
            return false;
        }
    }

    public static void rescheduleFromPrefs(Context context) {
        if (context == null) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_SCHEDULE_JSON, "");
            if (saved != null && !saved.trim().isEmpty()) {
                scheduleFromJson(context, saved.trim());
            }
        } catch (Exception ignored) {
        }
    }

    private static void cancelSingleReqCode(Context context, AlarmManager am, int reqCode, int flags) {
        try {
            // Must match exact action used in scheduleSingleExactAlarm so PendingIntent lookup succeeds!
            Intent actionIntent = new Intent(context, ClassAlarmReceiver.class);
            actionIntent.setAction("com.icsacademy.manhappatta.ACTION_LOCAL_CLASS_ALARM_" + reqCode);
            PendingIntent piAction = PendingIntent.getBroadcast(context, reqCode, actionIntent, flags);
            if (piAction != null) {
                am.cancel(piAction);
                piAction.cancel();
            }
        } catch (Exception ignored) {
        }
        try {
            // Also clean up any legacy PendingIntent without action
            Intent legacyIntent = new Intent(context, ClassAlarmReceiver.class);
            PendingIntent piLegacy = PendingIntent.getBroadcast(context, reqCode, legacyIntent, flags);
            if (piLegacy != null) {
                am.cancel(piLegacy);
                piLegacy.cancel();
            }
        } catch (Exception ignored) {
        }
    }

    public static void cancelAllScheduled(Context context) {
        if (context == null) return;
        try {
            AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String raw = prefs.getString(KEY_REQUEST_CODES, "");
            if (am != null) {
                int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                    ? (PendingIntent.FLAG_NO_CREATE | PendingIntent.FLAG_IMMUTABLE)
                    : PendingIntent.FLAG_NO_CREATE;
                Set<Integer> codesToCancel = new HashSet<>();
                if (raw != null && !raw.isEmpty()) {
                    for (String part : raw.split(",")) {
                        try {
                            codesToCancel.add(Integer.parseInt(part.trim()));
                        } catch (Exception ignored) {
                        }
                    }
                }
                // Sweep entire local alarm requestCode range to purge any orphaned alarms from earlier builds
                for (int c = 71000; c <= 71080; c++) {
                    codesToCancel.add(c);
                }
                for (int reqCode : codesToCancel) {
                    cancelSingleReqCode(context, am, reqCode, flags);
                }
            }
            prefs.edit().remove(KEY_REQUEST_CODES).apply();
        } catch (Exception ignored) {
        }
    }

    private static String formatDateKey(Calendar cal) {
        return String.format(
            Locale.US,
            "%04d-%02d-%02d",
            cal.get(Calendar.YEAR),
            cal.get(Calendar.MONTH) + 1,
            cal.get(Calendar.DAY_OF_MONTH)
        );
    }

    public static String getCurrentIstDateKey() {
        Calendar cal = Calendar.getInstance(TimeZone.getTimeZone("Asia/Kolkata"));
        return formatDateKey(cal);
    }

    public static String normalizePeriodKey(String className, int periodIndex) {
        String raw = className != null ? className.trim().toUpperCase(Locale.US) : "";
        if (raw.startsWith("CLASS ")) {
            raw = raw.substring(6).trim();
        }
        StringBuilder sb = new StringBuilder();
        boolean lastWasUnderscore = true;
        for (int i = 0; i < raw.length(); i++) {
            char ch = raw.charAt(i);
            if ((ch >= 'A' && ch <= 'Z') || (ch >= '0' && ch <= '9')) {
                sb.append(ch);
                lastWasUnderscore = false;
            } else if (!lastWasUnderscore) {
                sb.append('_');
                lastWasUnderscore = true;
            }
        }
        while (sb.length() > 0 && sb.charAt(sb.length() - 1) == '_') {
            sb.deleteCharAt(sb.length() - 1);
        }
        String normClass = sb.length() > 0 ? sb.toString() : "CLASS";
        int pIdx = Math.max(1, Math.min(16, periodIndex));
        return normClass + "__" + pIdx;
    }

    public static Set<String> getLocalRecordedPeriodKeysForDate(Context context, String dateKey) {
        Set<String> result = new HashSet<>();
        if (context == null || dateKey == null || dateKey.trim().isEmpty()) return result;
        try {
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            String saved = prefs.getString(KEY_SCHEDULE_JSON, "");
            if (saved == null || saved.trim().isEmpty()) return result;
            JSONObject root = new JSONObject(saved.trim());
            String recordedDate = root.optString("recordedTodayDateKey", "").trim();
            if (!dateKey.trim().equals(recordedDate)) return result;
            JSONArray arr = root.optJSONArray("recordedTodayKeys");
            if (arr != null) {
                for (int i = 0; i < arr.length(); i++) {
                    String k = arr.optString(i, "").trim().toUpperCase(Locale.US);
                    if (!k.isEmpty()) result.add(k);
                }
            }
        } catch (Exception ignored) {
        }
        return result;
    }

    public static Set<String> fetchLiveRecordedPeriodKeysForDate(Context context, String dateKey) {
        Set<String> result = getLocalRecordedPeriodKeysForDate(context, dateKey);
        if (dateKey == null || dateKey.trim().isEmpty()) return result;
        HttpURLConnection conn = null;
        try {
            String urlStr = "https://ics-academy-push-default-rtdb.asia-southeast1.firebasedatabase.app/campusChatMeta/__recordedPeriods/"
                + encodeUrl(dateKey.trim()) + ".json";
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(1800);
            conn.setReadTimeout(1800);
            conn.setUseCaches(false);
            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"));
                StringBuilder sb = new StringBuilder();
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
                reader.close();
                String body = sb.toString().trim();
                if (!body.isEmpty() && !"null".equals(body) && body.startsWith("{")) {
                    JSONObject obj = new JSONObject(body);
                    Iterator<String> keys = obj.keys();
                    while (keys.hasNext()) {
                        String key = keys.next();
                        Object val = obj.opt(key);
                        if (val == null || val == JSONObject.NULL) continue;
                        String cleanKey = key != null ? key.trim().toUpperCase(Locale.US) : "";
                        if (!cleanKey.isEmpty()) {
                            result.add(cleanKey);
                        }
                        if (val instanceof JSONObject) {
                            JSONObject rec = (JSONObject) val;
                            String clsName = rec.optString("className", "").trim();
                            int pIdx = rec.optInt("periodIndex", 1);
                            if (!clsName.isEmpty()) {
                                result.add(normalizePeriodKey(clsName, pIdx));
                            }
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) {
                try {
                    conn.disconnect();
                } catch (Exception ignored) {
                }
            }
        }
        return result;
    }

    private static boolean isClassHolidayAt(JSONArray holidays, String className, long triggerMs) {
        if (holidays == null || holidays.length() == 0) return false;
        String norm = className != null ? className.trim().toUpperCase(Locale.US) : "";
        for (int i = 0; i < holidays.length(); i++) {
            JSONObject h = holidays.optJSONObject(i);
            if (h == null) continue;
            long dep = h.optLong("departureMs", 0L);
            long ret = h.optLong("returnMs", 0L);
            if (dep <= 0L || ret <= 0L) continue;
            if (triggerMs < dep || triggerMs > ret) continue;
            JSONArray targets = h.optJSONArray("targetClasses");
            if (targets == null || targets.length() == 0) return true;
            for (int j = 0; j < targets.length(); j++) {
                String t = targets.optString(j, "").trim().toUpperCase(Locale.US);
                if ("ALL".equals(t) || (!norm.isEmpty() && norm.equals(t))) {
                    return true;
                }
            }
        }
        return false;
    }

    private static String encodeUrl(String raw) {
        try {
            return URLEncoder.encode(raw != null ? raw : "", "UTF-8");
        } catch (Exception e) {
            return raw != null ? raw : "";
        }
    }

    private static void scheduleSingleExactAlarm(
        Context context,
        AlarmManager am,
        int reqCode,
        long triggerAtMs,
        String alarmKind,
        String notifId,
        String title,
        String body,
        String classLabel,
        String periodLabel,
        String subject,
        String timeRange,
        String hrefYes,
        String hrefNo,
        int durationSec,
        String dateKey,
        String targetPeriodKeys,
        String allDayPeriodsJson
    ) {
        Intent intent = new Intent(context, ClassAlarmReceiver.class);
        intent.setAction("com.icsacademy.manhappatta.ACTION_LOCAL_CLASS_ALARM_" + reqCode);
        intent.putExtra("notificationId", notifId);
        intent.putExtra("alarmKind", alarmKind);
        intent.putExtra("title", title);
        intent.putExtra("body", body);
        intent.putExtra("classLabel", classLabel);
        intent.putExtra("periodLabel", periodLabel);
        intent.putExtra("subject", subject);
        intent.putExtra("timeRange", timeRange);
        intent.putExtra("hrefYes", hrefYes);
        intent.putExtra("hrefNo", hrefNo);
        intent.putExtra("durationSeconds", durationSec);
        intent.putExtra("dateKey", dateKey != null ? dateKey : "");
        intent.putExtra("targetPeriodKeys", targetPeriodKeys != null ? targetPeriodKeys : "");
        intent.putExtra("allDayPeriodsJson", allDayPeriodsJson != null ? allDayPeriodsJson : "");

        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_UPDATE_CURRENT;
        PendingIntent pi = PendingIntent.getBroadcast(context, reqCode, intent, pendingFlags);

        Intent showIntent = new Intent(context, MainActivity.class);
        showIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, hrefYes);
        PendingIntent showPi = PendingIntent.getActivity(context, reqCode + 5000, showIntent, pendingFlags);

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.LOLLIPOP) {
                AlarmManager.AlarmClockInfo clockInfo = new AlarmManager.AlarmClockInfo(triggerAtMs, showPi);
                am.setAlarmClock(clockInfo, pi);
                return;
            }
        } catch (SecurityException ignored) {
        } catch (Exception ignored) {
        }

        try {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setExactAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.KITKAT) {
                am.setExact(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (SecurityException ignored) {
            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.M) {
                am.setAndAllowWhileIdle(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            } else {
                am.set(AlarmManager.RTC_WAKEUP, triggerAtMs, pi);
            }
        } catch (Exception ignored) {
        }
    }

    private static void scheduleFromJson(Context context, String rawJson) {
        cancelAllScheduled(context);
        AlarmManager am = (AlarmManager) context.getSystemService(Context.ALARM_SERVICE);
        if (am == null) return;

        try {
            JSONObject root = new JSONObject(rawJson);
            String actorId = root.optString("actorId", "").trim();
            JSONArray slots = root.optJSONArray("slots");
            JSONArray holidays = root.optJSONArray("holidays");
            JSONObject settings = root.optJSONObject("settings");
            if (actorId.isEmpty() || slots == null || slots.length() == 0) return;

            boolean classAlarmEnabled = settings == null || settings.optBoolean("classAlarmEnabled", true);
            boolean tenMinEnabled = settings == null || settings.optBoolean("tenMinOrbitVoiceEnabled", true);
            boolean fivePmEnabled = settings == null || settings.optBoolean("fivePmArabicCheckEnabled", true);
            int durationSec = settings != null ? Math.max(15, Math.min(60, settings.optInt("durationSeconds", 30))) : 30;
            String onLeaveDateKey = settings != null ? settings.optString("onLeaveDateKey", "").trim() : "";

            String recordedTodayDateKey = root.optString("recordedTodayDateKey", "").trim();
            Set<String> localRecordedSet = new HashSet<>();
            JSONArray recArr = root.optJSONArray("recordedTodayKeys");
            if (recArr != null) {
                for (int rIdx = 0; rIdx < recArr.length(); rIdx++) {
                    String rk = recArr.optString(rIdx, "").trim().toUpperCase(Locale.US);
                    if (!rk.isEmpty()) localRecordedSet.add(rk);
                }
            }

            TimeZone istTz = TimeZone.getTimeZone("Asia/Kolkata");
            long nowMs = System.currentTimeMillis();
            List<Integer> scheduledCodes = new ArrayList<>();
            int nextReqCode = 71000;

            // Schedule each teaching slot's next upcoming occurrence (up to 7 days ahead)
            for (int i = 0; i < slots.length(); i++) {
                JSONObject slot = slots.optJSONObject(i);
                if (slot == null) continue;
                int startMin = slot.optInt("startMinutes", -1);
                if (startMin < 0 || startMin >= 1440) continue;
                String timeRange = slot.optString("timeRange", "").trim();
                JSONArray classes = slot.optJSONArray("classes");
                if (classes == null || classes.length() == 0) continue;

                // 1) Exact Class Start Alarm & 2) +10 Min Attendance Reminder
                int[] offsets = new int[]{0, 10};
                for (int offset : offsets) {
                    if (offset == 0 && !classAlarmEnabled) continue;
                    if (offset == 10 && !tenMinEnabled) continue;
                    int targetMin = startMin + offset;
                    if (targetMin >= 1440) continue;

                    for (int dayOffset = 0; dayOffset <= 7; dayOffset++) {
                        Calendar cal = Calendar.getInstance(istTz);
                        cal.setTimeInMillis(nowMs);
                        cal.add(Calendar.DAY_OF_YEAR, dayOffset);
                        if (cal.get(Calendar.DAY_OF_WEEK) == Calendar.FRIDAY) continue;

                        cal.set(Calendar.HOUR_OF_DAY, targetMin / 60);
                        cal.set(Calendar.MINUTE, targetMin % 60);
                        cal.set(Calendar.SECOND, 0);
                        cal.set(Calendar.MILLISECOND, 0);
                        long triggerMs = cal.getTimeInMillis();
                        if (triggerMs <= nowMs + 2000L) continue;

                        String dateKey = formatDateKey(cal);
                        if (!onLeaveDateKey.isEmpty() && onLeaveDateKey.equals(dateKey)) continue;

                        boolean checkLocalRecorded = !recordedTodayDateKey.isEmpty() && recordedTodayDateKey.equals(dateKey);
                        List<JSONObject> activeClasses = new ArrayList<>();
                        for (int cIdx = 0; cIdx < classes.length(); cIdx++) {
                            JSONObject c = classes.optJSONObject(cIdx);
                            if (c == null) continue;
                            String onlyDate = c.optString("onlyForDateKey", "").trim();
                            if (!onlyDate.isEmpty() && !onlyDate.equals(dateKey)) continue;
                            String clsName = c.optString("className", "").trim();
                            if (clsName.isEmpty()) continue;
                            if (isClassHolidayAt(holidays, clsName, triggerMs)) continue;
                            int cPeriodIdx = c.optInt("periodIndex", 1);
                            if (checkLocalRecorded && localRecordedSet.contains(normalizePeriodKey(clsName, cPeriodIdx))) {
                                continue;
                            }
                            activeClasses.add(c);
                        }
                        if (activeClasses.isEmpty()) continue;

                        JSONObject primary = activeClasses.get(0);
                        StringBuilder clsLabelSb = new StringBuilder();
                        StringBuilder targetKeysSb = new StringBuilder();
                        for (int a = 0; a < activeClasses.size(); a++) {
                            JSONObject ac = activeClasses.get(a);
                            String acName = ac.optString("className", "");
                            int acPeriod = ac.optInt("periodIndex", 1);
                            if (a > 0) {
                                clsLabelSb.append(" & ");
                                targetKeysSb.append(",");
                            }
                            clsLabelSb.append(acName);
                            targetKeysSb.append(normalizePeriodKey(acName, acPeriod));
                        }
                        String classLabel = clsLabelSb.toString();
                        String primaryClass = primary.optString("className", "");
                        int periodIndex = primary.optInt("periodIndex", 1);
                        String periodLabel = primary.optString("periodLabel", "Period");
                        String subject = primary.optString("subject", "Class");

                        String alarmKind = offset == 0 ? "class-start" : "ten-min-reminder";
                        String notifId = (offset == 0 ? "class_alarm_" : "tenmin_alarm_")
                            + actorId + "_" + dateKey + "_" + startMin;
                        String hrefYes = "#usthad-attendance?class=" + encodeUrl(primaryClass)
                            + "&period=" + periodIndex + "&action=mark";
                        String hrefNo = "#usthad-attendance?class=" + encodeUrl(primaryClass)
                            + "&period=" + periodIndex + "&action=not_held";

                        String title = offset == 0
                            ? ("Class Time \u2022 " + classLabel + " (" + periodLabel + ")")
                            : ("\u062a\u0630\u0643\u064a\u0631 \u062a\u0633\u062c\u064a\u0644 \u0627\u0644\u062d\u0636\u0648\u0631 \u2022 " + classLabel + " (" + periodLabel + ")");
                        String body = offset == 0
                            ? (subject + " \u2022 " + timeRange).trim()
                            : ClassAlarmService.buildArabicTenMinOrbitPhrase(subject, classLabel);

                        int reqCode = nextReqCode++;
                        scheduleSingleExactAlarm(
                            context, am, reqCode, triggerMs, alarmKind, notifId,
                            title, body, classLabel, periodLabel, subject, timeRange,
                            hrefYes, hrefNo, offset == 0 ? durationSec : 20,
                            dateKey, targetKeysSb.toString(), ""
                        );
                        scheduledCodes.add(reqCode);
                        break;
                    }
                }
            }

            // 3) Daily 5:00 PM Arabic Check — only schedule if at least one period on that date is still unrecorded
            if (fivePmEnabled) {
                for (int dayOffset = 0; dayOffset <= 7; dayOffset++) {
                    Calendar cal = Calendar.getInstance(istTz);
                    cal.setTimeInMillis(nowMs);
                    cal.add(Calendar.DAY_OF_YEAR, dayOffset);
                    if (cal.get(Calendar.DAY_OF_WEEK) == Calendar.FRIDAY) continue;

                    cal.set(Calendar.HOUR_OF_DAY, 17);
                    cal.set(Calendar.MINUTE, 0);
                    cal.set(Calendar.SECOND, 0);
                    cal.set(Calendar.MILLISECOND, 0);
                    long triggerMs = cal.getTimeInMillis();
                    if (triggerMs <= nowMs + 2000L) continue;

                    String dateKey = formatDateKey(cal);
                    if (!onLeaveDateKey.isEmpty() && onLeaveDateKey.equals(dateKey)) continue;

                    boolean checkLocalRecorded = !recordedTodayDateKey.isEmpty() && recordedTodayDateKey.equals(dateKey);
                    JSONObject firstClass = null;
                    Set<String> classNames = new LinkedHashSet<>();
                    JSONArray allDayPeriodsArr = new JSONArray();
                    for (int i = 0; i < slots.length(); i++) {
                        JSONObject slot = slots.optJSONObject(i);
                        if (slot == null) continue;
                        JSONArray classes = slot.optJSONArray("classes");
                        if (classes == null) continue;
                        for (int cIdx = 0; cIdx < classes.length(); cIdx++) {
                            JSONObject c = classes.optJSONObject(cIdx);
                            if (c == null) continue;
                            String onlyDate = c.optString("onlyForDateKey", "").trim();
                            if (!onlyDate.isEmpty() && !onlyDate.equals(dateKey)) continue;
                            String clsName = c.optString("className", "").trim();
                            if (clsName.isEmpty() || isClassHolidayAt(holidays, clsName, triggerMs)) continue;
                            int cPeriodIdx = c.optInt("periodIndex", 1);
                            String pKey = normalizePeriodKey(clsName, cPeriodIdx);
                            if (checkLocalRecorded && localRecordedSet.contains(pKey)) continue;
                            if (firstClass == null) firstClass = c;
                            classNames.add(clsName);
                            JSONObject item = new JSONObject();
                            item.put("key", pKey);
                            item.put("className", clsName);
                            item.put("periodIndex", cPeriodIdx);
                            item.put("periodLabel", c.optString("periodLabel", "Period"));
                            item.put("subject", c.optString("subject", "Class"));
                            allDayPeriodsArr.put(item);
                        }
                    }
                    if (firstClass == null || allDayPeriodsArr.length() == 0) continue;

                    StringBuilder clsLabelSb = new StringBuilder();
                    for (String cn : classNames) {
                        if (clsLabelSb.length() > 0) clsLabelSb.append(" \u00b7 ");
                        clsLabelSb.append(cn);
                    }
                    String primaryClass = firstClass.optString("className", "");
                    int periodIndex = firstClass.optInt("periodIndex", 1);
                    String periodLabel = firstClass.optString("periodLabel", "Today");
                    String subject = firstClass.optString("subject", "Daily Attendance Check");
                    String notifId = "fivepm_alarm_" + actorId + "_" + dateKey;
                    String hrefYes = "#usthad-attendance?class=" + encodeUrl(primaryClass)
                        + "&period=" + periodIndex + "&action=mark";
                    String hrefNo = "#usthad-attendance?class=" + encodeUrl(primaryClass)
                        + "&period=" + periodIndex + "&action=not_held";

                    int reqCode = nextReqCode++;
                    scheduleSingleExactAlarm(
                        context, am, reqCode, triggerMs, "five-pm-arabic", notifId,
                        "\u0647\u0644 \u0623\u062e\u0630\u062a \u0627\u0644\u062f\u0631\u0633 \u0627\u0644\u064a\u0648\u0645\u061f",
                        clsLabelSb.toString() + " — " + subject,
                        clsLabelSb.toString(), periodLabel, subject, "5:00 PM Daily Check",
                        hrefYes, hrefNo, 30,
                        dateKey, "", allDayPeriodsArr.toString()
                    );
                    scheduledCodes.add(reqCode);
                    break;
                }
            }

            StringBuilder codesSb = new StringBuilder();
            for (int i = 0; i < scheduledCodes.size(); i++) {
                if (i > 0) codesSb.append(",");
                codesSb.append(scheduledCodes.get(i));
            }
            SharedPreferences prefs = context.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE);
            prefs.edit().putString(KEY_REQUEST_CODES, codesSb.toString()).apply();
        } catch (Exception ignored) {
        }
    }
}
