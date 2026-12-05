package kr.turn.alarm;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

import java.time.YearMonth;

final class PhotoUsage {
    private static final Object LOCK = new Object();

    private PhotoUsage() {}

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("hankan_photo_usage", Context.MODE_PRIVATE);
    }

    private static JSONObject read(SharedPreferences prefs) {
        try { return new JSONObject(prefs.getString("months", "{}")); }
        catch (JSONException error) { return new JSONObject(); }
    }

    static String snapshot(Context context) {
        synchronized (LOCK) {
            try {
                return new JSONObject().put("currentMonth", YearMonth.now().toString())
                        .put("months", read(preferences(context))).toString();
            } catch (JSONException error) { throw new IllegalStateException(error); }
        }
    }

    static void record(Context context, JSONObject usage, boolean registration) {
        if (usage == null) return;
        String model = usage.optString("model");
        if (!model.matches("[a-zA-Z0-9][a-zA-Z0-9._-]{0,99}")) return;
        synchronized (LOCK) {
            try {
                SharedPreferences prefs = preferences(context);
                JSONObject months = read(prefs);
                String month = YearMonth.now().toString();
                JSONObject models = months.optJSONObject(month);
                if (models == null) {
                    models = new JSONObject();
                    months.put(month, models);
                }
                JSONObject summary = models.optJSONObject(model);
                if (summary == null) {
                    summary = new JSONObject();
                    models.put(model, summary);
                }
                add(summary, registration ? "registrations" : "photos", 1);
                add(summary, "input", Math.max(0, usage.optLong("input")));
                add(summary, "output", Math.max(0, usage.optLong("output")));
                long cost = usage.optLong("usdNanos", -1);
                if (cost >= 0) add(summary, "usdNanos", cost);
                else add(summary, "unpriced", 1);
                prefs.edit().putString("months", months.toString()).apply();
            } catch (JSONException ignored) { /* A statistics write does not change a photo decision. */ }
        }
    }

    private static void add(JSONObject summary, String name, long value) throws JSONException {
        summary.put(name, summary.optLong(name) + value);
    }
}
