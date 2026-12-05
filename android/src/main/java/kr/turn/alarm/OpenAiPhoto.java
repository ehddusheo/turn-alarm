package kr.turn.alarm;

import android.content.Context;
import android.content.SharedPreferences;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.IOException;
import java.io.InputStream;
import java.io.OutputStream;
import java.net.URI;
import java.net.URL;
import java.nio.charset.StandardCharsets;

import javax.net.ssl.HttpsURLConnection;

final class OpenAiPhoto {
    private static final int MAX_REPLY = 4096;
    private static final int MAX_JPEG = 1_300_000;

    private OpenAiPhoto() {}

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("hankan_photo_provider", Context.MODE_PRIVATE);
    }

    static String server(Context context) {
        return preferences(context).getString("server", "");
    }

    static boolean clear(Context context) {
        return preferences(context).edit().clear().commit();
    }

    static JSONObject register(Context context, String address, String key) {
        try {
            URI origin = new URI(address.trim()).normalize();
            if (!"https".equalsIgnoreCase(origin.getScheme()) || origin.getHost() == null
                    || origin.getUserInfo() != null || origin.getQuery() != null || origin.getFragment() != null
                    || !(origin.getPath().isEmpty() || "/".equals(origin.getPath())))
                return error("invalid_server");
            if (!key.matches("sk-[a-zA-Z0-9_-]{20,500}")) return error("invalid_key");
            String server = "https://" + origin.getRawAuthority();
            JSONObject response = post(server + "/register", "", new JSONObject().put("key", key));
            String token = response.optString("token");
            if (!token.matches("hk1\\.[a-zA-Z0-9_-]{16}\\.[a-zA-Z0-9_-]{40,800}"))
                return response.has("error") ? response : error("invalid_reply");
            if (!preferences(context).edit().putString("server", server).putString("token", token).commit())
                return error("storage");
            return new JSONObject().put("connected", true);
        } catch (java.net.URISyntaxException exception) {
            return error("invalid_server");
        } catch (IOException | JSONException exception) {
            return error("network");
        }
    }

    static JSONObject verify(Context context, String eventId, String image) {
        SharedPreferences prefs = preferences(context);
        String server = prefs.getString("server", "");
        String token = prefs.getString("token", "");
        if (server.isEmpty() || token.isEmpty()) return error("unconfigured");
        if (image.length() > MAX_JPEG || !image.startsWith("/9j/")) return error("invalid_photo");
        JSONObject event = Schedule.photoCondition(context, eventId);
        if (event == null) return error("invalid_event");
        try {
            String preset = event.optString("preset", "custom");
            JSONObject payload = new JSONObject().put("image", image).put("preset", preset);
            if ("custom".equals(preset)) payload.put("condition", event.optString("question"));
            return post(server + "/verify", token, payload);
        } catch (IOException | JSONException exception) {
            return error("network");
        }
    }

    private static JSONObject post(String address, String token, JSONObject body) throws IOException, JSONException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(address).openConnection();
        try {
            connection.setConnectTimeout(6500);
            connection.setReadTimeout(22_000);
            connection.setInstanceFollowRedirects(false);
            connection.setRequestMethod("POST");
            connection.setRequestProperty("Content-Type", "application/json");
            connection.setRequestProperty("Accept", "application/json");
            if (!token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
            byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
            connection.setDoOutput(true);
            connection.setFixedLengthStreamingMode(bytes.length);
            try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            int status = connection.getResponseCode();
            boolean success = status == 200;
            try (InputStream input = success ? connection.getInputStream() : connection.getErrorStream()) {
                if (input == null) return error("network");
                byte[] buffer = new byte[1024];
                ByteArrayOutputStream received = new ByteArrayOutputStream();
                for (int count; (count = input.read(buffer)) != -1; ) {
                    if (received.size() + count > MAX_REPLY) return error("invalid_reply");
                    received.write(buffer, 0, count);
                }
                JSONObject result = new JSONObject(new String(received.toByteArray(), StandardCharsets.UTF_8));
                if (!success) return result.has("error") ? result : error("network");
                return result;
            }
        } finally { connection.disconnect(); }
    }

    private static JSONObject error(String reason) {
        try { return new JSONObject().put("error", reason); }
        catch (JSONException exception) { throw new IllegalStateException(exception); }
    }
}
