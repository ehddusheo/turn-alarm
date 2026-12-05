package kr.turn.alarm;

import android.app.AlarmManager;
import android.app.NotificationManager;
import android.app.PendingIntent;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.net.Uri;
import android.os.Build;

import org.json.JSONArray;
import org.json.JSONException;
import org.json.JSONObject;

import java.time.Instant;
import java.time.ZoneId;
import java.util.UUID;

final class Schedule {
    private static final int DEFAULT_DAILY_SNOOZES = 2;
    static final long TEN_MINUTES = 600_000L;
    static final long LATE_WINDOW = TEN_MINUTES;
    static final String FIRE = "kr.turn.alarm.FIRE";
    static final String OPEN = "kr.turn.alarm.OPEN";
    static final String EXTRA_ID = "eventId";
    static final String EXTRA_DUE = "dueAt";
    private static final Object LOCK = new Object();

    private Schedule() {}

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("turn_schedule", Context.MODE_PRIVATE);
    }

    private static JSONArray read(Context context) {
        try { return new JSONArray(preferences(context).getString("events", "[]")); }
        catch (JSONException error) { return new JSONArray(); }
    }

    static String snapshot(Context context) {
        synchronized (LOCK) { return read(context).toString(); }
    }

    private static JSONObject eventIn(JSONArray events, String id) {
        for (int i = 0; i < events.length(); i++) {
            JSONObject event = events.optJSONObject(i);
            if (event != null && id.equals(event.optString("id"))) return event;
        }
        return null;
    }

    static String activeId(Context context) {
        synchronized (LOCK) {
            JSONArray events = read(context);
            long now = System.currentTimeMillis();
            String id = null;
            long earliest = Long.MAX_VALUE;
            for (int i = 0; i < events.length(); i++) {
                JSONObject event = events.optJSONObject(i);
                if (event == null || event.optBoolean("done")) continue;
                long due = event.optLong("dueAt");
                long end = event.optLong("endsAt", event.optLong("startsAt") + 2_700_000L);
                if (due > 0 && due <= now && now < end && due < earliest) {
                    id = event.optString("id");
                    earliest = due;
                }
            }
            return id;
        }
    }

    private static boolean write(Context context, JSONArray events) {
        return preferences(context).edit().putString("events", events.toString()).commit();
    }

    static String edit(Context context, String raw) {
        synchronized (LOCK) {
            try {
                JSONObject input = new JSONObject(raw);
                String id = input.optString("id");
                String title = input.optString("title").trim();
                String instruction = input.optString("instruction").trim();
                String question = input.optString("question").trim();
                long start = input.optLong("startsAt");
                long end = input.optLong("endsAt", start + 2_700_000L);
                if (end <= start || end - start > 86_400_000L) return "일정 시간은 24시간 이내로 설정해 주세요.";
                if (title.isEmpty() || title.length() > 60 || instruction.isEmpty() || instruction.length() > 160
                        || question.isEmpty() || question.length() > 240 || start <= 0) return "일정과 사진 조건을 확인해 주세요.";
                JSONArray events = read(context);
                JSONObject current = id.isEmpty() ? null : eventIn(events, id);
                if (!id.isEmpty() && current == null) return "일정을 찾을 수 없어요.";
                if (FocusService.enabled() && activeId(context) != null) return "사진 미션을 먼저 확인해 주세요.";
                if (current != null && current.optBoolean("done")) return "완료한 일정은 수정할 수 없어요.";
                boolean reschedule = current == null || current.optLong("startsAt") != start;
                if (reschedule && start < System.currentTimeMillis()) return "지금보다 이후 시각을 선택해 주세요.";
                if (current == null) {
                    id = UUID.randomUUID().toString();
                    current = new JSONObject().put("id", id);
                    events.put(current);
                }
                current.put("title", title).put("instruction", instruction).put("question", question)
                        .put("preset", input.optString("preset", "custom")).put("startsAt", start).put("endsAt", end);
                if (reschedule) current.put("dueAt", start).put("snoozes", 0).put("notifiedAt", 0);
                if (!write(context, events)) return "일정을 저장하지 못했어요.";
                if (reschedule) cancelNotification(context, id);
                arm(context, current);
                return "";
            } catch (JSONException error) { return "일정을 저장하지 못했어요."; }
        }
    }

    private static String snoozeDay(long time) {
        return Instant.ofEpochMilli(time).atZone(ZoneId.systemDefault()).toLocalDate().toString();
    }

    private static JSONObject snoozeDays(SharedPreferences prefs) {
        try { return new JSONObject(prefs.getString("snooze_days", "{}")); }
        catch (JSONException error) { return new JSONObject(); }
    }

    static String snoozeUsage(Context context) {
        synchronized (LOCK) {
            SharedPreferences prefs = preferences(context);
            try {
                return new JSONObject().put("limit", prefs.getInt("daily_snooze_limit", DEFAULT_DAILY_SNOOZES))
                        .put("used", snoozeDays(prefs).optInt(snoozeDay(System.currentTimeMillis()))).toString();
            } catch (JSONException error) { throw new IllegalStateException(error); }
        }
    }

    static String setSnoozeLimit(Context context, int limit) {
        synchronized (LOCK) {
            if (limit < 0) return "0 이상의 횟수를 입력해 주세요.";
            if (FocusService.enabled() && activeId(context) != null) return "사진 미션을 먼저 확인해 주세요.";
            return preferences(context).edit().putInt("daily_snooze_limit", limit).commit()
                    ? "" : "미루기 한도를 저장하지 못했어요.";
        }
    }

    static JSONObject photoCondition(Context context, String id) {
        synchronized (LOCK) {
            JSONObject event = eventIn(read(context), id);
            if (event == null || event.optBoolean("done") || event.optLong("dueAt") > System.currentTimeMillis())
                return null;
            return event;
        }
    }

    static String snooze(Context context, String id) {
        synchronized (LOCK) {
            try {
                JSONArray events = read(context);
                JSONObject event = eventIn(events, id);
                if (event == null || event.optBoolean("done")) return "진행 중인 일정을 찾을 수 없어요.";
                long now = System.currentTimeMillis();
                if (event.optLong("dueAt") > now) return "예약 시간이 되면 미룰 수 있어요.";
                SharedPreferences prefs = preferences(context);
                JSONObject days = snoozeDays(prefs);
                String day = snoozeDay(now);
                int used = days.optInt(day);
                if (used >= prefs.getInt("daily_snooze_limit", DEFAULT_DAILY_SNOOZES))
                    return "오늘 미루기 한도를 모두 사용했어요.";
                event.put("snoozes", event.optInt("snoozes") + 1)
                        .put("dueAt", now + TEN_MINUTES).put("notifiedAt", 0);
                days.put(day, used + 1);
                if (!prefs.edit().putString("events", events.toString()).putString("snooze_days", days.toString()).commit())
                    return "미루기를 저장하지 못했어요.";
                cancelNotification(context, id);
                arm(context, event);
                return "";
            } catch (JSONException error) { return "미루기를 저장하지 못했어요."; }
        }
    }

    static String complete(Context context, String id) {
        synchronized (LOCK) {
            try {
                JSONArray events = read(context);
                JSONObject event = eventIn(events, id);
                if (event == null || event.optBoolean("done")) return "진행 중인 일정을 찾을 수 없어요.";
                event.put("done", true);
                if (!write(context, events)) return "사진 판독 결과를 저장하지 못했어요.";
                cancel(context, id);
                return "";
            } catch (JSONException error) { return "사진 판독 결과를 저장하지 못했어요."; }
        }
    }

    static String remove(Context context, String id) {
        synchronized (LOCK) {
            JSONArray events = read(context);
            if (FocusService.enabled() && activeId(context) != null) return "사진 미션을 먼저 확인해 주세요.";
            JSONArray remaining = new JSONArray();
            for (int i = 0; i < events.length(); i++) {
                JSONObject event = events.optJSONObject(i);
                if (event != null && !id.equals(event.optString("id"))) remaining.put(event);
            }
            if (!write(context, remaining)) return "일정을 삭제하지 못했어요.";
            cancel(context, id);
            return "";
        }
    }

    static boolean exactAllowed(Context context) {
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        return manager != null && (Build.VERSION.SDK_INT < 31 || manager.canScheduleExactAlarms());
    }

    private static Uri uri(String kind, String id) {
        return Uri.parse("turn-internal://" + kind + "/" + Uri.encode(id));
    }

    static PendingIntent openIntent(Context context, String id) {
        Intent intent = new Intent(context, MainActivity.class).setAction(OPEN).setData(uri("open", id))
                .putExtra(EXTRA_ID, id).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent fireIntent(Context context, String id, long due, int flags) {
        Intent intent = new Intent(context, AlarmReceiver.class).setAction(FIRE).setData(uri("fire", id))
                .putExtra(EXTRA_ID, id).putExtra(EXTRA_DUE, due);
        return PendingIntent.getBroadcast(context, 0, intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static void arm(Context context, JSONObject event) {
        if (!exactAllowed(context) || event.optBoolean("done") || event.optLong("notifiedAt") != 0) return;
        long due = event.optLong("dueAt");
        long now = System.currentTimeMillis();
        if (due <= 0 || now - due > LATE_WINDOW) return;
        String id = event.optString("id");
        AlarmManager manager = context.getSystemService(AlarmManager.class);
        try {
            manager.setAlarmClock(new AlarmManager.AlarmClockInfo(Math.max(due, now + 300), openIntent(context, id)),
                    fireIntent(context, id, due, PendingIntent.FLAG_UPDATE_CURRENT));
        } catch (SecurityException ignored) { /* The user revoked exact-alarm access while this alarm was being set. */ }
    }

    static void rearm(Context context) {
        synchronized (LOCK) {
            JSONArray events = read(context);
            for (int i = 0; i < events.length(); i++) {
                JSONObject event = events.optJSONObject(i);
                if (event != null) arm(context, event);
            }
        }
    }

    static void fire(Context context, String id, long due) {
        synchronized (LOCK) {
            JSONArray events = read(context);
            JSONObject event = eventIn(events, id);
            long now = System.currentTimeMillis();
            if (event == null || event.optBoolean("done") || event.optLong("dueAt") != due
                    || event.optLong("notifiedAt") != 0 || now < due || now - due > LATE_WINDOW
                    || !AlarmReceiver.notificationsAllowed(context)) return;
            try {
                event.put("notifiedAt", due);
                if (write(context, events)) AlarmReceiver.notifyOnce(context, event);
            } catch (JSONException ignored) { /* Invalid records do not trigger alarms. */ }
        }
    }

    private static void cancelNotification(Context context, String id) {
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        if (notifications != null) notifications.cancel(id, 1);
    }

    private static void cancel(Context context, String id) {
        PendingIntent intent = fireIntent(context, id, 0, PendingIntent.FLAG_NO_CREATE);
        if (intent != null) {
            AlarmManager manager = context.getSystemService(AlarmManager.class);
            if (manager != null) manager.cancel(intent);
            intent.cancel();
        }
        cancelNotification(context, id);
    }
}
