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
import java.util.ArrayList;
import java.util.Comparator;
import java.util.HashSet;
import java.util.List;
import java.util.Set;
import java.util.UUID;

final class Schedule {
    private static final int DEFAULT_DAILY_SNOOZES = 2;
    private static final int MAX_SERIES_OCCURRENCES = 730;
    // Keep a rolling set of pending platform alarms as long series come due.
    private static final int MAX_ARMED_ALARMS = 128;
    static final long TEN_MINUTES = 600_000L;
    static final long LATE_WINDOW = TEN_MINUTES;
    static final String FIRE = "kr.turn.alarm.FIRE";
    static final String OPEN = "kr.turn.alarm.OPEN";
    static final String CAPTURE = "kr.turn.alarm.CAPTURE";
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
                if (event == null || event.optBoolean("done") || event.optBoolean("backdated")) continue;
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

    private static boolean followsSeries(JSONObject row, JSONObject anchor) {
        if (anchor == null || row.optBoolean("done")) return false;
        String seriesId = anchor.optString("seriesId");
        return !seriesId.isEmpty() && seriesId.equals(row.optString("seriesId"))
                && row.optLong("seriesAt", row.optLong("startsAt"))
                >= anchor.optLong("seriesAt", anchor.optLong("startsAt"));
    }

    private static JSONArray retainEvents(JSONArray events, JSONObject anchor, boolean following,
                                          boolean keepAnchor, List<String> removed) {
        JSONArray kept = new JSONArray();
        for (int i = 0; i < events.length(); i++) {
            JSONObject row = events.optJSONObject(i);
            if (row == null) continue;
            if (row == anchor ? !keepAnchor : following && followsSeries(row, anchor)) {
                removed.add(row.optString("id"));
            } else {
                kept.put(row);
            }
        }
        return kept;
    }

    private static boolean validSlot(long start, long end) {
        return start > 0 && end > start && end - start <= 86_400_000L;
    }

    private static long endsAt(JSONObject row) {
        return row.optLong("endsAt", row.optLong("startsAt") + 2_700_000L);
    }

    private static void resetSchedule(JSONObject row, long start, long now) throws JSONException {
        row.put("dueAt", start).put("snoozes", 0).put("notifiedAt", 0);
        if (start < now) row.put("backdated", true);
        else row.remove("backdated");
    }

    private static void copyMission(JSONObject source, JSONObject target) throws JSONException {
        for (String field : new String[]{"title", "instruction", "question", "preset", "autoMission"}) {
            if (source.has(field)) target.put(field, source.get(field));
        }
    }

    private static String reshape(Context context, JSONArray events, JSONObject input) throws JSONException {
        JSONArray members = input.getJSONArray("members");
        JSONArray slots = input.getJSONArray("slots");
        if (members.length() == 0 || members.length() > 7 || slots.length() == 0 || slots.length() > 7)
            return "일정을 확인해 주세요.";
        long now = System.currentTimeMillis();
        JSONArray originals = new JSONArray();
        Set<String> originalIds = new HashSet<>();
        for (int i = 0; i < members.length(); i++) {
            JSONObject item = members.getJSONObject(i);
            String id = item.getString("id");
            JSONObject row = eventIn(events, id);
            if (row == null || row.optBoolean("done") || row.optLong("startsAt") <= now
                    || row.optLong("startsAt") != item.getLong("startsAt") || endsAt(row) != item.getLong("endsAt")
                    || !originalIds.add(id)) return "일정이 달라졌어요. 다시 선택해 주세요.";
            originals.put(row);
        }
        JSONObject first = originals.getJSONObject(0);
        String shapeId = first.optString("shapeId", slots.length() > 1 ? first.optString("id") : "");
        for (int i = 1; i < originals.length(); i++)
            if (shapeId.isEmpty() || !shapeId.equals(originals.getJSONObject(i).optString("shapeId")))
                return "일정을 다시 선택해 주세요.";

        JSONArray updated = new JSONArray();
        Set<String> usedIds = new HashSet<>();
        Set<String> rescheduled = new HashSet<>();
        for (int i = 0; i < events.length(); i++) {
            JSONObject row = events.getJSONObject(i);
            if (!originalIds.contains(row.optString("id"))) updated.put(row);
        }
        long previous = 0;
        for (int i = 0; i < slots.length(); i++) {
            JSONObject slot = slots.getJSONObject(i);
            long start = slot.getLong("startsAt"), end = slot.getLong("endsAt");
            if (start <= previous || !validSlot(start, end))
                return "일정 시간을 확인해 주세요.";
            previous = start;
            String id = slot.optString("id");
            JSONObject row;
            if (id.isEmpty()) {
                id = UUID.randomUUID().toString();
                row = new JSONObject().put("id", id);
                copyMission(first, row);
            } else {
                row = eventIn(originals, id);
                if (row == null || !usedIds.add(id)) return "일정을 다시 선택해 주세요.";
            }
            if (row.optLong("startsAt") != start) {
                resetSchedule(row, start, now);
                rescheduled.add(id);
            }
            row.put("startsAt", start).put("endsAt", end);
            if (!shapeId.isEmpty()) row.put("shapeId", shapeId);
            updated.put(row);
        }
        if (!write(context, updated)) return "일정을 저장하지 못했어요.";
        for (String id : originalIds) if (!usedIds.contains(id)) cancel(context, id);
        for (String id : rescheduled) cancelNotification(context, id);
        rearmLocked(context, updated);
        return "";
    }

    static String edit(Context context, String raw) {
        synchronized (LOCK) {
            try {
                JSONObject input = new JSONObject(raw);
                JSONArray events = read(context);
                String placement = input.optString("placement");
                if (FocusService.enabled() && activeId(context) != null) return "사진 미션을 먼저 확인해 주세요.";
                if ("shape".equals(placement)) return reshape(context, events, input);
                if (!placement.isEmpty()) {
                    JSONObject source = eventIn(events, input.optString("id"));
                    if (source == null) return "일정을 찾을 수 없어요.";
                    boolean copy = "copy".equals(placement);
                    boolean resize = "resize".equals(placement);
                    if (!copy && !resize && !"move".equals(placement)) return "일정 상태를 확인해 주세요.";
                    long sourceStart = source.optLong("startsAt");
                    if (!copy && (source.optBoolean("done") || sourceStart <= System.currentTimeMillis()))
                        return "아직 시작하지 않은 일정만 옮길 수 있어요.";
                    long start = resize ? sourceStart : input.optLong("startsAt");
                    long end = resize ? input.optLong("endsAt")
                            : start + endsAt(source) - sourceStart;
                    input = new JSONObject().put("id", copy ? "" : source.optString("id"))
                            .put("startsAt", start).put("endsAt", end);
                    copyMission(source, input);
                }
                String id = input.optString("id");
                String title = input.optString("title").trim();
                String instruction = input.optString("instruction").trim();
                String question = input.optString("question").trim();
                String preset = input.optString("preset", "custom");
                if (title.isEmpty() || title.length() > 60 || instruction.isEmpty() || instruction.length() > 160
                        || question.isEmpty() || question.length() > 240) return "일정과 사진 조건을 확인해 주세요.";
                JSONObject current = id.isEmpty() ? null : eventIn(events, id);
                if (!id.isEmpty() && current == null) return "일정을 찾을 수 없어요.";
                if (current != null && current.optBoolean("done")) return "완료한 일정은 수정할 수 없어요.";

                JSONObject repeat = input.optJSONObject("repeat");
                JSONArray slots = input.optJSONArray("occurrences");
                if (repeat != null) {
                    String kind = repeat.optString("kind");
                    if (!(kind.equals("daily") || kind.equals("weekly") || kind.equals("monthly"))
                            || slots == null || slots.length() == 0 || slots.length() > MAX_SERIES_OCCURRENCES) {
                        return "반복 일정과 종료일을 확인해 주세요.";
                    }
                } else slots = new JSONArray().put(input);
                boolean following = current != null && input.optBoolean("following");
                List<String> removed = new ArrayList<>();
                if (following) events = retainEvents(events, current, true, true, removed);
                String seriesId = repeat == null ? "" : current == null ? "" : current.optString("seriesId");
                if (repeat != null && seriesId.isEmpty()) seriesId = UUID.randomUUID().toString();
                long now = System.currentTimeMillis();
                long previousStart = 0;
                for (int i = 0; i < slots.length(); i++) {
                    JSONObject slot = slots.getJSONObject(i);
                    long start = slot.optLong("startsAt");
                    long end = slot.optLong("endsAt", start + 2_700_000L);
                    if (!validSlot(start, end) || start <= previousStart)
                        return "일정 시간은 24시간 이내로 설정해 주세요.";
                    previousStart = start;
                    JSONObject row = i == 0 ? current : null;
                    boolean reschedule = row == null || row.optLong("startsAt") != start;
                    if (row == null) {
                        row = new JSONObject().put("id", UUID.randomUUID().toString());
                        events.put(row);
                    }
                    row.put("title", title).put("instruction", instruction).put("question", question)
                            .put("preset", preset).put("startsAt", start).put("endsAt", end);
                    if (input.has("autoMission")) row.put("autoMission", input.optBoolean("autoMission"));
                    if (reschedule) resetSchedule(row, start, now);
                    if (repeat != null) row.put("seriesId", seriesId).put("seriesAt", start).put("repeat", repeat);
                    else if (following) {
                        row.remove("seriesId");
                        row.remove("seriesAt");
                        row.remove("repeat");
                    }
                }
                if (!write(context, events)) return "일정을 저장하지 못했어요.";
                for (String removedId : removed) cancel(context, removedId);
                if (current != null && current.optLong("notifiedAt") == 0) cancelNotification(context, id);
                rearmLocked(context, events);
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
            if (event == null || event.optBoolean("done")
                    || event.optLong("startsAt", event.optLong("dueAt")) > System.currentTimeMillis())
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
                event.remove("backdated");
                days.put(day, used + 1);
                if (!prefs.edit().putString("events", events.toString()).putString("snooze_days", days.toString()).commit())
                    return "미루기를 저장하지 못했어요.";
                cancelNotification(context, id);
                rearmLocked(context, events);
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
                rearmLocked(context, events);
                return "";
            } catch (JSONException error) { return "사진 판독 결과를 저장하지 못했어요."; }
        }
    }

    static String remove(Context context, String id, boolean following) {
        synchronized (LOCK) {
            JSONArray events = read(context);
            if (FocusService.enabled() && activeId(context) != null) return "사진 미션을 먼저 확인해 주세요.";
            JSONObject anchor = eventIn(events, id);
            if (anchor == null) return "일정을 찾을 수 없어요.";
            List<String> removed = new ArrayList<>();
            JSONArray remaining = retainEvents(events, anchor, following, false, removed);
            if (!write(context, remaining)) return "일정을 삭제하지 못했어요.";
            for (String removedId : removed) cancel(context, removedId);
            rearmLocked(context, remaining);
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

    static PendingIntent captureIntent(Context context, String id) {
        Intent intent = new Intent(context, MainActivity.class).setAction(CAPTURE).setData(uri("capture", id))
                .putExtra(EXTRA_ID, id).addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent fireIntent(Context context, String id, long due, int flags) {
        Intent intent = new Intent(context, AlarmReceiver.class).setAction(FIRE).setData(uri("fire", id))
                .putExtra(EXTRA_ID, id).putExtra(EXTRA_DUE, due);
        return PendingIntent.getBroadcast(context, 0, intent, flags | PendingIntent.FLAG_IMMUTABLE);
    }

    private static boolean canNotify(JSONObject event) {
        return !event.optBoolean("done") && !event.optBoolean("backdated") && event.optLong("notifiedAt") == 0;
    }

    private static void arm(Context context, JSONObject event) {
        if (!exactAllowed(context) || !canNotify(event)) return;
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
        synchronized (LOCK) { rearmLocked(context, read(context), true); }
    }

    private static void rearmLocked(Context context, JSONArray events) {
        rearmLocked(context, events, false);
    }

    private static void rearmLocked(Context context, JSONArray events, boolean force) {
        if (!exactAllowed(context)) return;
        long now = System.currentTimeMillis();
        SharedPreferences prefs = preferences(context);
        Set<String> previous = prefs.getStringSet("armed_slots", null);
        List<JSONObject> pending = new ArrayList<>();
        Set<String> known = new HashSet<>();
        for (int i = 0; i < events.length(); i++) {
            JSONObject row = events.optJSONObject(i);
            if (row == null) continue;
            if (previous == null) known.add(row.optString("id"));
            long due = row.optLong("dueAt");
            if (canNotify(row) && due > 0
                    && now - due <= LATE_WINDOW) pending.add(row);
        }
        pending.sort(Comparator.comparingLong(row -> row.optLong("dueAt")));
        Set<String> armed = new HashSet<>();
        Set<String> activeIds = new HashSet<>();
        for (int i = 0; i < Math.min(MAX_ARMED_ALARMS, pending.size()); i++) {
            JSONObject row = pending.get(i);
            String id = row.optString("id");
            String slot = id + ":" + row.optLong("dueAt");
            if (force || previous == null || !previous.contains(slot)) arm(context, row);
            armed.add(slot);
            activeIds.add(id);
        }
        if (previous != null) {
            for (String slot : previous) {
                int separator = slot.indexOf(':');
                if (separator > 0) known.add(slot.substring(0, separator));
            }
        }
        for (String id : known)
            if (!activeIds.contains(id)) cancelAlarm(context, id);
        if (!armed.equals(previous)) prefs.edit().putStringSet("armed_slots", armed).apply();
    }

    static void fire(Context context, String id, long due) {
        synchronized (LOCK) {
            JSONArray events = read(context);
            JSONObject event = eventIn(events, id);
            long now = System.currentTimeMillis();
            if (event == null || !canNotify(event) || event.optLong("dueAt") != due
                    || now < due || now - due > LATE_WINDOW
                    || !AlarmReceiver.notificationsAllowed(context)) return;
            try {
                event.put("notifiedAt", due);
                if (write(context, events)) {
                    AlarmReceiver.notifyOnce(context, event);
                    rearmLocked(context, events);
                }
            } catch (JSONException ignored) { /* Invalid records do not trigger alarms. */ }
        }
    }

    static void cancelNotification(Context context, String id) {
        NotificationManager notifications = context.getSystemService(NotificationManager.class);
        if (notifications != null) notifications.cancel(id, 1);
    }

    private static void cancelAlarm(Context context, String id) {
        PendingIntent intent = fireIntent(context, id, 0, PendingIntent.FLAG_NO_CREATE);
        if (intent != null) {
            AlarmManager manager = context.getSystemService(AlarmManager.class);
            if (manager != null) manager.cancel(intent);
            intent.cancel();
        }
    }

    private static void cancel(Context context, String id) {
        cancelAlarm(context, id);
        cancelNotification(context, id);
    }
}
