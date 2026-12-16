package com.icsacademy.manhappatta;

import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.app.job.JobInfo;
import android.app.job.JobParameters;
import android.app.job.JobScheduler;
import android.app.job.JobService;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Color;
import android.os.Build;

import androidx.core.app.NotificationCompat;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.BufferedReader;
import java.io.InputStreamReader;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLEncoder;
import java.util.ArrayList;
import java.util.HashSet;
import java.util.Locale;
import java.util.Set;

public class CampusBackgroundNotificationService extends JobService {
    private static final int PERIODIC_JOB_ID = 4101;
    private static final int QUICK_JOB_ID = 4102;
    private static final String CHANNEL_ID = "ics_academy_updates";
    private static final int BG_NOTIFICATION_ID = 1001;
    private static final String[] API_BASES = new String[] {
        "https://ics-academy-manhappatta.vercel.app",
        "https://ais-pre-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app",
        "https://ais-dev-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app"
    };

    public static void schedulePeriodic(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            String actorId = prefs.getString("actorId", "");
            if (actorId == null || actorId.trim().isEmpty()) return;

            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;

            ComponentName serviceName = new ComponentName(context, CampusBackgroundNotificationService.class);
            JobInfo.Builder builder = new JobInfo.Builder(PERIODIC_JOB_ID, serviceName)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setPersisted(true)
                .setPeriodic(15 * 60 * 1000L);
            scheduler.schedule(builder.build());
        } catch (Exception ignored) {
        }
    }

    public static void scheduleQuickCheck(Context context) {
        try {
            SharedPreferences prefs = context.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            String actorId = prefs.getString("actorId", "");
            if (actorId == null || actorId.trim().isEmpty()) return;

            JobScheduler scheduler = (JobScheduler) context.getSystemService(Context.JOB_SCHEDULER_SERVICE);
            if (scheduler == null) return;

            ComponentName serviceName = new ComponentName(context, CampusBackgroundNotificationService.class);
            JobInfo.Builder builder = new JobInfo.Builder(QUICK_JOB_ID, serviceName)
                .setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY)
                .setMinimumLatency(45 * 1000L)
                .setOverrideDeadline(3 * 60 * 1000L);
            scheduler.schedule(builder.build());
        } catch (Exception ignored) {
        }
    }

    @Override
    public boolean onStartJob(final JobParameters params) {
        new Thread(() -> {
            try {
                checkAndNotify();
            } catch (Exception ignored) {
            } finally {
                jobFinished(params, false);
            }
        }).start();
        return true;
    }

    @Override
    public boolean onStopJob(JobParameters params) {
        return true;
    }

    private String normalizeClass(String raw) {
        if (raw == null) return "";
        return raw.replaceFirst("(?i)^class\\s+", "").replaceAll("\\s+", " ").trim().toUpperCase(Locale.ROOT);
    }

    private String httpGet(String urlStr) {
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(6000);
            conn.setReadTimeout(6000);
            conn.setUseCaches(false);
            int code = conn.getResponseCode();
            if (code < 200 || code >= 300) return null;
            StringBuilder sb = new StringBuilder();
            try (BufferedReader reader = new BufferedReader(new InputStreamReader(conn.getInputStream(), "UTF-8"))) {
                String line;
                while ((line = reader.readLine()) != null) {
                    sb.append(line);
                }
            }
            return sb.toString();
        } catch (Exception e) {
            return null;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private void checkAndNotify() {
        SharedPreferences prefs = getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
        String actorId = prefs.getString("actorId", "");
        if (actorId == null || actorId.trim().isEmpty()) return;

        String actorName = prefs.getString("actorName", "");
        String role = prefs.getString("role", "student");
        String className = prefs.getString("className", "");
        String assignedJson = prefs.getString("assignedClassesJson", "[]");
        boolean isPrincipal = "principal".equalsIgnoreCase(role);
        boolean isStaff = isPrincipal || "usthad".equalsIgnoreCase(role);

        ArrayList<String> assignedClasses = new ArrayList<>();
        try {
            JSONArray arr = new JSONArray(assignedJson);
            for (int i = 0; i < arr.length(); i++) {
                String norm = normalizeClass(arr.optString(i, ""));
                if (!norm.isEmpty()) assignedClasses.add(norm);
            }
        } catch (Exception ignored) {
        }
        String normMyClass = normalizeClass(className);

        String body = null;
        for (String base : API_BASES) {
            try {
                String q = base + "/api/campus/state?actorId=" + URLEncoder.encode(actorId, "UTF-8")
                    + "&className=" + URLEncoder.encode(className, "UTF-8")
                    + "&isStaff=" + (isStaff ? "true" : "false");
                body = httpGet(q);
                if (body != null && body.startsWith("{")) break;
            } catch (Exception ignored) {
            }
        }
        if (body == null) return;

        Set<String> seen = new HashSet<String>(prefs.getStringSet("seenNotifIds", new HashSet<String>()));
        boolean seenChanged = false;
        long nowMs = System.currentTimeMillis();
        long lastActiveMs = prefs.getLong("lastActiveMs", 0L);
        long cutoffMs = lastActiveMs > 0L ? Math.max(nowMs - (12L * 60L * 60L * 1000L), lastActiveMs - 30_000L) : (nowMs - (12L * 60L * 60L * 1000L));
        ArrayList<String> newTitles = new ArrayList<>();
        ArrayList<String> newMessages = new ArrayList<>();
        ArrayList<Long> newTimestamps = new ArrayList<>();
        String latestTargetHref = "#notices";

        try {
            JSONObject root = new JSONObject(body);
            JSONArray notifs = root.optJSONArray("notifications");
            if (notifs == null) return;

            for (int i = notifs.length() - 1; i >= 0; i--) {
                JSONObject n = notifs.optJSONObject(i);
                if (n == null) continue;
                String id = n.optString("id", "");
                if (id.isEmpty() || seen.contains(id)) continue;

                long createdAtMs = n.optLong("createdAtMs", nowMs);
                if (createdAtMs < cutoffMs) {
                    seen.add(id);
                    seenChanged = true;
                    continue;
                }

                if (isTargeted(n, actorId, actorName, isStaff, isPrincipal, normMyClass, assignedClasses)) {
                    seen.add(id);
                    seenChanged = true;
                    String t = n.optString("title", "ICS Academy");
                    String m = n.optString("message", "");
                    long clampedTs = (createdAtMs > 1_500_000_000_000L) ? Math.min(createdAtMs, nowMs) : nowMs;
                    newTitles.add(t);
                    newMessages.add(m);
                    newTimestamps.add(clampedTs);
                    String safeHref = MainActivity.sanitizeTargetHref(n.optString("href", ""));
                    if (safeHref.isEmpty()) {
                        String nType = n.optString("type", "notice");
                        if ("chat".equals(nType) || "call".equals(nType)) safeHref = "#campus-chat";
                        else if ("attendance".equals(nType)) safeHref = "#attendance";
                        else if ("leave".equals(nType)) safeHref = "#leave";
                        else if ("exam".equals(nType) || "marks".equals(nType)) safeHref = "#academic-hub";
                        else safeHref = "#notices";
                    }
                    latestTargetHref = safeHref;
                }
            }
        } catch (Exception ignored) {
        }

        if (seenChanged) {
            // Cap stored seen IDs to last 150
            if (seen.size() > 150) {
                ArrayList<String> trimmed = new ArrayList<>(seen);
                seen = new HashSet<>(trimmed.subList(trimmed.size() - 120, trimmed.size()));
            }
            prefs.edit().putStringSet("seenNotifIds", seen).apply();
        }

        if (!newTitles.isEmpty()) {
            postNativeBackgroundNotification(newTitles, newMessages, newTimestamps, latestTargetHref);
        }
    }

    private boolean isTargeted(
        JSONObject n,
        String myActorId,
        String myActorName,
        boolean isStaff,
        boolean isPrincipal,
        String normMyClass,
        ArrayList<String> normAssigned
    ) {
        String senderId = n.optString("actorId", "");
        String senderName = n.optString("actorName", "");
        if (!senderId.isEmpty() && senderId.equals(myActorId)) return false;
        if (senderId.isEmpty() && !senderName.isEmpty() && !myActorName.isEmpty()
            && senderName.trim().equalsIgnoreCase(myActorName.trim())) return false;

        String targetRecipientId = n.optString("targetRecipientId", "");
        if (!targetRecipientId.isEmpty()) return targetRecipientId.equals(myActorId);

        if (n.optBoolean("targetStaffOnly", false)) return isStaff;

        String type = n.optString("type", "notice");
        String normTargetClass = normalizeClass(n.optString("targetClass", ""));
        ArrayList<String> normTargetClasses = new ArrayList<>();
        JSONArray tcArr = n.optJSONArray("targetClasses");
        if (tcArr != null) {
            for (int i = 0; i < tcArr.length(); i++) {
                String c = normalizeClass(tcArr.optString(i, ""));
                if (!c.isEmpty()) normTargetClasses.add(c);
            }
        }

        if ("chat".equals(type)) {
            if (!normTargetClass.isEmpty() && !"ALL".equals(normTargetClass)) {
                if (!isStaff) return normMyClass.equals(normTargetClass);
                return normMyClass.equals(normTargetClass) || normAssigned.contains(normTargetClass);
            }
            return false;
        }

        if (!isStaff) {
            String targetStudentId = n.optString("targetStudentId", "");
            if (!targetStudentId.isEmpty() && !targetStudentId.equals(myActorId)) return false;
            if ("attendance".equals(type) || "leave".equals(type)) {
                return !targetStudentId.isEmpty() && targetStudentId.equals(myActorId);
            }
            if (!normTargetClasses.isEmpty() && !normTargetClasses.contains("ALL")) {
                if (!normMyClass.isEmpty() && !normTargetClasses.contains(normMyClass)) return false;
            }
            if (!normTargetClass.isEmpty() && !"ALL".equals(normTargetClass)) {
                if (!normMyClass.isEmpty() && !normMyClass.equals(normTargetClass)) return false;
            }
            return true;
        }

        if (!isPrincipal) {
            if (!normTargetClasses.isEmpty() && !normTargetClasses.contains("ALL")) {
                boolean matchAny = (!normMyClass.isEmpty() && normTargetClasses.contains(normMyClass));
                if (!matchAny) {
                    for (String a : normAssigned) {
                        if (normTargetClasses.contains(a)) { matchAny = true; break; }
                    }
                }
                if (!matchAny) return false;
            }
            if (!normTargetClass.isEmpty() && !"ALL".equals(normTargetClass)) {
                if (!normMyClass.equals(normTargetClass) && !normAssigned.contains(normTargetClass)) return false;
            }
        }
        return true;
    }

    private static String formatCompactRelativeAge(long eventMs, long nowMs) {
        long diffMs = nowMs - eventMs;
        if (diffMs < 60_000L) return "";
        long mins = diffMs / 60_000L;
        if (mins < 60L) return mins + "m";
        long hrs = mins / 60L;
        if (hrs < 24L) return hrs + "h";
        long days = hrs / 24L;
        return days + "d";
    }

    private void postNativeBackgroundNotification(
        ArrayList<String> titles,
        ArrayList<String> messages,
        ArrayList<Long> timestamps,
        String targetHref
    ) {
        try {
            NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "ICS Academy Announcements & Attendance",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.enableVibration(true);
                manager.createNotificationChannel(channel);
            }

            String safeHref = MainActivity.sanitizeTargetHref(targetHref);
            if (safeHref.isEmpty()) safeHref = "#notices";
            Intent intent = new Intent(this, MainActivity.class);
            intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            intent.putExtra(MainActivity.EXTRA_TARGET_HREF, safeHref);
            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pendingIntent = PendingIntent.getActivity(this, BG_NOTIFICATION_ID, intent, flags);

            int count = titles.size();
            long nowMs = System.currentTimeMillis();
            long latestEventTs = 0L;
            if (timestamps != null) {
                for (int i = 0; i < timestamps.size(); i++) {
                    long ts = timestamps.get(i);
                    if (ts > 1_500_000_000_000L && ts <= nowMs && ts > latestEventTs) {
                        latestEventTs = ts;
                    }
                }
            }
            if (latestEventTs <= 0L) latestEventTs = nowMs;

            String firstCleanTitle = MainActivity.cleanNotificationTitle(titles.get(0));
            String lastCleanTitle = MainActivity.cleanNotificationTitle(titles.get(count - 1));
            String headerTitle = count == 1 ? firstCleanTitle : ("ICS Academy • " + count + " New Updates");
            String latestMsg = messages.get(count - 1);
            String preview = count == 1 ? latestMsg : (lastCleanTitle + ": " + latestMsg);

            if (count == 1 && safeHref.startsWith("#campus-chat")) {
                CampusFirebaseMessagingService.postWhatsAppChatNotification(
                    this,
                    firstCleanTitle,
                    latestMsg,
                    safeHref,
                    "",
                    "",
                    "",
                    "",
                    "",
                    latestEventTs
                );
                return;
            }

            NotificationCompat.InboxStyle inbox = new NotificationCompat.InboxStyle().setBigContentTitle(headerTitle);
            int start = Math.max(0, count - 8);
            for (int i = start; i < count; i++) {
                String cleanItemTitle = MainActivity.cleanNotificationTitle(titles.get(i));
                long itemTs = (timestamps != null && i < timestamps.size()) ? timestamps.get(i) : latestEventTs;
                String ageHint = count > 1 ? formatCompactRelativeAge(itemTs, nowMs) : "";
                String baseLine = messages.get(i).isEmpty() ? cleanItemTitle : (cleanItemTitle + ": " + messages.get(i));
                inbox.addLine(ageHint.isEmpty() ? baseLine : (baseLine + " · " + ageHint));
            }

            Bitmap icsLogoBmp = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
            NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_ics)
                .setLargeIcon(icsLogoBmp)
                .setColor(Color.parseColor("#009245"))
                .setContentTitle(headerTitle)
                .setContentText(preview)
                .setStyle(inbox)
                .setGroup(CampusFirebaseMessagingService.ICS_NOTIF_GROUP_KEY)
                .setWhen(latestEventTs)
                .setShowWhen(true)
                .setNumber(count)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setAutoCancel(true)
                .setContentIntent(pendingIntent);

            manager.notify(BG_NOTIFICATION_ID, builder.build());
        } catch (Exception ignored) {
        }
    }
}
