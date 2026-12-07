package kr.turn.alarm;

import android.app.AlarmManager;
import android.app.PendingIntent;
import android.appwidget.AppWidgetManager;
import android.appwidget.AppWidgetProvider;
import android.content.ComponentName;
import android.content.Context;
import android.content.Intent;
import android.content.SharedPreferences;
import android.view.View;
import android.widget.RemoteViews;

import org.json.JSONArray;
import org.json.JSONObject;

import java.time.Instant;
import java.time.LocalDate;
import java.time.ZoneId;
import java.time.format.DateTimeFormatter;
import java.util.ArrayList;
import java.util.Comparator;
import java.util.List;
import java.util.Locale;

public final class PhotoWidget extends AppWidgetProvider {
    private static final String REFRESH = "kr.turn.alarm.widget.REFRESH";
    private static final String PREVIOUS = "kr.turn.alarm.widget.PREVIOUS";
    private static final String NEXT = "kr.turn.alarm.widget.NEXT";
    private static final DateTimeFormatter TIME = DateTimeFormatter.ofPattern("HH:mm", Locale.KOREA);

    static void scheduleChanged(Context context) {
        if (widgetIds(context).length > 0) context.sendBroadcast(command(context, REFRESH));
    }

    @Override public void onUpdate(Context context, AppWidgetManager manager, int[] ids) {
        refresh(context, AppWidgetManager.INVALID_APPWIDGET_ID, 0);
    }

    @Override public void onReceive(Context context, Intent intent) {
        super.onReceive(context, intent);
        String action = intent.getAction();
        if (REFRESH.equals(action) || Intent.ACTION_TIME_CHANGED.equals(action)
                || Intent.ACTION_TIMEZONE_CHANGED.equals(action)) {
            refresh(context, AppWidgetManager.INVALID_APPWIDGET_ID, 0);
        } else if (PREVIOUS.equals(action) || NEXT.equals(action)) {
            int id = intent.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID);
            refresh(context, id, NEXT.equals(action) ? 1 : -1);
        }
    }

    @Override public void onDeleted(Context context, int[] ids) {
        SharedPreferences.Editor prefs = preferences(context).edit();
        for (int id : ids) prefs.remove(selectionKey(id));
        prefs.apply();
    }

    @Override public void onDisabled(Context context) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms != null) alarms.cancel(refreshIntent(context));
    }

    private static int[] widgetIds(Context context) {
        return AppWidgetManager.getInstance(context).getAppWidgetIds(new ComponentName(context, PhotoWidget.class));
    }

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("firstcut_widget", Context.MODE_PRIVATE);
    }

    private static String selectionKey(int widgetId) {
        return "mission_" + widgetId;
    }

    private static Intent command(Context context, String action) {
        return new Intent(context, PhotoWidget.class).setAction(action);
    }

    private static PendingIntent refreshIntent(Context context) {
        return PendingIntent.getBroadcast(context, 0, command(context, REFRESH), PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent pageIntent(Context context, int widgetId, String action) {
        return PendingIntent.getBroadcast(context, widgetId,
                command(context, action).putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId),
                PendingIntent.FLAG_UPDATE_CURRENT | PendingIntent.FLAG_IMMUTABLE);
    }

    private static PendingIntent homeIntent(Context context) {
        Intent intent = new Intent(context, MainActivity.class)
                .addFlags(Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        return PendingIntent.getActivity(context, 0, intent, PendingIntent.FLAG_IMMUTABLE);
    }

    private static void refresh(Context context, int changedId, int movement) {
        int[] ids = widgetIds(context);
        if (ids.length == 0) return;

        long now = System.currentTimeMillis();
        ZoneId zone = ZoneId.systemDefault();
        LocalDate today = Instant.ofEpochMilli(now).atZone(zone).toLocalDate();
        long dayStart = today.atStartOfDay(zone).toInstant().toEpochMilli();
        long dayEnd = today.plusDays(1).atStartOfDay(zone).toInstant().toEpochMilli();
        long nextUpdate = dayEnd;
        List<JSONObject> pending = new ArrayList<>();
        JSONArray events = Schedule.eventSnapshot(context);
        for (int i = 0; i < events.length(); i++) {
            JSONObject row = events.optJSONObject(i);
            if (row == null || row.optBoolean("done")) continue;
            long start = row.optLong("startsAt");
            long end = Schedule.endsAt(row);
            if (start <= 0 || end <= dayStart || start >= dayEnd) continue;
            pending.add(row);
            if (start > now) nextUpdate = Math.min(nextUpdate, start);
            if (end > now) nextUpdate = Math.min(nextUpdate, end);
        }
        pending.sort(Comparator.comparingInt((JSONObject row) -> priority(row, now))
                .thenComparingLong(row -> row.optLong("startsAt")));

        AppWidgetManager manager = AppWidgetManager.getInstance(context);
        SharedPreferences prefs = preferences(context);
        for (int id : ids) {
            int index = selectedIndex(pending, prefs.getString(selectionKey(id), ""));
            if (id == changedId && !pending.isEmpty()) {
                index = Math.max(0, Math.min(pending.size() - 1, index + movement));
                prefs.edit().putString(selectionKey(id), pending.get(index).optString("id")).apply();
            }
            manager.updateAppWidget(id, widgetViews(context, id, pending, index, now, zone));
        }
        scheduleBoundary(context, nextUpdate);
    }

    private static int priority(JSONObject row, long now) {
        if (row.optLong("startsAt") > now) return 2;
        return now < Schedule.endsAt(row) ? 0 : 1;
    }

    private static int selectedIndex(List<JSONObject> rows, String id) {
        for (int i = 0; i < rows.size(); i++) {
            if (id.equals(rows.get(i).optString("id"))) return i;
        }
        return 0;
    }

    private static RemoteViews widgetViews(Context context, int widgetId, List<JSONObject> rows, int index, long now, ZoneId zone) {
        RemoteViews views = new RemoteViews(context.getPackageName(), R.layout.firstcut_widget);
        PendingIntent home = homeIntent(context);
        views.setOnClickPendingIntent(R.id.widget_brand, home);
        views.setViewVisibility(R.id.widget_previous, index > 0 ? View.VISIBLE : View.INVISIBLE);
        views.setViewVisibility(R.id.widget_next, index + 1 < rows.size() ? View.VISIBLE : View.INVISIBLE);
        views.setViewVisibility(R.id.widget_page, rows.size() > 1 ? View.VISIBLE : View.INVISIBLE);
        if (rows.isEmpty()) {
            views.setTextViewText(R.id.widget_title, "오늘 남은 미션이 없어요");
            views.setTextViewText(R.id.widget_time, "");
            views.setTextViewText(R.id.widget_capture, "첫컷 열기");
            views.setOnClickPendingIntent(R.id.widget_capture, home);
            return views;
        }

        JSONObject row = rows.get(index);
        String id = row.optString("id");
        long start = row.optLong("startsAt");
        boolean ready = start <= now;
        String state = ready ? (now < Schedule.endsAt(row) ? "지금" : "촬영 가능") : "예정";
        String range = TIME.format(Instant.ofEpochMilli(start).atZone(zone)) + "–"
                + TIME.format(Instant.ofEpochMilli(Schedule.endsAt(row)).atZone(zone));
        views.setTextViewText(R.id.widget_title, row.optString("title"));
        views.setTextViewText(R.id.widget_time, state + " · " + range);
        views.setTextViewText(R.id.widget_page, (index + 1) + " / " + rows.size());
        views.setTextViewText(R.id.widget_capture, ready ? "사진 찍기" : "일정 보기");
        views.setOnClickPendingIntent(R.id.widget_previous, pageIntent(context, widgetId, PREVIOUS));
        views.setOnClickPendingIntent(R.id.widget_next, pageIntent(context, widgetId, NEXT));
        views.setOnClickPendingIntent(R.id.widget_capture, ready ? Schedule.captureIntent(context, id) : Schedule.openIntent(context, id));
        return views;
    }

    private static void scheduleBoundary(Context context, long when) {
        AlarmManager alarms = context.getSystemService(AlarmManager.class);
        if (alarms == null) return;
        PendingIntent refresh = refreshIntent(context);
        if (Schedule.exactAllowed(context)) {
            try {
                alarms.setExact(AlarmManager.RTC, when, refresh);
                return;
            } catch (SecurityException ignored) { /* Permission can change between check and scheduling. */ }
        }
        alarms.set(AlarmManager.RTC, when, refresh);
    }
}
