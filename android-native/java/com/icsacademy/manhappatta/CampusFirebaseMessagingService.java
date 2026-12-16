package com.icsacademy.manhappatta;

import android.app.ActivityOptions;
import android.app.Notification;
import android.app.NotificationChannel;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Canvas;
import android.graphics.Color;
import android.graphics.Paint;
import android.graphics.PorterDuff;
import android.graphics.PorterDuffXfermode;
import android.graphics.Rect;
import android.graphics.RectF;
import android.media.AudioAttributes;
import android.media.RingtoneManager;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.os.Handler;
import android.os.Looper;
import android.os.PowerManager;
import android.provider.Settings;
import android.util.Base64;

import androidx.annotation.NonNull;
import androidx.core.app.NotificationCompat;
import androidx.core.app.Person;
import androidx.core.content.ContextCompat;
import androidx.core.graphics.drawable.IconCompat;

import com.google.firebase.messaging.FirebaseMessaging;
import com.google.firebase.messaging.FirebaseMessagingService;
import com.google.firebase.messaging.RemoteMessage;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.FileOutputStream;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.HttpURLConnection;
import java.net.URL;
import java.net.URLDecoder;
import java.net.URLEncoder;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.Iterator;
import java.util.Locale;
import java.util.Map;
import java.util.Set;

public class CampusFirebaseMessagingService extends FirebaseMessagingService {
    public static final String ICS_NOTIF_GROUP_KEY = "com.icsacademy.manhappatta.UPDATES";
    private static final String CHANNEL_ID = "ics_academy_updates";
    private static final String CALL_CHANNEL_ID = "ics_academy_calls";
    private static final String LEGACY_ALARM_CHANNEL_ID = "ics_academy_class_alarms";
    private static final String ALARM_CHANNEL_ID = "ics_academy_class_alarms_v2";
    private static final String ALARM_OVERLAY_CHANNEL_ID = "ics_academy_alarm_active_v1";
    private static final int SUMMARY_NOTIFY_ID = 44000;
    private static final String PREF_UNREAD_CHATS = "unreadChatsJson_v1";
    private static final String FIRESTORE_PROJECT_ID = "__ICS_FIRESTORE_PROJECT_ID__";
    private static final String FIRESTORE_DB_ID = "__ICS_FIRESTORE_DB_ID__";
    private static final String FIRESTORE_API_KEY = "__ICS_FIRESTORE_API_KEY__";
    private static final String RTDB_BASE_URL = "https://ics-academy-push-default-rtdb.asia-southeast1.firebasedatabase.app";
    private static final String[] API_BASES = new String[] {
        "https://ics-academy-manhappatta.vercel.app",
        "https://ais-pre-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app",
        "https://ais-dev-rhfqjrwneaewkmnanoof2j-896319436298.asia-east1.run.app"
    };

    public static int computeCallNotifyId(String callId) {
        if (callId == null || callId.trim().isEmpty()) return 55001;
        return 50000 + (Math.abs(callId.trim().hashCode()) % 40000);
    }

    public static int computeAlarmNotifyId(String notifId) {
        if (notifId == null || notifId.trim().isEmpty()) return 65001;
        return 60000 + (Math.abs(notifId.trim().hashCode()) % 30000);
    }

    private static int computeChatNotifyId(String roomKey) {
        if (roomKey == null || roomKey.trim().isEmpty()) return 31001;
        return 30000 + (Math.abs(roomKey.trim().hashCode()) % 12000);
    }

    private static String extractRoomFromHref(String href) {
        if (href == null || href.isEmpty()) return "";
        int idx = href.indexOf("room=");
        if (idx < 0) return "";
        String part = href.substring(idx + 5);
        int amp = part.indexOf('&');
        if (amp >= 0) part = part.substring(0, amp);
        try {
            return URLDecoder.decode(part, "UTF-8").trim();
        } catch (Exception ignored) {
            return part.trim();
        }
    }

    public static synchronized void clearPendingNotifications(Context context) {
        if (context == null) return;
        try {
            SharedPreferences prefs = context.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            String raw = prefs.getString(PREF_UNREAD_CHATS, "");
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager != null) {
                if (raw != null && !raw.isEmpty()) {
                    try {
                        JSONObject root = new JSONObject(raw);
                        Iterator<String> keys = root.keys();
                        while (keys.hasNext()) {
                            String k = keys.next();
                            JSONObject roomObj = root.optJSONObject(k);
                            if (roomObj != null) {
                                int nid = roomObj.optInt("notifyId", computeChatNotifyId(k));
                                manager.cancel(nid);
                            }
                        }
                    } catch (Exception ignored) {
                    }
                }
                manager.cancel(SUMMARY_NOTIFY_ID);
            }
            prefs.edit().remove(PREF_UNREAD_CHATS).apply();
        } catch (Exception ignored) {
        }
    }

    private static volatile Bitmap cachedCircularIcsLogo = null;
    private static final long AVATAR_CACHE_TTL_MS = 24L * 60L * 60L * 1000L;

    private static String canonicalizeProfileActorId(String rawId) {
        if (rawId == null) return "";
        String clean = rawId.trim();
        if (clean.isEmpty()) return "";
        if ("principal-01".equalsIgnoreCase(clean) || "principal-1".equalsIgnoreCase(clean)) return "usthad-07";
        String lower = clean.toLowerCase(Locale.US);
        if (lower.startsWith("usthad-") && lower.length() >= 9) {
            char c7 = lower.charAt(7);
            char c8 = lower.charAt(8);
            if (c7 >= '0' && c7 <= '9' && c8 >= '0' && c8 <= '9') {
                return lower.substring(0, 9);
            }
        }
        return clean;
    }

    private static Bitmap cropToCircularBitmap(Bitmap src, int sizePx, boolean topWeighted) {
        if (src == null || src.getWidth() <= 0 || src.getHeight() <= 0) return null;
        try {
            int w = src.getWidth();
            int h = src.getHeight();
            int cropSize = Math.min(w, h);
            int left = Math.max(0, (w - cropSize) / 2);
            int top = topWeighted ? Math.max(0, (h - cropSize) / 4) : Math.max(0, (h - cropSize) / 2);
            if (top + cropSize > h) top = Math.max(0, h - cropSize);

            Bitmap out = Bitmap.createBitmap(sizePx, sizePx, Bitmap.Config.ARGB_8888);
            Canvas canvas = new Canvas(out);
            Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            float r = sizePx / 2.0f;
            canvas.drawCircle(r, r, r, paint);
            paint.setXfermode(new PorterDuffXfermode(PorterDuff.Mode.SRC_IN));
            Rect srcRect = new Rect(left, top, left + cropSize, top + cropSize);
            RectF dstRect = new RectF(0, 0, sizePx, sizePx);
            canvas.drawBitmap(src, srcRect, dstRect, paint);
            return out;
        } catch (Exception ignored) {
            return null;
        }
    }

    private static Bitmap buildCircularIcsLogoBitmap(Context context) {
        if (cachedCircularIcsLogo != null && !cachedCircularIcsLogo.isRecycled()) {
            return cachedCircularIcsLogo;
        }
        try {
            Bitmap raw = BitmapFactory.decodeResource(context.getResources(), R.drawable.ics_notif_logo);
            if (raw == null) return null;
            int sz = 192;
            Bitmap square = Bitmap.createBitmap(sz, sz, Bitmap.Config.ARGB_8888);
            Canvas sc = new Canvas(square);
            sc.drawColor(Color.WHITE);
            int pad = (int) (sz * 0.14f);
            Paint p = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG);
            sc.drawBitmap(raw, null, new Rect(pad, pad, sz - pad, sz - pad), p);
            Bitmap circ = cropToCircularBitmap(square, sz, false);
            if (circ != null) {
                cachedCircularIcsLogo = circ;
                return circ;
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static byte[] readLimitedStream(InputStream is, int maxBytes) {
        if (is == null) return null;
        try {
            ByteArrayOutputStream baos = new ByteArrayOutputStream();
            byte[] buf = new byte[8192];
            int total = 0;
            int n;
            while ((n = is.read(buf)) > 0) {
                total += n;
                if (total > maxBytes) return null;
                baos.write(buf, 0, n);
            }
            return baos.toByteArray();
        } catch (Exception ignored) {
            return null;
        }
    }

    private static Bitmap downloadBitmapFromUrl(String urlStr) {
        if (urlStr == null || (!urlStr.startsWith("https://") && !urlStr.startsWith("http://"))) return null;
        HttpURLConnection conn = null;
        try {
            URL url = new URL(urlStr);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(2200);
            conn.setReadTimeout(2500);
            conn.setInstanceFollowRedirects(true);
            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                try (InputStream is = conn.getInputStream()) {
                    byte[] bytes = readLimitedStream(is, 1_500_000);
                    if (bytes != null && bytes.length > 32) {
                        return BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                    }
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return null;
    }

    private static Bitmap decodeBitmapFromAvatarString(Context context, String avatarUrl) {
        if (avatarUrl == null) return null;
        String clean = avatarUrl.trim();
        if (clean.isEmpty()) return null;
        try {
            if (clean.startsWith("data:image/")) {
                int commaIdx = clean.indexOf(',');
                if (commaIdx > 0 && commaIdx < clean.length() - 16) {
                    byte[] decoded = Base64.decode(clean.substring(commaIdx + 1), Base64.DEFAULT);
                    if (decoded != null && decoded.length > 32) {
                        return BitmapFactory.decodeByteArray(decoded, 0, decoded.length);
                    }
                }
                return null;
            }
            if (clean.startsWith("/")) {
                // First try bundled Capacitor local asset (0ms, works offline)
                String assetPath = "public" + clean;
                try (InputStream is = context.getAssets().open(assetPath)) {
                    byte[] bytes = readLimitedStream(is, 1_500_000);
                    if (bytes != null && bytes.length > 32) {
                        Bitmap bmp = BitmapFactory.decodeByteArray(bytes, 0, bytes.length);
                        if (bmp != null) return bmp;
                    }
                } catch (Exception ignored) {
                }
                return downloadBitmapFromUrl(API_BASES[0] + clean);
            }
            if (clean.startsWith("https://")) {
                return downloadBitmapFromUrl(clean);
            }
        } catch (Exception ignored) {
        }
        return null;
    }

    private static String fetchRtdbAvatarUrl(String canonicalActorId) {
        if (canonicalActorId == null || canonicalActorId.isEmpty()) return "";
        HttpURLConnection conn = null;
        try {
            String safeKey = canonicalActorId.trim().replaceAll("[^a-zA-Z0-9_-]", "_");
            String docUrl = RTDB_BASE_URL + "/campusChatProfiles/" + URLEncoder.encode(safeKey, "UTF-8") + "/avatarUrl.json";
            URL url = new URL(docUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("GET");
            conn.setConnectTimeout(1200);
            conn.setReadTimeout(1200);
            int code = conn.getResponseCode();
            if (code >= 200 && code < 300) {
                try (InputStream is = conn.getInputStream()) {
                    byte[] bytes = readLimitedStream(is, 600_000);
                    if (bytes != null && bytes.length > 4) {
                        String raw = new String(bytes, StandardCharsets.UTF_8).trim();
                        if (!"null".equals(raw) && raw.length() > 4) {
                            if (raw.startsWith("\"") && raw.endsWith("\"")) {
                                raw = new JSONObject("{\"v\":" + raw + "}").optString("v", "").trim();
                            }
                            if (!raw.isEmpty()) return raw;
                        }
                    }
                }
            }
        } catch (Exception ignored) {
        } finally {
            if (conn != null) conn.disconnect();
        }
        return "";
    }

    public static Bitmap resolvePersonCircularAvatarBitmap(
        Context context,
        String rawSenderId,
        String rawSenderAvatarUrl
    ) {
        String canonicalId = canonicalizeProfileActorId(rawSenderId);
        File cacheFile = null;
        if (!canonicalId.isEmpty()) {
            try {
                File dir = new File(context.getCacheDir(), "ics_avatars");
                if (!dir.exists()) dir.mkdirs();
                String safeKey = canonicalId.replaceAll("[^a-zA-Z0-9_-]", "_");
                cacheFile = new File(dir, safeKey + ".png");
                if (cacheFile.exists() && (System.currentTimeMillis() - cacheFile.lastModified()) < AVATAR_CACHE_TTL_MS) {
                    Bitmap cached = BitmapFactory.decodeFile(cacheFile.getAbsolutePath());
                    if (cached != null) return cached;
                }
            } catch (Exception ignored) {
            }
        }

        Bitmap rawPhoto = null;
        if (rawSenderAvatarUrl != null && rawSenderAvatarUrl.trim().startsWith("/images/")) {
            rawPhoto = decodeBitmapFromAvatarString(context, rawSenderAvatarUrl.trim());
        }

        if (rawPhoto == null && !canonicalId.isEmpty()) {
            String rtdbAvatar = fetchRtdbAvatarUrl(canonicalId);
            if (!rtdbAvatar.isEmpty()) {
                rawPhoto = decodeBitmapFromAvatarString(context, rtdbAvatar);
            }
        }

        if (rawPhoto == null && rawSenderAvatarUrl != null && !rawSenderAvatarUrl.trim().isEmpty()) {
            rawPhoto = decodeBitmapFromAvatarString(context, rawSenderAvatarUrl.trim());
        }

        if (rawPhoto != null) {
            Bitmap circular = cropToCircularBitmap(rawPhoto, 192, true);
            if (circular != null) {
                if (cacheFile != null) {
                    try (FileOutputStream fos = new FileOutputStream(cacheFile)) {
                        circular.compress(Bitmap.CompressFormat.PNG, 95, fos);
                    } catch (Exception ignored) {
                    }
                }
                return circular;
            }
        }

        if (cacheFile != null && cacheFile.exists()) {
            try {
                Bitmap stale = BitmapFactory.decodeFile(cacheFile.getAbsolutePath());
                if (stale != null) return stale;
            } catch (Exception ignored) {
            }
        }
        return null;
    }

    private static Bitmap resolveChatAvatarBitmap(
        Context context,
        boolean isGroup,
        String rawSenderId,
        String rawSenderAvatarUrl
    ) {
        // Group chats always show our crisp circular white-backed full-color ICS Academy logo (never letter initials)
        if (isGroup) {
            return buildCircularIcsLogoBitmap(context);
        }
        Bitmap personBmp = resolvePersonCircularAvatarBitmap(context, rawSenderId, rawSenderAvatarUrl);
        if (personBmp != null) return personBmp;
        // Final fallback: white-backed full-color ICS Academy logo circle (NEVER "M" letter circle)
        return buildCircularIcsLogoBitmap(context);
    }

    private static long resolveSafeEventTimestamp(long rawTs, long nowMs) {
        if (rawTs > 1_500_000_000_000L) {
            return Math.min(rawTs, nowMs);
        }
        return nowMs;
    }

    public static synchronized void postWhatsAppChatNotification(
        Context context,
        String rawTitle,
        String rawBody,
        String safeHref,
        String rawRoomId,
        String rawSenderName,
        String notifId,
        String rawSenderId,
        String rawSenderAvatarUrl
    ) {
        postWhatsAppChatNotification(
            context,
            rawTitle,
            rawBody,
            safeHref,
            rawRoomId,
            rawSenderName,
            notifId,
            rawSenderId,
            rawSenderAvatarUrl,
            0L
        );
    }

    public static synchronized void postWhatsAppChatNotification(
        Context context,
        String rawTitle,
        String rawBody,
        String safeHref,
        String rawRoomId,
        String rawSenderName,
        String notifId,
        String rawSenderId,
        String rawSenderAvatarUrl,
        long rawEventTimestampMs
    ) {
        if (context == null) return;
        try {
            NotificationManager manager = (NotificationManager) context.getSystemService(Context.NOTIFICATION_SERVICE);
            if (manager == null) return;

            if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                NotificationChannel channel = new NotificationChannel(
                    CHANNEL_ID,
                    "ICS Academy Messages & Updates",
                    NotificationManager.IMPORTANCE_HIGH
                );
                channel.enableVibration(true);
                manager.createNotificationChannel(channel);
            }

            String cleanTitle = MainActivity.cleanNotificationTitle(rawTitle);
            String cleanBody = rawBody != null ? rawBody.trim() : "";
            String cleanSenderHint = rawSenderName != null ? rawSenderName.trim() : "";
            String roomId = (rawRoomId != null && !rawRoomId.trim().isEmpty())
                ? rawRoomId.trim()
                : extractRoomFromHref(safeHref);

            boolean isGroup = false;
            String conversationTitle = cleanTitle;
            String senderDisplay = cleanSenderHint.isEmpty() ? cleanTitle : cleanSenderHint;
            String messageText = cleanBody;

            int bulletIdx = cleanTitle.indexOf(" • ");
            if (bulletIdx > 0) {
                String leftPart = cleanTitle.substring(0, bulletIdx).trim();
                String rightPart = cleanTitle.substring(bulletIdx + 3).trim();
                if (rightPart.endsWith(" Group") || "Staff Room".equalsIgnoreCase(rightPart)) {
                    isGroup = true;
                    senderDisplay = leftPart;
                    conversationTitle = rightPart;
                }
            } else if (
                roomId.startsWith("batch_group__")
                || roomId.startsWith("staff_group__")
                || cleanTitle.endsWith(" Group")
                || "Staff Room".equalsIgnoreCase(cleanTitle)
            ) {
                isGroup = true;
                conversationTitle = cleanTitle;
                int colonIdx = cleanBody.indexOf(": ");
                if (colonIdx > 0 && colonIdx < 60) {
                    senderDisplay = cleanBody.substring(0, colonIdx).trim();
                    messageText = cleanBody.substring(colonIdx + 2).trim();
                }
            }

            if (conversationTitle.isEmpty()) conversationTitle = "ICS Academy";
            if (senderDisplay.isEmpty()) senderDisplay = conversationTitle;
            if (messageText.isEmpty()) messageText = "New message";

            SharedPreferences prefs = context.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            String resolvedSenderId = (rawSenderId != null) ? rawSenderId.trim() : "";
            if (resolvedSenderId.isEmpty() && !isGroup && roomId.startsWith("direct__")) {
                String[] parts = roomId.split("__");
                String myId = prefs.getString("actorId", "");
                if (myId != null) myId = myId.trim();
                if (parts.length >= 3) {
                    resolvedSenderId = parts[1].equals(myId) ? parts[2] : parts[1];
                }
            }

            String roomKey = !roomId.isEmpty()
                ? roomId
                : ("conv_" + conversationTitle.toLowerCase(Locale.US));
            int roomNotifyId = computeChatNotifyId(roomKey);
            long nowMs = System.currentTimeMillis();
            long eventTs = resolveSafeEventTimestamp(rawEventTimestampMs, nowMs);

            JSONObject allRooms;
            try {
                String saved = prefs.getString(PREF_UNREAD_CHATS, "");
                allRooms = (saved != null && !saved.isEmpty()) ? new JSONObject(saved) : new JSONObject();
            } catch (Exception ignored) {
                allRooms = new JSONObject();
            }

            JSONObject roomObj = allRooms.optJSONObject(roomKey);
            if (roomObj == null) {
                roomObj = new JSONObject();
            }
            long prevUpdatedAt = roomObj.optLong("updatedAt", 0L);
            roomObj.put("title", conversationTitle);
            roomObj.put("isGroup", isGroup);
            roomObj.put("href", (safeHref != null && !safeHref.isEmpty()) ? safeHref : "#campus-chat");
            roomObj.put("notifyId", roomNotifyId);
            roomObj.put("updatedAt", Math.max(prevUpdatedAt, eventTs));
            if (!resolvedSenderId.isEmpty()) {
                roomObj.put("senderId", resolvedSenderId);
            }
            if (rawSenderAvatarUrl != null && !rawSenderAvatarUrl.trim().isEmpty()) {
                roomObj.put("senderAvatarUrl", rawSenderAvatarUrl.trim());
            }

            JSONArray msgArr = roomObj.optJSONArray("messages");
            if (msgArr == null) msgArr = new JSONArray();

            boolean duplicateMsg = false;
            if (notifId != null && !notifId.trim().isEmpty() && msgArr.length() > 0) {
                JSONObject lastObj = msgArr.optJSONObject(msgArr.length() - 1);
                if (lastObj != null && notifId.trim().equals(lastObj.optString("nid", ""))) {
                    duplicateMsg = true;
                }
            }
            if (!duplicateMsg) {
                JSONObject entry = new JSONObject();
                entry.put("sender", senderDisplay);
                entry.put("text", messageText);
                entry.put("ts", eventTs);
                entry.put("nid", notifId != null ? notifId.trim() : "");
                msgArr.put(entry);
                while (msgArr.length() > 6) {
                    JSONArray trimmed = new JSONArray();
                    for (int i = 1; i < msgArr.length(); i++) {
                        trimmed.put(msgArr.get(i));
                    }
                    msgArr = trimmed;
                }
            }
            roomObj.put("messages", msgArr);
            allRooms.put(roomKey, roomObj);

            // Cap stored rooms to 8 most recent
            if (allRooms.length() > 8) {
                ArrayList<String> keysList = new ArrayList<>();
                Iterator<String> it = allRooms.keys();
                while (it.hasNext()) keysList.add(it.next());
                final JSONObject ref = allRooms;
                Collections.sort(keysList, (a, b) -> {
                    long ta = ref.optJSONObject(a) != null ? ref.optJSONObject(a).optLong("updatedAt", 0L) : 0L;
                    long tb = ref.optJSONObject(b) != null ? ref.optJSONObject(b).optLong("updatedAt", 0L) : 0L;
                    return Long.compare(tb, ta);
                });
                JSONObject pruned = new JSONObject();
                for (int i = 0; i < Math.min(8, keysList.size()); i++) {
                    String k = keysList.get(i);
                    pruned.put(k, allRooms.get(k));
                }
                allRooms = pruned;
            }
            prefs.edit().putString(PREF_UNREAD_CHATS, allRooms.toString()).apply();

            int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;

            Intent convIntent = new Intent(context, MainActivity.class);
            convIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            convIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, (safeHref != null && !safeHref.isEmpty()) ? safeHref : "#campus-chat");
            PendingIntent convPendingIntent = PendingIntent.getActivity(context, roomNotifyId, convIntent, flags);

            // Resolve real circular profile photo for 1-on-1 chats, or crisp white-backed ICS Academy logo for groups/fallback (ZERO "M" letter avatar)
            String avatarLookupSenderId = !resolvedSenderId.isEmpty() ? resolvedSenderId : roomObj.optString("senderId", "");
            String avatarLookupUrl = (rawSenderAvatarUrl != null && !rawSenderAvatarUrl.trim().isEmpty())
                ? rawSenderAvatarUrl.trim()
                : roomObj.optString("senderAvatarUrl", "");
            Bitmap avatarBitmap = resolveChatAvatarBitmap(context, isGroup, avatarLookupSenderId, avatarLookupUrl);
            IconCompat avatarIcon = avatarBitmap != null ? IconCompat.createWithBitmap(avatarBitmap) : null;

            Person mePerson = new Person.Builder().setName("You").build();
            NotificationCompat.MessagingStyle messagingStyle = new NotificationCompat.MessagingStyle(mePerson);
            if (isGroup) {
                messagingStyle.setGroupConversation(true);
                messagingStyle.setConversationTitle(conversationTitle);
            }
            for (int i = 0; i < msgArr.length(); i++) {
                JSONObject m = msgArr.optJSONObject(i);
                if (m == null) continue;
                String mSender = m.optString("sender", senderDisplay);
                String mText = m.optString("text", "");
                long mTs = m.optLong("ts", nowMs);
                Person.Builder senderBuilder = new Person.Builder().setName(mSender);
                if (avatarIcon != null) {
                    senderBuilder.setIcon(avatarIcon);
                }
                messagingStyle.addMessage(mText, mTs, senderBuilder.build());
            }

            String compactBody = isGroup ? (senderDisplay + ": " + messageText) : messageText;
            NotificationCompat.Builder convBuilder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_ics)
                .setColor(Color.parseColor("#009245"))
                .setContentTitle(conversationTitle)
                .setContentText(compactBody)
                .setStyle(messagingStyle)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setGroup(ICS_NOTIF_GROUP_KEY)
                .setWhen(eventTs)
                .setShowWhen(true)
                .setPriority(NotificationCompat.PRIORITY_HIGH)
                .setDefaults(NotificationCompat.DEFAULT_ALL)
                .setAutoCancel(true)
                .setContentIntent(convPendingIntent);

            manager.notify(roomNotifyId, convBuilder.build());

            // Post clean WhatsApp-style Group Summary notification (no duplicate right logo)
            ArrayList<String> sortedKeys = new ArrayList<>();
            Iterator<String> keyIt = allRooms.keys();
            while (keyIt.hasNext()) sortedKeys.add(keyIt.next());
            final JSONObject roomsRef = allRooms;
            Collections.sort(sortedKeys, (a, b) -> {
                long ta = roomsRef.optJSONObject(a) != null ? roomsRef.optJSONObject(a).optLong("updatedAt", 0L) : 0L;
                long tb = roomsRef.optJSONObject(b) != null ? roomsRef.optJSONObject(b).optLong("updatedAt", 0L) : 0L;
                return Long.compare(tb, ta);
            });

            int totalMessages = 0;
            int totalRooms = sortedKeys.size();
            long latestSummaryTs = 0L;
            NotificationCompat.InboxStyle summaryInbox = new NotificationCompat.InboxStyle();
            for (String k : sortedKeys) {
                JSONObject r = allRooms.optJSONObject(k);
                if (r == null) continue;
                long rUpdated = r.optLong("updatedAt", 0L);
                if (rUpdated > latestSummaryTs) latestSummaryTs = rUpdated;
                JSONArray rMsgs = r.optJSONArray("messages");
                int rCount = rMsgs != null ? rMsgs.length() : 0;
                totalMessages += Math.max(1, rCount);
                JSONObject lastM = (rMsgs != null && rCount > 0) ? rMsgs.optJSONObject(rCount - 1) : null;
                String rTitle = r.optString("title", "ICS Academy");
                boolean rIsGroup = r.optBoolean("isGroup", false);
                String lastText = lastM != null ? lastM.optString("text", "") : "";
                String lastSender = lastM != null ? lastM.optString("sender", rTitle) : rTitle;
                String line = rIsGroup
                    ? (rTitle + "  " + lastSender + ": " + lastText)
                    : (rTitle + "  " + lastText);
                summaryInbox.addLine(line);
            }
            if (latestSummaryTs <= 1_500_000_000_000L) {
                latestSummaryTs = eventTs;
            }

            String summaryTitle = totalRooms <= 1
                ? conversationTitle
                : (totalMessages + " messages from " + totalRooms + " chats");
            String summaryText = totalMessages <= 1
                ? compactBody
                : (totalMessages + " new messages");
            summaryInbox.setBigContentTitle(summaryTitle);

            Intent summaryIntent = new Intent(context, MainActivity.class);
            summaryIntent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            summaryIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, (safeHref != null && !safeHref.isEmpty()) ? safeHref : "#campus-chat");
            PendingIntent summaryPendingIntent = PendingIntent.getActivity(context, SUMMARY_NOTIFY_ID, summaryIntent, flags);

            Bitmap icsSummaryLogoBmp = BitmapFactory.decodeResource(context.getResources(), R.mipmap.ic_launcher);
            NotificationCompat.Builder summaryBuilder = new NotificationCompat.Builder(context, CHANNEL_ID)
                .setSmallIcon(R.drawable.ic_stat_ics)
                .setLargeIcon(icsSummaryLogoBmp)
                .setColor(Color.parseColor("#009245"))
                .setContentTitle(summaryTitle)
                .setContentText(summaryText)
                .setStyle(summaryInbox)
                .setCategory(NotificationCompat.CATEGORY_MESSAGE)
                .setGroup(ICS_NOTIF_GROUP_KEY)
                .setGroupSummary(true)
                .setWhen(latestSummaryTs)
                .setShowWhen(true)
                .setOnlyAlertOnce(true)
                .setAutoCancel(true)
                .setContentIntent(summaryPendingIntent);

            manager.notify(SUMMARY_NOTIFY_ID, summaryBuilder.build());
        } catch (Exception ignored) {
        }
    }

    private static String sanitizeActorTopic(String actorId) {
        if (actorId == null) return "";
        String clean = actorId.trim().replaceAll("[^a-zA-Z0-9_-]", "_");
        if (clean.length() > 64) clean = clean.substring(0, 64);
        return clean.isEmpty() ? "" : ("ics_actor_" + clean);
    }

    private static String sanitizeClassTopic(String rawClass) {
        if (rawClass == null) return "";
        String norm = rawClass.replaceFirst("(?i)^class\\s+", "").replaceAll("\\s+", " ").trim().toUpperCase(Locale.ROOT);
        if (norm.isEmpty() || "ALL".equals(norm)) return "";
        String slug = norm.replaceAll("[^A-Z0-9]+", "_").replaceAll("^_+|_+$", "");
        return slug.isEmpty() ? "" : ("ics_class_" + slug);
    }

    private static volatile boolean topicRetryScheduled = false;
    private static volatile int topicRetryAttempts = 0;

    public static void syncTopicsForIdentity(final Context context) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        try {
            SharedPreferences prefs = appCtx.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            String rawActorId = prefs.getString("actorId", "");
            if (rawActorId == null || rawActorId.trim().isEmpty()) return;
            String cleanRawActorId = rawActorId.trim();
            String canonicalActorId = canonicalizeProfileActorId(cleanRawActorId);

            String role = prefs.getString("role", "student");
            String className = prefs.getString("className", "");
            String assignedJson = prefs.getString("assignedClassesJson", "[]");

            final Set<String> desired = new HashSet<String>();
            desired.add("ics_all");

            String canonicalTopic = sanitizeActorTopic(canonicalActorId);
            if (!canonicalTopic.isEmpty()) desired.add(canonicalTopic);
            String rawTopic = sanitizeActorTopic(cleanRawActorId);
            if (!rawTopic.isEmpty()) desired.add(rawTopic);

            boolean isPrincipal = "principal".equalsIgnoreCase(role);
            boolean isStaff = isPrincipal || "usthad".equalsIgnoreCase(role);
            if (isStaff) desired.add("ics_staff");
            if (isPrincipal) desired.add("ics_principal");

            String myClassTopic = sanitizeClassTopic(className);
            if (!myClassTopic.isEmpty()) desired.add(myClassTopic);

            try {
                JSONArray arr = new JSONArray(assignedJson);
                for (int i = 0; i < arr.length(); i++) {
                    String ct = sanitizeClassTopic(arr.optString(i, ""));
                    if (!ct.isEmpty()) desired.add(ct);
                }
            } catch (Exception ignored) {
            }

            Set<String> previous = new HashSet<String>(prefs.getStringSet("subscribedTopics", new HashSet<String>()));
            Set<String> confirmed = new HashSet<String>(prefs.getStringSet("confirmedSubscribedTopics", new HashSet<String>()));
            FirebaseMessaging fm = FirebaseMessaging.getInstance();

            for (String oldTopic : previous) {
                if (!desired.contains(oldTopic)) {
                    final String topicToRemove = oldTopic;
                    fm.unsubscribeFromTopic(topicToRemove).addOnCompleteListener(task -> {
                        if (task.isSuccessful()) {
                            try {
                                SharedPreferences p = appCtx.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
                                Set<String> c = new HashSet<String>(p.getStringSet("confirmedSubscribedTopics", new HashSet<String>()));
                                c.remove(topicToRemove);
                                p.edit().putStringSet("confirmedSubscribedTopics", c).apply();
                            } catch (Exception ignored) {
                            }
                        }
                    });
                }
            }

            for (String topic : desired) {
                final String targetTopic = topic;
                // Always subscribe if not yet confirmed (or always re-affirm personal actor topic)
                if (!confirmed.contains(targetTopic) || targetTopic.startsWith("ics_actor_")) {
                    fm.subscribeToTopic(targetTopic).addOnCompleteListener(task -> {
                        if (task.isSuccessful()) {
                            topicRetryAttempts = 0;
                            try {
                                SharedPreferences p = appCtx.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
                                Set<String> c = new HashSet<String>(p.getStringSet("confirmedSubscribedTopics", new HashSet<String>()));
                                c.add(targetTopic);
                                p.edit().putStringSet("confirmedSubscribedTopics", c).apply();
                            } catch (Exception ignored) {
                            }
                        } else if (!topicRetryScheduled && topicRetryAttempts < 5) {
                            topicRetryScheduled = true;
                            topicRetryAttempts += 1;
                            long delayMs = Math.min(45_000L, 5000L * topicRetryAttempts);
                            new Handler(Looper.getMainLooper()).postDelayed(() -> {
                                topicRetryScheduled = false;
                                syncTopicsForIdentity(appCtx);
                            }, delayMs);
                        }
                    });
                }
            }

            prefs.edit().putStringSet("subscribedTopics", desired).apply();
        } catch (Exception ignored) {
        }
    }

    public static void syncCurrentTokenToServer(final Context context) {
        if (context == null) return;
        final Context appCtx = context.getApplicationContext();
        try {
            FirebaseMessaging.getInstance().getToken().addOnCompleteListener(task -> {
                if (!task.isSuccessful()) return;
                String token = task.getResult();
                if (token == null || token.trim().isEmpty()) return;
                SharedPreferences prefs = appCtx.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
                prefs.edit().putString("fcmToken", token.trim()).apply();
                syncTopicsForIdentity(appCtx);
                registerTokenToServerAsync(appCtx, token.trim());
            });
        } catch (Exception ignored) {
        }
    }

    public static void registerTokenToServerAsync(final Context context, final String token) {
        if (context == null || token == null || token.trim().isEmpty()) return;
        final Context appCtx = context.getApplicationContext();
        new Thread(() -> {
            try {
                SharedPreferences prefs = appCtx.getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
                String actorId = prefs.getString("actorId", "");
                if (actorId == null || actorId.trim().isEmpty()) return;

                String actorName = prefs.getString("actorName", "");
                String role = prefs.getString("role", "student");
                String className = prefs.getString("className", "");
                String assignedJson = prefs.getString("assignedClassesJson", "[]");

                JSONObject body = new JSONObject();
                body.put("token", token.trim());
                body.put("actorId", actorId.trim());
                body.put("actorRole", role != null ? role.trim() : "student");
                body.put("actorName", actorName != null ? actorName.trim() : "");
                body.put("className", className != null ? className.trim() : "");
                try {
                    body.put("assignedClasses", new JSONArray(assignedJson));
                } catch (Exception ignored) {
                    body.put("assignedClasses", new JSONArray());
                }
                body.put("platform", "android-apk");

                byte[] payloadBytes = body.toString().getBytes(StandardCharsets.UTF_8);

                for (String base : API_BASES) {
                    HttpURLConnection conn = null;
                    try {
                        URL url = new URL(base + "/api/push/fcm/register");
                        conn = (HttpURLConnection) url.openConnection();
                        conn.setRequestMethod("POST");
                        conn.setConnectTimeout(6000);
                        conn.setReadTimeout(6000);
                        conn.setDoOutput(true);
                        conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
                        try (OutputStream os = conn.getOutputStream()) {
                            os.write(payloadBytes);
                            os.flush();
                        }
                        int code = conn.getResponseCode();
                        if (code >= 200 && code < 300) {
                            break;
                        }
                    } catch (Exception ignored) {
                    } finally {
                        if (conn != null) conn.disconnect();
                    }
                }
            } catch (Exception ignored) {
            }
        }).start();
    }

    public static void markCallDeclinedSync(final String callId) {
        if (callId == null) return;
        final String cleanCallId = callId.trim().replaceAll("[^a-zA-Z0-9_-]", "_");
        if (!cleanCallId.matches("^[a-zA-Z0-9_-]{4,96}$")) return;

        final String callBase = RTDB_BASE_URL + "/campusChatMeta/__calls/" + cleanCallId;
        long nowMs = System.currentTimeMillis();
        putRtdbJsonSync(callBase + "/status.json", "\"declined\"");
        putRtdbJsonSync(callBase + "/endedAtMs.json", String.valueOf(nowMs));
        putRtdbJsonSync(callBase + "/durationSec.json", "0");
        putRtdbJsonSync(callBase + "/updatedAtMs.json", String.valueOf(nowMs));
    }

    private static boolean putRtdbJsonSync(final String endpointUrl, final String jsonBody) {
        HttpURLConnection conn = null;
        try {
            byte[] payloadBytes = jsonBody.getBytes(StandardCharsets.UTF_8);
            URL url = new URL(endpointUrl);
            conn = (HttpURLConnection) url.openConnection();
            conn.setRequestMethod("PUT");
            conn.setConnectTimeout(4500);
            conn.setReadTimeout(4500);
            conn.setDoOutput(true);
            conn.setRequestProperty("Content-Type", "application/json; charset=UTF-8");
            try (OutputStream os = conn.getOutputStream()) {
                os.write(payloadBytes);
                os.flush();
            }
            int code = conn.getResponseCode();
            return code >= 200 && code < 300;
        } catch (Exception ignored) {
            return false;
        } finally {
            if (conn != null) conn.disconnect();
        }
    }

    private static void acknowledgeChatDeliverySync(final String messageId, final String actorId) {
        if (messageId == null || actorId == null) return;
        final String cleanMsgId = messageId.trim().replaceAll("[^a-zA-Z0-9_-]", "_");
        final String cleanActorId = actorId.trim().replaceAll("[^a-zA-Z0-9_-]", "_");
        if (!cleanMsgId.matches("^[a-zA-Z0-9_-]{4,128}$")) return;
        if (!cleanActorId.matches("^[a-zA-Z0-9_-]{4,64}$")) return;

        final String checkUrl = RTDB_BASE_URL + "/campusChatMessages/" + cleanMsgId + "/createdAtMs.json";
        final String deliveredFlagUrl = RTDB_BASE_URL + "/campusChatMessages/" + cleanMsgId + "/deliveredToMap/" + cleanActorId + ".json";
        final String deliveredAtUrl = RTDB_BASE_URL + "/campusChatMessages/" + cleanMsgId + "/deliveredAtMap/" + cleanActorId + ".json";

        // Wait briefly if FCM push beat the sender's RTDB write so we never create a partial orphan node
        boolean messageExists = false;
        for (int attempt = 0; attempt < 5; attempt++) {
            HttpURLConnection conn = null;
            try {
                URL url = new URL(checkUrl);
                conn = (HttpURLConnection) url.openConnection();
                conn.setRequestMethod("GET");
                conn.setConnectTimeout(4000);
                conn.setReadTimeout(4000);
                int code = conn.getResponseCode();
                if (code >= 200 && code < 300) {
                    ByteArrayOutputStream baos = new ByteArrayOutputStream();
                    try (InputStream is = conn.getInputStream()) {
                        byte[] buf = new byte[128];
                        int n;
                        while ((n = is.read(buf)) > 0) {
                            baos.write(buf, 0, n);
                        }
                    }
                    String body = baos.toString("UTF-8").trim();
                    if (!body.isEmpty() && !"null".equals(body)) {
                        messageExists = true;
                        break;
                    }
                }
            } catch (Exception ignored) {
            } finally {
                if (conn != null) conn.disconnect();
            }
            if (attempt < 4) {
                try {
                    Thread.sleep(750L);
                } catch (InterruptedException ignored) {
                }
            }
        }

        if (!messageExists) return;

        long nowMs = System.currentTimeMillis();
        putRtdbJsonSync(deliveredFlagUrl, "true");
        putRtdbJsonSync(deliveredAtUrl, String.valueOf(nowMs));
    }

    private void ensureCallChannel(NotificationManager manager) {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O && manager != null) {
            NotificationChannel channel = new NotificationChannel(
                CALL_CHANNEL_ID,
                "ICS Academy Incoming Calls",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Full-screen phone alerts for incoming voice and video calls");
            channel.enableVibration(true);
            channel.setVibrationPattern(new long[]{0L, 650L, 450L, 650L, 1200L});
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            Uri ringtoneUri = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_RINGTONE);
            if (ringtoneUri != null) {
                AudioAttributes attrs = new AudioAttributes.Builder()
                    .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
                    .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
                    .build();
                channel.setSound(ringtoneUri, attrs);
            }
            manager.createNotificationChannel(channel);
        }
    }

    private void showFullScreenIncomingCall(Map<String, String> data, String fallbackTitle) {
        String callId = data.get("callId");
        if (callId == null) callId = "";
        callId = callId.trim();
        String callType = "video".equalsIgnoreCase(data.get("callType")) ? "video" : "voice";
        String callerId = data.get("senderId");
        callerId = callerId != null ? callerId.trim() : "";
        String callerAvatarUrl = data.get("senderAvatarUrl");
        callerAvatarUrl = callerAvatarUrl != null ? callerAvatarUrl.trim() : "";
        String callerName = data.get("callerName");
        if (callerName == null || callerName.trim().isEmpty()) {
            callerName = (fallbackTitle != null && !fallbackTitle.trim().isEmpty()) ? fallbackTitle.trim() : "ICS Academy";
        } else {
            callerName = callerName.trim();
        }
        String callerSubtitle = data.get("callerSubtitle");
        callerSubtitle = callerSubtitle != null ? callerSubtitle.trim() : "";
        String roomId = data.get("roomId");
        roomId = roomId != null ? roomId.trim() : "";

        int callNotifyId = computeCallNotifyId(callId);
        NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        ensureCallChannel(manager);

        try {
            android.os.PowerManager pm = (android.os.PowerManager) getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                android.os.PowerManager.WakeLock wl = pm.newWakeLock(
                    android.os.PowerManager.FULL_WAKE_LOCK
                        | android.os.PowerManager.ACQUIRE_CAUSES_WAKEUP
                        | android.os.PowerManager.ON_AFTER_RELEASE,
                    "icsacademy:incoming_call_wake"
                );
                wl.acquire(10_000L);
            }
        } catch (Exception ignored) {
        }

        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_UPDATE_CURRENT;

        Intent fullScreenIntent = new Intent(this, IncomingCallActivity.class);
        fullScreenIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_NO_USER_ACTION
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
        );
        fullScreenIntent.putExtra(IncomingCallActivity.EXTRA_CALL_ID, callId);
        fullScreenIntent.putExtra(IncomingCallActivity.EXTRA_CALL_TYPE, callType);
        fullScreenIntent.putExtra(IncomingCallActivity.EXTRA_CALLER_ID, callerId);
        fullScreenIntent.putExtra(IncomingCallActivity.EXTRA_CALLER_NAME, callerName);
        fullScreenIntent.putExtra(IncomingCallActivity.EXTRA_CALLER_SUBTITLE, callerSubtitle);
        fullScreenIntent.putExtra(IncomingCallActivity.EXTRA_CALLER_AVATAR, callerAvatarUrl);
        fullScreenIntent.putExtra(IncomingCallActivity.EXTRA_ROOM_ID, roomId);
        fullScreenIntent.putExtra(IncomingCallActivity.EXTRA_NOTIFY_ID, callNotifyId);
        PendingIntent fullScreenPendingIntent = PendingIntent.getActivity(this, callNotifyId, fullScreenIntent, flags);

        String acceptHref = "#campus-chat";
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
            acceptHref = sb.toString();
        } catch (Exception ignored) {
        }

        Intent acceptIntent = new Intent(this, MainActivity.class);
        acceptIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        acceptIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, acceptHref);
        acceptIntent.putExtra(IncomingCallActivity.EXTRA_CALL_ID, callId);
        acceptIntent.putExtra(IncomingCallActivity.EXTRA_NOTIFY_ID, callNotifyId);
        PendingIntent acceptPendingIntent = PendingIntent.getActivity(this, callNotifyId + 1, acceptIntent, flags);

        Intent declineIntent = new Intent(this, CampusCallActionReceiver.class);
        declineIntent.setAction(CampusCallActionReceiver.ACTION_DECLINE_CALL);
        declineIntent.putExtra(IncomingCallActivity.EXTRA_CALL_ID, callId);
        declineIntent.putExtra(IncomingCallActivity.EXTRA_NOTIFY_ID, callNotifyId);
        PendingIntent declinePendingIntent = PendingIntent.getBroadcast(this, callNotifyId + 2, declineIntent, flags);

        String callDesc = "video".equals(callType)
            ? "Incoming Video Call • ICS Academy"
            : "Incoming Voice Call • ICS Academy";

        Bitmap callerBmp = resolveChatAvatarBitmap(this, false, callerId, callerAvatarUrl);
        Person.Builder callerPersonBuilder = new Person.Builder()
            .setName(callerName)
            .setImportant(true);
        if (callerBmp != null) {
            callerPersonBuilder.setIcon(IconCompat.createWithBitmap(callerBmp));
        }
        Person callerPerson = callerPersonBuilder.build();

        NotificationCompat.CallStyle callStyle = NotificationCompat.CallStyle.forIncomingCall(
            callerPerson,
            declinePendingIntent,
            acceptPendingIntent
        );
        callStyle.setIsVideo("video".equals(callType));

        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CALL_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_ics)
            .setColor(Color.parseColor("#009245"))
            .setContentTitle(callerName)
            .setContentText(callDesc)
            .setStyle(callStyle)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_CALL)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(true)
            .setTimeoutAfter(45000L)
            .setContentIntent(fullScreenPendingIntent)
            .setFullScreenIntent(fullScreenPendingIntent, true);

        if (callerBmp != null) {
            builder.setLargeIcon(callerBmp);
        }

        Notification built = builder.build();
        built.flags |= Notification.FLAG_INSISTENT;
        manager.notify(callNotifyId, built);

        try {
            startActivity(fullScreenIntent);
        } catch (Exception ignored) {
        }
    }

    public static void ensureAlarmChannelForContext(Context ctx, NotificationManager manager) {
        if (ctx == null || manager == null || Build.VERSION.SDK_INT < Build.VERSION_CODES.O) return;
        try {
            if (manager.getNotificationChannel(LEGACY_ALARM_CHANNEL_ID) != null) {
                manager.deleteNotificationChannel(LEGACY_ALARM_CHANNEL_ID);
            }
        } catch (Exception ignored) {
        }
        NotificationChannel existing = manager.getNotificationChannel(ALARM_CHANNEL_ID);
        if (existing == null) {
            // Sound & vibration are played exclusively by ClassAlarmService/ClassAlarmActivity
            // so the notification channel itself stays silent and never overlaps or echoes.
            NotificationChannel channel = new NotificationChannel(
                ALARM_CHANNEL_ID,
                "ICS Academy Class Alarms",
                NotificationManager.IMPORTANCE_HIGH
            );
            channel.setDescription("Full-screen class start, +10m attendance reminder, and 5:00 PM Arabic check alarms");
            channel.setSound(null, null);
            channel.enableVibration(false);
            channel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            channel.setBypassDnd(true);
            manager.createNotificationChannel(channel);
        }

        NotificationChannel overlayExisting = manager.getNotificationChannel(ALARM_OVERLAY_CHANNEL_ID);
        if (overlayExisting == null) {
            // Silent low-priority channel used ONLY while our custom ICS Academy dark overlay card
            // is drawn directly over the unlocked screen — guarantees ZERO OS heads-up banner peeks over it.
            NotificationChannel overlayChannel = new NotificationChannel(
                ALARM_OVERLAY_CHANNEL_ID,
                "Active Alarm Overlay",
                NotificationManager.IMPORTANCE_LOW
            );
            overlayChannel.setDescription("Silent foreground service indicator while the ICS Academy alarm popup is displayed");
            overlayChannel.setSound(null, null);
            overlayChannel.enableVibration(false);
            overlayChannel.setShowBadge(false);
            overlayChannel.setLockscreenVisibility(Notification.VISIBILITY_PUBLIC);
            manager.createNotificationChannel(overlayChannel);
        }
    }

    private void showFullScreenClassAlarm(Map<String, String> data, String title, String body) {
        showFullScreenClassAlarmForContext(this, data, title, body);
    }

    public static Intent buildFullScreenAlarmActivityIntent(
        Context ctx,
        String alarmKind,
        String displayTitle,
        String displayBody,
        String classLabel,
        String periodLabel,
        String subject,
        String timeRange,
        String hrefYes,
        String hrefNo,
        int durationSec,
        int alarmNotifyId,
        boolean soundEnabled,
        boolean vibrationEnabled,
        String ringtone,
        boolean isTestMode
    ) {
        Intent fullScreenIntent = new Intent(ctx, ClassAlarmActivity.class);
        fullScreenIntent.setFlags(
            Intent.FLAG_ACTIVITY_NEW_TASK
                | Intent.FLAG_ACTIVITY_SINGLE_TOP
                | Intent.FLAG_ACTIVITY_CLEAR_TOP
                | Intent.FLAG_ACTIVITY_NO_USER_ACTION
                | Intent.FLAG_ACTIVITY_REORDER_TO_FRONT
        );
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_ALARM_KIND, alarmKind != null ? alarmKind : "class-start");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_TITLE, displayTitle != null ? displayTitle : "ICS Academy Class Alarm");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_BODY, displayBody != null ? displayBody : "Time for class attendance");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_USTHAD_NAME, ClassAlarmScheduler.getActorNameInPrefs(ctx));
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_CLASS_LABEL, classLabel != null ? classLabel : "");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_PERIOD_LABEL, periodLabel != null ? periodLabel : "");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_SUBJECT, subject != null ? subject : "");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_TIME_RANGE, timeRange != null ? timeRange : "");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_HREF_YES, hrefYes != null ? hrefYes : "#usthad-attendance");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_HREF_NO, hrefNo != null ? hrefNo : "#usthad-attendance");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_DURATION_SECONDS, durationSec);
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, alarmNotifyId);
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_SOUND_ENABLED, soundEnabled);
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_VIBRATION_ENABLED, vibrationEnabled);
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_RINGTONE, ringtone != null ? ringtone : "chime");
        fullScreenIntent.putExtra(ClassAlarmActivity.EXTRA_IS_TEST, isTestMode);
        return fullScreenIntent;
    }

    public static void launchFullScreenAlarmPopupWithFallback(Context ctx, Intent fullScreenIntent, int alarmNotifyId) {
        if (ctx == null || fullScreenIntent == null) return;
        try {
            ctx.startActivity(fullScreenIntent);
            if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || Settings.canDrawOverlays(ctx)) {
                return;
            }
        } catch (Exception ignored) {
        }
        try {
            int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                : PendingIntent.FLAG_UPDATE_CURRENT;
            PendingIntent pi = PendingIntent.getActivity(ctx, alarmNotifyId + 17, fullScreenIntent, pendingFlags);
            if (Build.VERSION.SDK_INT >= 34) {
                ActivityOptions opts = ActivityOptions.makeBasic();
                opts.setPendingIntentBackgroundActivityStartMode(ActivityOptions.MODE_BACKGROUND_ACTIVITY_START_ALLOWED);
                Bundle bundle = opts.toBundle();
                pi.send(ctx, 0, null, null, null, null, bundle);
            } else {
                pi.send();
            }
        } catch (Exception ignored) {
        }
    }

    public static Notification buildAlarmNotificationForContext(
        Context ctx,
        Intent fullScreenIntent,
        String alarmKind,
        String displayTitle,
        String displayBody,
        String hrefYes,
        String hrefNo,
        int durationSec,
        int alarmNotifyId
    ) {
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_UPDATE_CURRENT;

        PendingIntent fullScreenPendingIntent = PendingIntent.getActivity(
            ctx,
            alarmNotifyId,
            fullScreenIntent,
            pendingFlags
        );

        Intent openYesIntent = new Intent(ctx, MainActivity.class);
        openYesIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
        openYesIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, hrefYes != null ? hrefYes : "#usthad-attendance");
        openYesIntent.putExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, alarmNotifyId);
        PendingIntent openYesPending = PendingIntent.getActivity(
            ctx,
            alarmNotifyId + 1,
            openYesIntent,
            pendingFlags
        );

        Intent dismissIntent = new Intent(ctx, CampusAlarmActionReceiver.class);
        dismissIntent.setAction(CampusAlarmActionReceiver.ACTION_DISMISS_ALARM);
        dismissIntent.putExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, alarmNotifyId);
        PendingIntent dismissPending = PendingIntent.getBroadcast(
            ctx,
            alarmNotifyId + 2,
            dismissIntent,
            pendingFlags
        );

        Bitmap logoBmp = BitmapFactory.decodeResource(ctx.getResources(), R.drawable.ics_notif_logo);
        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, ALARM_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_ics)
            .setLargeIcon(logoBmp)
            .setColor(Color.parseColor("#0095F6"))
            .setContentTitle(displayTitle != null ? displayTitle : "ICS Academy Class Alarm")
            .setContentText(displayBody != null ? displayBody : "Time for class attendance")
            .setStyle(new NotificationCompat.BigTextStyle().bigText(displayBody != null ? displayBody : "Time for class attendance"))
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setAutoCancel(true)
            .setSilent(true)
            .setTimeoutAfter((durationSec + 10L) * 1000L)
            .setContentIntent(fullScreenPendingIntent)
            .setFullScreenIntent(fullScreenPendingIntent, true);

        if ("five-pm-arabic".equals(alarmKind)) {
            Intent openNoIntent = new Intent(ctx, MainActivity.class);
            openNoIntent.setFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
            openNoIntent.putExtra(MainActivity.EXTRA_TARGET_HREF, hrefNo != null ? hrefNo : "#usthad-attendance");
            openNoIntent.putExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, alarmNotifyId);
            PendingIntent openNoPending = PendingIntent.getActivity(
                ctx,
                alarmNotifyId + 3,
                openNoIntent,
                pendingFlags
            );
            builder.addAction(0, "\u0646\u0639\u0645", openYesPending);
            builder.addAction(0, "\u0644\u0627", openNoPending);
            builder.addAction(0, "Stop", dismissPending);
        } else {
            builder.addAction(0, "Open Attendance", openYesPending);
            builder.addAction(0, "Stop Alarm", dismissPending);
        }
        return builder.build();
    }

    public static Notification buildSilentOverlayServiceNotification(
        Context ctx,
        Intent fullScreenIntent,
        String displayTitle,
        String displayBody,
        int durationSec,
        int alarmNotifyId
    ) {
        int pendingFlags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
            : PendingIntent.FLAG_UPDATE_CURRENT;

        PendingIntent tapIntent = PendingIntent.getActivity(
            ctx,
            alarmNotifyId + 21,
            fullScreenIntent,
            pendingFlags
        );

        NotificationCompat.Builder builder = new NotificationCompat.Builder(ctx, ALARM_OVERLAY_CHANNEL_ID)
            .setSmallIcon(R.drawable.ic_stat_ics)
            .setColor(Color.parseColor("#0095F6"))
            .setContentTitle(displayTitle != null ? displayTitle : "ICS Academy Class Alarm")
            .setContentText(displayBody != null ? displayBody : "Alarm active")
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setPriority(NotificationCompat.PRIORITY_LOW)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setOngoing(true)
            .setSilent(true)
            .setTimeoutAfter((durationSec + 10L) * 1000L)
            .setContentIntent(tapIntent);

        return builder.build();
    }

    public static void showFullScreenClassAlarmForContext(Context ctx, Map<String, String> data, String title, String body) {
        if (ctx == null || data == null) return;
        String alarmKind = data.get("alarmKind");
        if (alarmKind == null || alarmKind.trim().isEmpty()) alarmKind = "class-start";
        alarmKind = alarmKind.trim();
        boolean isTestMode = "true".equalsIgnoreCase(data.get("isTestAlarm"));

        // Strictly honor local on-device alarm settings (blocks both local alarms & delayed server FCM pushes when OFF)
        if (!isTestMode && !ClassAlarmScheduler.isAlarmKindEnabledInPrefs(ctx, alarmKind)) {
            return;
        }

        NotificationManager manager = (NotificationManager) ctx.getSystemService(Context.NOTIFICATION_SERVICE);
        if (manager == null) return;
        ensureAlarmChannelForContext(ctx, manager);

        String notifId = data.get("notificationId");
        if (!isTestMode && notifId != null && !notifId.trim().isEmpty()) {
            if (ClassAlarmScheduler.markAndCheckAlreadyFired(ctx, notifId)) {
                return;
            }
        }
        String classLabel = data.get("classLabel") != null ? data.get("classLabel").trim() : "";
        String periodLabel = data.get("periodLabel") != null ? data.get("periodLabel").trim() : "";
        String subject = data.get("subject") != null ? data.get("subject").trim() : "";
        String timeRange = data.get("timeRange") != null ? data.get("timeRange").trim() : "";
        String hrefYes = MainActivity.sanitizeTargetHref(data.get("hrefYes"));
        if (hrefYes.isEmpty()) hrefYes = MainActivity.sanitizeTargetHref(data.get("href"));
        if (hrefYes.isEmpty()) hrefYes = "#usthad-attendance";
        hrefYes = stripAlarmPopupQueryParams(hrefYes);
        String hrefNo = MainActivity.sanitizeTargetHref(data.get("hrefNo"));
        if (hrefNo.isEmpty()) hrefNo = hrefYes;
        hrefNo = stripAlarmPopupQueryParams(hrefNo);

        int durationSec = 30;
        try {
            String rawDur = data.get("durationSeconds");
            if (rawDur != null && !rawDur.trim().isEmpty()) {
                durationSec = Math.max(15, Math.min(60, Integer.parseInt(rawDur.trim())));
            }
        } catch (Exception ignored) {
        }

        String displayTitle = (title != null && !title.trim().isEmpty())
            ? title.trim()
            : ("five-pm-arabic".equals(alarmKind)
                ? "\u0647\u0644 \u0642\u0645\u062a \u0628\u062a\u062f\u0631\u064a\u0633 \u0627\u0644\u062d\u0635\u0629 \u0627\u0644\u064a\u0648\u0645\u061f"
                : "ICS Academy Class Alarm");
        String displayBody = (body != null && !body.trim().isEmpty())
            ? body.trim()
            : "Time for class attendance";

        int alarmNotifyId = computeAlarmNotifyId(notifId);
        boolean soundEnabled = isTestMode && data.containsKey("soundEnabled")
            ? "true".equalsIgnoreCase(data.get("soundEnabled"))
            : ClassAlarmScheduler.isSoundEnabledInPrefs(ctx);
        boolean vibrationEnabled = isTestMode && data.containsKey("vibrationEnabled")
            ? "true".equalsIgnoreCase(data.get("vibrationEnabled"))
            : ClassAlarmScheduler.isVibrationEnabledInPrefs(ctx);
        String ringtone = isTestMode && data.get("ringtone") != null && !data.get("ringtone").trim().isEmpty()
            ? data.get("ringtone").trim()
            : ClassAlarmScheduler.getRingtoneInPrefs(ctx);

        // Start our dedicated Foreground Alarm Service first so our ICS Academy chime + vibration + heads-up
        // notification ALWAYS ring loudly even if Android 12-15 blocks background Activity launch when closed!
        try {
            Intent serviceIntent = new Intent(ctx, ClassAlarmService.class);
            serviceIntent.setAction(ClassAlarmService.ACTION_START_ALARM);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_ALARM_KIND, alarmKind);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_TITLE, displayTitle);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_BODY, displayBody);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_CLASS_LABEL, classLabel);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_PERIOD_LABEL, periodLabel);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_SUBJECT, subject);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_TIME_RANGE, timeRange);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_HREF_YES, hrefYes);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_HREF_NO, hrefNo);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_DURATION_SECONDS, durationSec);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_NOTIFY_ID, alarmNotifyId);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_SOUND_ENABLED, soundEnabled);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_VIBRATION_ENABLED, vibrationEnabled);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_RINGTONE, ringtone);
            serviceIntent.putExtra(ClassAlarmActivity.EXTRA_IS_TEST, isTestMode);
            ContextCompat.startForegroundService(ctx, serviceIntent);
            return;
        } catch (Exception ignored) {
        }

        // Direct fallback if Foreground Service launch is ever denied by an OEM ROM
        try {
            PowerManager pm = (PowerManager) ctx.getSystemService(Context.POWER_SERVICE);
            if (pm != null && !pm.isInteractive()) {
                @SuppressWarnings("deprecation")
                PowerManager.WakeLock wl = pm.newWakeLock(
                    PowerManager.FULL_WAKE_LOCK | PowerManager.ACQUIRE_CAUSES_WAKEUP | PowerManager.ON_AFTER_RELEASE,
                    "ics:ClassAlarmWake"
                );
                wl.acquire(10_000L);
            }
        } catch (Exception ignored) {
        }

        Intent fullScreenIntent = buildFullScreenAlarmActivityIntent(
            ctx, alarmKind, displayTitle, displayBody, classLabel, periodLabel,
            subject, timeRange, hrefYes, hrefNo, durationSec, alarmNotifyId,
            soundEnabled, vibrationEnabled, ringtone, isTestMode
        );
        Notification built = buildAlarmNotificationForContext(
            ctx, fullScreenIntent, alarmKind, displayTitle, displayBody,
            hrefYes, hrefNo, durationSec, alarmNotifyId
        );
        manager.notify(alarmNotifyId, built);

        launchFullScreenAlarmPopupWithFallback(ctx, fullScreenIntent, alarmNotifyId);
    }

    private static String stripAlarmPopupQueryParams(String href) {
        if (href == null || href.trim().isEmpty()) return "#usthad-attendance";
        String clean = href.trim();
        int qIdx = clean.indexOf('?');
        if (qIdx < 0) return clean;
        String base = clean.substring(0, qIdx);
        String query = clean.substring(qIdx + 1);
        String[] parts = query.split("&");
        StringBuilder rebuilt = new StringBuilder();
        for (String part : parts) {
            if (part == null || part.isEmpty()) continue;
            if (part.startsWith("alarmPopup=") || part.startsWith("alarmKind=")) continue;
            if (rebuilt.length() > 0) rebuilt.append('&');
            rebuilt.append(part);
        }
        return rebuilt.length() > 0 ? (base + "?" + rebuilt.toString()) : base;
    }

    @Override
    public void onNewToken(@NonNull String token) {
        super.onNewToken(token);
        try {
            SharedPreferences prefs = getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            prefs.edit().putString("fcmToken", token.trim()).apply();
            syncTopicsForIdentity(this);
            registerTokenToServerAsync(this, token.trim());
        } catch (Exception ignored) {
        }
    }

    @Override
    public void onMessageReceived(@NonNull RemoteMessage remoteMessage) {
        super.onMessageReceived(remoteMessage);
        try {
            Map<String, String> data = remoteMessage.getData();
            String title = data.get("title");
            String body = data.get("body");
            String notifId = data.get("notificationId");
            String type = data.get("type");
            String senderId = data.get("senderId");
            String messageId = data.get("messageId");
            String callAction = data.get("callAction");
            String callId = data.get("callId");

            SharedPreferences prefs = getSharedPreferences("ics_notif_prefs", Context.MODE_PRIVATE);
            String myActorId = prefs.getString("actorId", "");
            if (myActorId != null) myActorId = myActorId.trim();
            if (senderId != null) senderId = senderId.trim();

            // Never notify or self-ack our own messages
            if (senderId != null && !senderId.isEmpty() && senderId.equals(myActorId)) {
                return;
            }

            // 0. Real WhatsApp-style 2-tick delivery ACK in parallel:
            //    Fires IMMEDIATELY when FCM arrives on this device (internet is ON),
            //    never delayed by notification avatar rendering or deduplication.
            final String resolvedMsgId = (messageId != null && !messageId.trim().isEmpty())
                ? messageId.trim()
                : (notifId != null && notifId.startsWith("notif_chat_")
                    ? notifId.substring("notif_chat_".length()).trim()
                    : "");
            final String finalMyActorId = myActorId != null ? myActorId : "";
            final String finalSenderId = senderId != null ? senderId : "";

            if ("chat".equals(type)
                && !resolvedMsgId.isEmpty()
                && !finalMyActorId.isEmpty()
                && !finalMyActorId.equals(finalSenderId)) {
                new Thread(() -> acknowledgeChatDeliverySync(resolvedMsgId, finalMyActorId)).start();
            }

            // Handle remote caller cancellation -> stop ringing & dismiss full-screen UI immediately
            if ("call_cancel".equals(type) || "cancel".equals(callAction)) {
                int callNotifyId = computeCallNotifyId(callId);
                NotificationManager nm = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                if (nm != null) {
                    nm.cancel(callNotifyId);
                }
                Intent cancelBroadcast = new Intent(IncomingCallActivity.ACTION_CALL_CANCELLED);
                cancelBroadcast.setPackage(getPackageName());
                if (callId != null) {
                    cancelBroadcast.putExtra(IncomingCallActivity.EXTRA_CALL_ID, callId.trim());
                }
                sendBroadcast(cancelBroadcast);
                return;
            }

            // Handle incoming phone-style Voice/Video call (both background/lockscreen AND foreground)
            if ("call".equals(type)) {
                String cleanCallId = callId != null ? callId.trim() : "";
                if (!cleanCallId.isEmpty()) {
                    String callDedupeKey = "call_ring_" + cleanCallId;
                    synchronized (CampusFirebaseMessagingService.class) {
                        Set<String> seenCalls = new HashSet<String>(prefs.getStringSet("seenNotifIds", new HashSet<String>()));
                        if (seenCalls.contains(callDedupeKey)) {
                            return;
                        }
                        seenCalls.add(callDedupeKey);
                        prefs.edit().putStringSet("seenNotifIds", seenCalls).apply();
                    }
                }
                if (MainActivity.isActivityInForeground()) {
                    MainActivity.dispatchIncomingCallToForeground(cleanCallId, data.get("roomId"));
                } else {
                    showFullScreenIncomingCall(data, title);
                }
                return;
            }

            // Handle Usthad Class Start, +10m Reminder, and 5:00 PM Arabic Check alarms (closed-app full-screen popup + foreground dispatch)
            if ("class-alarm".equals(type)) {
                if (notifId != null && !notifId.trim().isEmpty()) {
                    String cleanAlarmNotifId = notifId.trim();
                    synchronized (CampusFirebaseMessagingService.class) {
                        Set<String> seenAlarms = new HashSet<String>(prefs.getStringSet("seenNotifIds", new HashSet<String>()));
                        if (seenAlarms.contains(cleanAlarmNotifId)) {
                            return;
                        }
                        seenAlarms.add(cleanAlarmNotifId);
                        prefs.edit().putStringSet("seenNotifIds", seenAlarms).apply();
                    }
                }
                int durationSec = 30;
                try {
                    String rawDur = data.get("durationSeconds");
                    if (rawDur != null && !rawDur.trim().isEmpty()) {
                        durationSec = Math.max(15, Math.min(60, Integer.parseInt(rawDur.trim())));
                    }
                } catch (Exception ignored) {
                }
                // Always launch the native full-screen ClassAlarmActivity (single default phone alarm sound)
                // instead of also ringing the WebView alarm bell on top of Android's sound.
                showFullScreenClassAlarm(data, title, body);
                return;
            }

            if ((title == null || title.trim().isEmpty()) && remoteMessage.getNotification() != null) {
                title = remoteMessage.getNotification().getTitle();
            }
            if ((body == null || body.trim().isEmpty()) && remoteMessage.getNotification() != null) {
                body = remoteMessage.getNotification().getBody();
            }
            if (title == null || title.trim().isEmpty()) {
                title = "ICS Academy";
            }
            if (body == null) {
                body = "";
            }

            // Deduplicate dual Direct-Token + Topic FCM delivery AND share delivered IDs with WebView so opening the app never re-fires them
            String cleanNotifId = notifId != null ? notifId.trim() : "";
            String chatAliasId = ("chat".equals(type) && !resolvedMsgId.isEmpty()) ? ("notif_chat_" + resolvedMsgId) : "";
            if (!cleanNotifId.isEmpty() || !chatAliasId.isEmpty()) {
                synchronized (CampusFirebaseMessagingService.class) {
                    Set<String> seen = new HashSet<String>(prefs.getStringSet("seenNotifIds", new HashSet<String>()));
                    if ((!cleanNotifId.isEmpty() && seen.contains(cleanNotifId))
                        || (!chatAliasId.isEmpty() && seen.contains(chatAliasId))) {
                        return;
                    }
                    if (!cleanNotifId.isEmpty()) seen.add(cleanNotifId);
                    if (!chatAliasId.isEmpty()) seen.add(chatAliasId);
                    if (seen.size() > 160) {
                        ArrayList<String> list = new ArrayList<String>(seen);
                        seen = new HashSet<String>(list.subList(list.size() - 120, list.size()));
                    }
                    prefs.edit().putStringSet("seenNotifIds", seen).apply();
                }
            }

            String rawHref = data.get("href");
            String safeHref = MainActivity.sanitizeTargetHref(rawHref);
            if (safeHref.isEmpty()) {
                if ("chat".equals(type)) safeHref = "#campus-chat";
                else if ("attendance".equals(type)) safeHref = "#attendance";
                else if ("leave".equals(type)) safeHref = "#leave";
                else if ("exam".equals(type) || "marks".equals(type)) safeHref = "#academic-hub";
                else safeHref = "#notices";
            }

            // 1. Display clean Android system notification IMMEDIATELY outside the app
            //    - Non-chat notifications (notices, attendance, leave, marks, syllabus) appear in the phone notification bar BOTH when closed AND when open.
            //    - Chat notifications post from FCM when closed/background (and when open, campus-notifications posts to Android bar unless viewing that exact chat).
            if (!"chat".equals(type) || !MainActivity.isActivityInForeground()) {
                String cleanTitle = MainActivity.cleanNotificationTitle(title);
                String cleanBody = body.trim();
                long parsedEventTs = 0L;
                try {
                    String rawTs = data.get("createdAtMs");
                    if (rawTs != null && !rawTs.trim().isEmpty()) {
                        parsedEventTs = Long.parseLong(rawTs.trim());
                    }
                } catch (Exception ignored) {
                }
                if (parsedEventTs <= 1_500_000_000_000L && remoteMessage.getSentTime() > 1_500_000_000_000L) {
                    parsedEventTs = remoteMessage.getSentTime();
                }
                long eventTs = resolveSafeEventTimestamp(parsedEventTs, System.currentTimeMillis());

                if ("chat".equals(type)) {
                    postWhatsAppChatNotification(
                        this,
                        cleanTitle,
                        cleanBody,
                        safeHref,
                        data.get("roomId"),
                        data.get("senderName"),
                        notifId,
                        senderId,
                        data.get("senderAvatarUrl"),
                        eventTs
                    );
                } else {
                    NotificationManager manager = (NotificationManager) getSystemService(Context.NOTIFICATION_SERVICE);
                    if (manager != null) {
                        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.O) {
                            NotificationChannel channel = new NotificationChannel(
                                CHANNEL_ID,
                                "ICS Academy Announcements & Attendance",
                                NotificationManager.IMPORTANCE_HIGH
                            );
                            channel.enableVibration(true);
                            manager.createNotificationChannel(channel);
                        }

                        int notifyId = (notifId != null && !notifId.isEmpty())
                            ? Math.abs(notifId.hashCode())
                            : (int) (System.currentTimeMillis() & 0x7fffffff);

                        Intent intent = new Intent(this, MainActivity.class);
                        intent.setFlags(Intent.FLAG_ACTIVITY_SINGLE_TOP | Intent.FLAG_ACTIVITY_CLEAR_TOP);
                        intent.putExtra(MainActivity.EXTRA_TARGET_HREF, safeHref);
                        int flags = Build.VERSION.SDK_INT >= Build.VERSION_CODES.M
                            ? (PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE)
                            : PendingIntent.FLAG_UPDATE_CURRENT;
                        PendingIntent pendingIntent = PendingIntent.getActivity(this, notifyId, intent, flags);

                        Bitmap icsNoticeLogoBmp = BitmapFactory.decodeResource(getResources(), R.mipmap.ic_launcher);
                        NotificationCompat.Builder builder = new NotificationCompat.Builder(this, CHANNEL_ID)
                            .setSmallIcon(R.drawable.ic_stat_ics)
                            .setLargeIcon(icsNoticeLogoBmp)
                            .setColor(Color.parseColor("#009245"))
                            .setContentTitle(cleanTitle)
                            .setContentText(cleanBody)
                            .setStyle(new NotificationCompat.BigTextStyle().bigText(cleanBody))
                            .setGroup(ICS_NOTIF_GROUP_KEY)
                            .setWhen(eventTs)
                            .setShowWhen(true)
                            .setPriority(NotificationCompat.PRIORITY_HIGH)
                            .setDefaults(NotificationCompat.DEFAULT_ALL)
                            .setAutoCancel(true)
                            .setContentIntent(pendingIntent);

                        manager.notify(notifyId, builder.build());
                    }
                }
            }
        } catch (Exception ignored) {
        }
    }
}
