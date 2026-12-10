package com.icsacademy.manhappatta;

import android.content.BroadcastReceiver;
import android.content.Context;
import android.content.Intent;

import org.json.JSONArray;
import org.json.JSONObject;

import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.HashMap;
import java.util.LinkedHashSet;
import java.util.List;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class ClassAlarmReceiver extends BroadcastReceiver {
    private static String encodeUrlParam(String raw) {
        try {
            return URLEncoder.encode(raw != null ? raw : "", "UTF-8");
        } catch (Exception e) {
            return raw != null ? raw : "";
        }
    }

    @Override
    public void onReceive(Context context, Intent intent) {
        if (context == null || intent == null) return;
        final Context appContext = context.getApplicationContext() != null
            ? context.getApplicationContext()
            : context;

        final String notifId = intent.getStringExtra("notificationId");
        final String alarmKind = intent.getStringExtra("alarmKind");
        final String resolvedKind = (alarmKind != null && !alarmKind.trim().isEmpty())
            ? alarmKind.trim()
            : "class-start";
        final boolean isTestAlarm = intent.getBooleanExtra("isTestAlarm", false);

        if (isTestAlarm) {
            try {
                Map<String, String> testData = new HashMap<>();
                testData.put("notificationId", notifId != null ? notifId : ("closed_app_test_" + System.currentTimeMillis()));
                testData.put("alarmKind", resolvedKind);
                testData.put("classLabel", intent.getStringExtra("classLabel") != null ? intent.getStringExtra("classLabel") : "BS 3");
                testData.put("periodLabel", intent.getStringExtra("periodLabel") != null ? intent.getStringExtra("periodLabel") : "Test Alarm");
                testData.put("subject", intent.getStringExtra("subject") != null ? intent.getStringExtra("subject") : "Closed-App Alarm Check");
                testData.put("timeRange", intent.getStringExtra("timeRange") != null ? intent.getStringExtra("timeRange") : "Hardware Exact Alarm");
                testData.put("hrefYes", "#usthad-attendance");
                testData.put("hrefNo", "#usthad-attendance");
                testData.put("durationSeconds", String.valueOf(intent.getIntExtra("durationSeconds", 15)));
                testData.put("isTestAlarm", "true");
                testData.put("ringtone", intent.getStringExtra("ringtone") != null ? intent.getStringExtra("ringtone") : "chime");
                testData.put("soundEnabled", String.valueOf(intent.getBooleanExtra("soundEnabled", true)));
                testData.put("vibrationEnabled", String.valueOf(intent.getBooleanExtra("vibrationEnabled", true)));
                String testTitle = intent.getStringExtra("title");
                String testBody = intent.getStringExtra("body");
                CampusFirebaseMessagingService.showFullScreenClassAlarmForContext(
                    appContext,
                    testData,
                    testTitle != null ? testTitle : "Class Time Test \u2022 ICS Academy",
                    testBody != null ? testBody : "Closed-app alarm is working properly!"
                );
            } catch (Exception ignored) {
            }
            return;
        }

        // Strictly verify user has NOT turned this alarm OFF in settings before waking or ringing
        if (!ClassAlarmScheduler.isAlarmKindEnabledInPrefs(appContext, resolvedKind)) {
            ClassAlarmScheduler.rescheduleFromPrefs(appContext);
            return;
        }

        final String initialTitle = intent.getStringExtra("title");
        final String initialBody = intent.getStringExtra("body");
        final String initialClassLabel = intent.getStringExtra("classLabel");
        final String initialPeriodLabel = intent.getStringExtra("periodLabel");
        final String initialSubject = intent.getStringExtra("subject");
        final String timeRange = intent.getStringExtra("timeRange");
        final String initialHrefYes = intent.getStringExtra("hrefYes");
        final String initialHrefNo = intent.getStringExtra("hrefNo");
        final int durationSec = intent.getIntExtra("durationSeconds", 30);
        final String rawDateKey = intent.getStringExtra("dateKey");
        final String targetPeriodKeys = intent.getStringExtra("targetPeriodKeys");
        final String allDayPeriodsJson = intent.getStringExtra("allDayPeriodsJson");

        final PendingResult pendingResult = goAsync();
        new Thread(() -> {
            try {
                String dateKey = (rawDateKey != null && !rawDateKey.trim().isEmpty())
                    ? rawDateKey.trim()
                    : ClassAlarmScheduler.getCurrentIstDateKey();

                // Live Firebase RTDB + local check for periods already recorded by ANY Usthad or Class Leader
                Set<String> recordedKeys = ClassAlarmScheduler.fetchLiveRecordedPeriodKeysForDate(appContext, dateKey);

                String finalTitle = initialTitle != null ? initialTitle : "ICS Academy Class Alarm";
                String finalBody = initialBody != null ? initialBody : "Time for class attendance";
                String finalClassLabel = initialClassLabel != null ? initialClassLabel : "";
                String finalPeriodLabel = initialPeriodLabel != null ? initialPeriodLabel : "";
                String finalSubject = initialSubject != null ? initialSubject : "";
                String finalHrefYes = initialHrefYes != null ? initialHrefYes : "#usthad-attendance";
                String finalHrefNo = initialHrefNo != null ? initialHrefNo : "#usthad-attendance";

                if ("five-pm-arabic".equals(resolvedKind)) {
                    // 5:00 PM Arabic Check MUST ONLY ring if at least one scheduled period today was missed
                    if (allDayPeriodsJson != null && !allDayPeriodsJson.trim().isEmpty()) {
                        JSONArray arr = new JSONArray(allDayPeriodsJson.trim());
                        List<JSONObject> pendingPeriods = new ArrayList<>();
                        Set<String> pendingClassNames = new LinkedHashSet<>();
                        for (int i = 0; i < arr.length(); i++) {
                            JSONObject item = arr.optJSONObject(i);
                            if (item == null) continue;
                            String key = item.optString("key", "").trim().toUpperCase(Locale.US);
                            if (key.isEmpty()) {
                                key = ClassAlarmScheduler.normalizePeriodKey(
                                    item.optString("className", ""),
                                    item.optInt("periodIndex", 1)
                                );
                            }
                            if (!recordedKeys.contains(key)) {
                                pendingPeriods.add(item);
                                String cn = item.optString("className", "").trim();
                                if (!cn.isEmpty()) pendingClassNames.add(cn);
                            }
                        }
                        if (pendingPeriods.isEmpty()) {
                            // Every single period today already has attendance recorded — DO NOT RING!
                            return;
                        }
                        JSONObject firstMissing = pendingPeriods.get(0);
                        String firstClass = firstMissing.optString("className", "").trim();
                        int firstPeriodIdx = firstMissing.optInt("periodIndex", 1);
                        String firstPeriodLabel = firstMissing.optString("periodLabel", "Today");
                        String firstSubject = firstMissing.optString("subject", "Daily Attendance Check");
                        StringBuilder clsSb = new StringBuilder();
                        for (String cn : pendingClassNames) {
                            if (clsSb.length() > 0) clsSb.append(" \u00b7 ");
                            clsSb.append(cn);
                        }
                        if (clsSb.length() > 0) {
                            finalClassLabel = clsSb.toString();
                        }
                        finalPeriodLabel = firstPeriodLabel;
                        finalSubject = firstSubject;
                        finalBody = finalClassLabel + " — " + finalSubject;
                        if (!firstClass.isEmpty()) {
                            finalHrefYes = "#usthad-attendance?class=" + encodeUrlParam(firstClass)
                                + "&period=" + firstPeriodIdx + "&action=mark&alarmPopup=1&alarmKind=five-pm-arabic";
                            finalHrefNo = "#usthad-attendance?class=" + encodeUrlParam(firstClass)
                                + "&period=" + firstPeriodIdx + "&action=not_held&alarmPopup=1&alarmKind=five-pm-arabic";
                        }
                    }
                } else if (targetPeriodKeys != null && !targetPeriodKeys.trim().isEmpty()) {
                    // Class Start & +10m Arabic Orbit Reminder: skip if ALL target periods are already recorded
                    String[] keys = targetPeriodKeys.split(",");
                    boolean hasAnyUnrecorded = false;
                    for (String rawKey : keys) {
                        String cleanKey = rawKey != null ? rawKey.trim().toUpperCase(Locale.US) : "";
                        if (!cleanKey.isEmpty() && !recordedKeys.contains(cleanKey)) {
                            hasAnyUnrecorded = true;
                            break;
                        }
                    }
                    if (!hasAnyUnrecorded) {
                        // Attendance already marked by Usthad or Class Leader — DO NOT RING!
                        return;
                    }
                }

                Map<String, String> data = new HashMap<>();
                data.put("notificationId", notifId != null ? notifId : ("local_alarm_" + System.currentTimeMillis()));
                data.put("alarmKind", resolvedKind);
                data.put("classLabel", finalClassLabel);
                data.put("periodLabel", finalPeriodLabel);
                data.put("subject", finalSubject);
                data.put("timeRange", timeRange != null ? timeRange : "");
                data.put("hrefYes", finalHrefYes);
                data.put("hrefNo", finalHrefNo);
                data.put("durationSeconds", String.valueOf(durationSec));

                CampusFirebaseMessagingService.showFullScreenClassAlarmForContext(
                    appContext,
                    data,
                    finalTitle,
                    finalBody
                );
            } catch (Exception ignored) {
            } finally {
                // Queue next day's exact hardware alarms immediately
                ClassAlarmScheduler.rescheduleFromPrefs(appContext);
                try {
                    pendingResult.finish();
                } catch (Exception ignored) {
                }
            }
        }).start();
    }
}
