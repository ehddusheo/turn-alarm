package kr.turn.alarm;

import android.Manifest;
import android.app.Activity;
import android.content.ClipData;
import android.content.Intent;
import android.content.pm.ApplicationInfo;
import android.content.pm.PackageManager;
import android.content.pm.ResolveInfo;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.Matrix;
import android.media.ExifInterface;
import android.net.Uri;
import android.os.Build;
import android.os.Bundle;
import android.provider.MediaStore;
import android.provider.Settings;
import android.util.Base64;
import android.webkit.JavascriptInterface;
import android.webkit.WebResourceRequest;
import android.webkit.WebResourceResponse;
import android.webkit.WebView;
import android.webkit.WebViewClient;

import org.json.JSONException;
import org.json.JSONObject;

import java.io.ByteArrayOutputStream;
import java.io.File;
import java.io.IOException;
import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import java.util.Collections;
import java.util.UUID;
import java.util.concurrent.atomic.AtomicReference;

public final class MainActivity extends Activity {
    private static final String HOST = "appassets.androidplatform.net";
    private static final String START_URL = "https://" + HOST + "/assets/index.html";
    private static final int CAMERA_REQUEST = 4;
    private static final int NOTIFICATION_REQUEST = 5;
    private static final int CALENDAR_REQUEST = 6;
    private WebView web;
    private final AtomicReference<String> launch = new AtomicReference<>();
    private volatile String photoResult;
    private volatile String calendarResult;
    private File capture;
    private String photoEventId;

    @Override public void onCreate(Bundle saved) {
        super.onCreate(saved);
        AlarmReceiver.createChannels(this);
        if (saved != null) {
            launch.set(saved.getString("launch"));
            photoEventId = saved.getString("photoEventId");
            String name = saved.getString("photoFile");
            if (name != null && name.matches("capture-[0-9a-f-]{36}\\.jpg")) capture = new File(getCacheDir(), name);
        } else {
            captureLaunch(getIntent());
            File[] old = getCacheDir().listFiles((directory, name) -> name.startsWith("capture-") && name.endsWith(".jpg"));
            if (old != null) for (File file : old) file.delete();
        }
        if ((getApplicationInfo().flags & ApplicationInfo.FLAG_DEBUGGABLE) != 0)
            WebView.setWebContentsDebuggingEnabled(true);
        web = new WebView(this);
        web.setBackgroundColor(0xfffaf7f6);
        web.getSettings().setJavaScriptEnabled(true);
        web.getSettings().setDomStorageEnabled(true);
        web.getSettings().setAllowFileAccess(false);
        web.getSettings().setAllowContentAccess(false);
        web.getSettings().setSupportMultipleWindows(false);
        web.addJavascriptInterface(new Bridge(), "TurnAndroid");
        web.setWebViewClient(new WebViewClient() {
            @Override public boolean shouldOverrideUrlLoading(WebView view, WebResourceRequest request) {
                return !request.isForMainFrame() || !START_URL.equals(request.getUrl().toString());
            }
            @Override public WebResourceResponse shouldInterceptRequest(WebView view, WebResourceRequest request) {
                Uri url = request.getUrl();
                String path = url.getPath();
                if (!"https".equals(url.getScheme()) || !HOST.equals(url.getHost()) || path == null
                        || !path.startsWith("/assets/") || path.contains("..")) return null;
                String asset = path.substring("/assets/".length());
                String mime = asset.endsWith(".html") ? "text/html" : asset.endsWith(".css") ? "text/css"
                        : (asset.endsWith(".js") || asset.endsWith(".mjs")) ? "application/javascript"
                        : asset.endsWith(".wasm") ? "application/wasm"
                        : asset.endsWith(".svg") ? "image/svg+xml"
                        : asset.endsWith(".woff2") ? "font/woff2"
                        : asset.endsWith(".json") ? "application/json" : "application/octet-stream";
                try {
                    String encoding = mime.startsWith("text/") || mime.equals("application/javascript")
                            || mime.equals("application/json") || mime.equals("image/svg+xml") ? "UTF-8" : null;
                    return new WebResourceResponse(mime, encoding, 200, "OK",
                            Collections.singletonMap("Cache-Control", "no-store"), getAssets().open(asset));
                } catch (IOException error) { return null; }
            }
        });
        setContentView(web);
        web.loadUrl(START_URL);
    }

    private void captureLaunch(Intent intent) {
        boolean camera = Schedule.CAPTURE.equals(intent.getAction());
        if (!camera && !Schedule.OPEN.equals(intent.getAction())) return;
        String id = intent.getStringExtra(Schedule.EXTRA_ID);
        if (id == null || !id.matches("[0-9a-f-]{36}")) return;
        if (camera && Schedule.photoCondition(this, id) == null) return;
        try { launch.set(new JSONObject().put("id", id).put("camera", camera).toString()); }
        catch (JSONException error) { throw new IllegalStateException(error); }
        if (camera) Schedule.cancelNotification(this, id);
    }

    @Override protected void onNewIntent(Intent intent) {
        super.onNewIntent(intent);
        setIntent(intent);
        captureLaunch(intent);
        web.evaluateJavascript("window.turnReadLaunch?.()", null);
    }

    @Override protected void onResume() {
        super.onResume();
        Schedule.rearm(this);
        if (web != null) web.evaluateJavascript("window.turnRefreshPermissions?.()", null);
    }

    @Override protected void onSaveInstanceState(Bundle out) {
        super.onSaveInstanceState(out);
        out.putString("launch", launch.get());
        out.putString("photoEventId", photoEventId);
        if (capture != null) out.putString("photoFile", capture.getName());
    }

    @Override public void onBackPressed() {
        web.evaluateJavascript("window.turnBack?.() || false", used -> {
            if ("false".equals(used)) super.onBackPressed();
        });
    }

    private void requestAlarmAccess() {
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            if (!getPreferences(0).getBoolean("asked_notifications", false) || shouldShowRequestPermissionRationale(Manifest.permission.POST_NOTIFICATIONS)) {
                getPreferences(0).edit().putBoolean("asked_notifications", true).apply();
                requestPermissions(new String[]{Manifest.permission.POST_NOTIFICATIONS}, NOTIFICATION_REQUEST);
            } else startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
            return;
        }
        if (!AlarmReceiver.notificationsAllowed(this)) {
            startActivity(new Intent(Settings.ACTION_APP_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()));
        } else if (!AlarmReceiver.channelAllowed(this)) {
            startActivity(new Intent(Settings.ACTION_CHANNEL_NOTIFICATION_SETTINGS).putExtra(Settings.EXTRA_APP_PACKAGE, getPackageName()).putExtra(Settings.EXTRA_CHANNEL_ID, AlarmReceiver.ALERTS));
        } else if (Build.VERSION.SDK_INT >= 31 && !Schedule.exactAllowed(this)) {
            startActivity(new Intent(Settings.ACTION_REQUEST_SCHEDULE_EXACT_ALARM, Uri.parse("package:" + getPackageName())));
        }
    }

    @Override public void onRequestPermissionsResult(int request, String[] permissions, int[] grants) {
        super.onRequestPermissionsResult(request, permissions, grants);
        if (request == NOTIFICATION_REQUEST) {
            Schedule.rearm(this);
            web.evaluateJavascript("window.turnRefreshPermissions?.()", null);
        }
    }

    private void capturePhoto(String id) {
        if (capture != null || !id.matches("[0-9a-f-]{36}")) return;
        try {
            capture = new File(getCacheDir(), "capture-" + UUID.randomUUID() + ".jpg");
            if (!capture.createNewFile()) throw new IOException();
            photoEventId = id;
            Uri uri = Uri.parse("content://kr.turn.alarm.photo/" + capture.getName());
            Intent camera = new Intent(MediaStore.ACTION_IMAGE_CAPTURE).putExtra(MediaStore.EXTRA_OUTPUT, uri)
                    .addFlags(Intent.FLAG_GRANT_WRITE_URI_PERMISSION | Intent.FLAG_GRANT_READ_URI_PERMISSION);
            camera.setClipData(ClipData.newRawUri("첫컷 사진", uri));
            ResolveInfo resolved = getPackageManager().resolveActivity(camera, PackageManager.MATCH_DEFAULT_ONLY);
            if (resolved != null) FocusService.setMissionCamera(resolved.activityInfo.packageName);
            startActivityForResult(camera, CAMERA_REQUEST);
        } catch (Exception error) {
            FocusService.setMissionCamera(null);
            if (capture != null) capture.delete();
            capture = null;
            photoEventId = null;
            deliverPhoto(id, null, "카메라를 열 수 없어요.");
        }
    }

    @Override protected void onActivityResult(int request, int result, Intent intent) {
        super.onActivityResult(request, result, intent);
        if (request == CALENDAR_REQUEST) {
            if (result == RESULT_OK && intent != null && intent.getData() != null) readCalendar(intent.getData());
            return;
        }
        if (request != CAMERA_REQUEST) return;
        FocusService.setMissionCamera(null);
        if (capture == null) return;
        File file = capture;
        String id = photoEventId;
        capture = null;
        photoEventId = null;
        if (result != RESULT_OK) {
            file.delete();
            deliverPhoto(id, null, "");
            return;
        }
        new Thread(() -> {
            try { deliverPhoto(id, encodePhoto(file), ""); }
            catch (Exception error) { deliverPhoto(id, null, "사진을 읽을 수 없어요. 다시 찍어 주세요."); }
            finally { file.delete(); }
        }, "turn-photo").start();
    }

    private void pickCalendar() {
        if (FocusService.enabled() && Schedule.activeId(this) != null) return;
        Intent picker = new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE).setType("*/*");
        try { startActivityForResult(picker, CALENDAR_REQUEST); }
        catch (android.content.ActivityNotFoundException ignored) { deliverCalendar("", "파일 앱을 열 수 없어요."); }
    }

    private void readCalendar(Uri uri) {
        new Thread(() -> {
            try (InputStream input = getContentResolver().openInputStream(uri)) {
                if (input == null) throw new IOException();
                ByteArrayOutputStream output = new ByteArrayOutputStream();
                byte[] buffer = new byte[8192];
                int count;
                while ((count = input.read(buffer)) != -1) {
                    if (output.size() + count > 2_000_000) {
                        deliverCalendar("", "2 MB 이하의 캘린더 파일을 선택해 주세요.");
                        return;
                    }
                    output.write(buffer, 0, count);
                }
                deliverCalendar(new String(output.toByteArray(), StandardCharsets.UTF_8), "");
            } catch (IOException | SecurityException error) {
                deliverCalendar("", "캘린더 파일을 읽을 수 없어요.");
            }
        }, "hankan-import").start();
    }

    private void deliverCalendar(String data, String error) {
        runOnUiThread(() -> {
            if (isDestroyed()) return;
            try { calendarResult = new JSONObject().put("data", data).put("error", error).toString(); }
            catch (JSONException ignored) { return; }
            web.evaluateJavascript("window.turnReadCalendar?.()", null);
        });
    }

    private static String encodePhoto(File file) throws IOException {
        BitmapFactory.Options options = new BitmapFactory.Options();
        options.inJustDecodeBounds = true;
        BitmapFactory.decodeFile(file.getAbsolutePath(), options);
        if (options.outWidth < 1 || options.outHeight < 1) throw new IOException("Invalid photo");
        options.inSampleSize = 1;
        while (Math.max(options.outWidth, options.outHeight) / (options.inSampleSize * 2) >= 1180)
            options.inSampleSize *= 2;
        options.inJustDecodeBounds = false;
        Bitmap image = BitmapFactory.decodeFile(file.getAbsolutePath(), options);
        if (image == null) throw new IOException("Camera did not return a photo");
        Matrix rotation = new Matrix();
        ExifInterface exif = new ExifInterface(file.getAbsolutePath());
        int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
        switch (orientation) {
            case ExifInterface.ORIENTATION_FLIP_HORIZONTAL: rotation.postScale(-1, 1); break;
            case ExifInterface.ORIENTATION_ROTATE_180: rotation.postRotate(180); break;
            case ExifInterface.ORIENTATION_FLIP_VERTICAL: rotation.postScale(1, -1); break;
            case ExifInterface.ORIENTATION_TRANSPOSE: rotation.postScale(-1, 1); rotation.postRotate(270); break;
            case ExifInterface.ORIENTATION_ROTATE_90: rotation.postRotate(90); break;
            case ExifInterface.ORIENTATION_TRANSVERSE: rotation.postScale(-1, 1); rotation.postRotate(90); break;
            case ExifInterface.ORIENTATION_ROTATE_270: rotation.postRotate(270); break;
            default: break;
        }
        float scale = Math.min(1f, 1180f / Math.max(image.getWidth(), image.getHeight()));
        rotation.postScale(scale, scale);
        Bitmap corrected = Bitmap.createBitmap(image, 0, 0, image.getWidth(), image.getHeight(), rotation, true);
        ByteArrayOutputStream output = new ByteArrayOutputStream();
        try {
            if (!corrected.compress(Bitmap.CompressFormat.JPEG, 89, output)) throw new IOException("Photo encoding failed");
            return Base64.encodeToString(output.toByteArray(), Base64.NO_WRAP);
        } finally {
            if (corrected != image) corrected.recycle();
            image.recycle();
        }
    }

    private void deliverPhoto(String id, String jpeg, String error) {
        runOnUiThread(() -> {
            if (isDestroyed()) return;
            try { photoResult = new JSONObject().put("id", id).put("jpeg", jpeg).put("error", error).toString(); }
            catch (JSONException ignored) { return; }
            web.evaluateJavascript("window.turnReadCamera?.()", null);
        });
    }

    private void deliverOpenAi(int request, JSONObject result) {
        runOnUiThread(() -> {
            if (isDestroyed() || web == null) return;
            web.evaluateJavascript("window.turnOpenAiResult?.(" + request + "," + JSONObject.quote(result.toString()) + ")", null);
        });
    }

    public final class Bridge {
        @JavascriptInterface public boolean focusAvailable() { return FocusService.available(); }
        @JavascriptInterface public boolean focusEnabled() { return FocusService.enabled(); }
        @JavascriptInterface public String activeGateId() {
            String id = FocusService.enabled() ? Schedule.activeId(MainActivity.this) : null;
            return id == null ? "" : id;
        }
        @JavascriptInterface public void setupFocus() {
            runOnUiThread(() -> FocusService.openSettings(MainActivity.this));
        }
        @JavascriptInterface public void pickCalendar() { runOnUiThread(MainActivity.this::pickCalendar); }
        @JavascriptInterface public String takeCalendarResult() {
            String result = calendarResult;
            calendarResult = null;
            return result;
        }
        @JavascriptInterface public String snapshot() { return Schedule.snapshot(MainActivity.this); }
        @JavascriptInterface public String save(String event) { return Schedule.edit(MainActivity.this, event); }
        @JavascriptInterface public String remove(String id) { return Schedule.remove(MainActivity.this, id, false); }
        @JavascriptInterface public String removeFuture(String id) { return Schedule.remove(MainActivity.this, id, true); }
        @JavascriptInterface public String snooze(String id) { return Schedule.snooze(MainActivity.this, id); }
        @JavascriptInterface public String snoozeUsage() { return Schedule.snoozeUsage(MainActivity.this); }
        @JavascriptInterface public String setSnoozeLimit(int limit) { return Schedule.setSnoozeLimit(MainActivity.this, limit); }
        @JavascriptInterface public String openAiServer() { return OpenAiPhoto.server(MainActivity.this); }
        @JavascriptInterface public String openAiUsage() { return PhotoUsage.snapshot(MainActivity.this); }

        @JavascriptInterface public boolean clearOpenAi() {
            return (!FocusService.enabled() || Schedule.activeId(MainActivity.this) == null) && OpenAiPhoto.clear(MainActivity.this);
        }
        @JavascriptInterface public void activateBeta(int request, String code) {
            if (FocusService.enabled() && Schedule.activeId(MainActivity.this) != null) return;
            new Thread(() -> deliverOpenAi(request, OpenAiPhoto.activate(MainActivity.this, code)), "hankan-activate-beta").start();
        }
        @JavascriptInterface public void verifyOpenAi(int request, String id, String jpeg) {
            new Thread(() -> deliverOpenAi(request, OpenAiPhoto.verify(MainActivity.this, id, jpeg)), "hankan-openai-verify").start();
        }
        @JavascriptInterface public String complete(String id) { return Schedule.complete(MainActivity.this, id); }
        @JavascriptInterface public boolean notificationsAllowed() { return AlarmReceiver.notificationsAllowed(MainActivity.this) && AlarmReceiver.channelAllowed(MainActivity.this); }
        @JavascriptInterface public boolean exactAllowed() { return Schedule.exactAllowed(MainActivity.this); }
        @JavascriptInterface public void setupAlarms() { runOnUiThread(MainActivity.this::requestAlarmAccess); }
        @JavascriptInterface public void takePhoto(String id) { runOnUiThread(() -> capturePhoto(id)); }
        @JavascriptInterface public String takeLaunch() { return launch.getAndSet(null); }
        @JavascriptInterface public String takePhotoResult() { String result = photoResult; photoResult = null; return result; }
    }
}
