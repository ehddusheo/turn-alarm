package kr.turn.alarm;

import android.accessibilityservice.AccessibilityService;
import android.app.KeyguardManager;
import android.content.Context;
import android.content.Intent;
import android.os.PowerManager;
import android.os.SystemClock;
import android.provider.Settings;
import android.telecom.TelecomManager;
import android.view.accessibility.AccessibilityEvent;

public final class FocusService extends AccessibilityService {
    private static volatile FocusService connected;
    private static volatile String missionCamera;
    private String foreground;
    private long lastLaunch;

    static boolean available() { return true; }

    static void openSettings(Context context) {
        context.startActivity(new Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS));
    }

    static boolean enabled() { return connected != null; }

    static void setMissionCamera(String packageName) { missionCamera = packageName; }

    static void onAlarm() {
        FocusService service = connected;
        if (service != null) service.guardForeground();
    }

    @Override protected void onServiceConnected() { connected = this; }

    @Override public void onDestroy() {
        if (connected == this) connected = null;
        super.onDestroy();
    }

    @Override public void onInterrupt() {}

    @Override public void onAccessibilityEvent(AccessibilityEvent event) {
        CharSequence name = event.getPackageName();
        if (name == null) return;
        foreground = name.toString();
        guardForeground();
    }

    private boolean canStayIn(String name) {
        if (getPackageName().equals(name) || "com.android.systemui".equals(name)
                || "android".equals(name) || "com.android.settings".equals(name)
                || "com.android.phone".equals(name) || "com.android.server.telecom".equals(name)
                || "com.samsung.android.incallui".equals(name)
                || "com.android.emergency".equals(name) || "com.google.android.dialer".equals(name)
                || "com.samsung.android.dialer".equals(name)) return true;
        TelecomManager telecom = getSystemService(TelecomManager.class);
        return name != null && (name.equals(missionCamera)
                || (telecom != null && name.equals(telecom.getDefaultDialerPackage())));
    }

    private void guardForeground() {
        KeyguardManager keyguard = getSystemService(KeyguardManager.class);
        PowerManager power = getSystemService(PowerManager.class);
        if ((keyguard != null && keyguard.isKeyguardLocked())
                || (power != null && !power.isInteractive()) || canStayIn(foreground)) return;
        String id = Schedule.activeId(this);
        if (id == null) return;
        long now = SystemClock.elapsedRealtime();
        if (now - lastLaunch < 400) return;
        lastLaunch = now;
        Intent intent = new Intent(this, MainActivity.class).setAction(Schedule.OPEN)
                .putExtra(Schedule.EXTRA_ID, id)
                .addFlags(Intent.FLAG_ACTIVITY_NEW_TASK | Intent.FLAG_ACTIVITY_CLEAR_TOP | Intent.FLAG_ACTIVITY_SINGLE_TOP);
        startActivity(intent);
    }
}
