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
    private static final String DIRECTORY = "https://ehddusheo.github.io/turn-alarm/server/provider.json";
    private static final String SUPABASE = "https://oliqosufwcubqaqugodf.supabase.co/functions/v1/hankan-photo";
    private static final int MAX_REPLY = 4096;
    private static final int MAX_JPEG = 1_300_000;

    private OpenAiPhoto() {}

    private static SharedPreferences preferences(Context context) {
        return context.getSharedPreferences("hankan_beta_access", Context.MODE_PRIVATE);
    }

    static String server(Context context) {
        return preferences(context).getString("server", "");
    }

    static boolean clear(Context context) {
        return preferences(context).edit().clear().commit();
    }

    static JSONObject activate(Context context, String code) {
        if (!code.matches("hc1\\.[A-Za-z0-9_-]{24,64}")) return error("invalid_invite");
        try {
            String address = request(DIRECTORY, "", null).optString("origin");
            String server = origin(address);
            if (server == null) return error("directory");
            JSONObject response = request(server + "/beta/status", code, new JSONObject());
            if (!response.optBoolean("active")) return response.has("error") ? response : error("invalid_reply");
            if (!preferences(context).edit().putString("server", server).putString("token", code).commit())
                return error("storage");
            return response;
        } catch (java.net.URISyntaxException | IOException | JSONException exception) {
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
            JSONObject response = request(server + "/beta/verify", token, payload);
            PhotoUsage.record(context, response.optJSONObject("usage"), false);
            return response;
        } catch (IOException | JSONException exception) {
            return error("network");
        }
    }

    private static String origin(String address) throws java.net.URISyntaxException {
        if (SUPABASE.equals(address)) return SUPABASE;
        URI url = new URI(address.trim()).normalize();
        if (!"https".equalsIgnoreCase(url.getScheme()) || url.getHost() == null
                || url.getUserInfo() != null || url.getQuery() != null || url.getFragment() != null
                || !(url.getPath().isEmpty() || "/".equals(url.getPath()))) return null;
        String server = "https://" + url.getRawAuthority();
        return server.matches("https://[a-z0-9.-]+\\.workers\\.dev") ? server : null;
    }

    private static JSONObject request(String address, String token, JSONObject body) throws IOException, JSONException {
        HttpsURLConnection connection = (HttpsURLConnection) new URL(address).openConnection();
        try {
            connection.setConnectTimeout(6500);
            connection.setReadTimeout(22_000);
            connection.setInstanceFollowRedirects(false);
            connection.setUseCaches(false);
            connection.setRequestMethod(body == null ? "GET" : "POST");
            connection.setRequestProperty("Accept", "application/json");
            if (!token.isEmpty()) connection.setRequestProperty("Authorization", "Bearer " + token);
            if (body != null) {
                connection.setRequestProperty("Content-Type", "application/json");
                byte[] bytes = body.toString().getBytes(StandardCharsets.UTF_8);
                connection.setDoOutput(true);
                connection.setFixedLengthStreamingMode(bytes.length);
                try (OutputStream output = connection.getOutputStream()) { output.write(bytes); }
            }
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
