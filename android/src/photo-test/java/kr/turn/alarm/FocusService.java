package kr.turn.alarm;

import android.content.Context;

final class FocusService {
    private FocusService() {}

    static boolean available() { return false; }
    static void openSettings(Context context) {}
    static boolean enabled() { return false; }
    static void setMissionCamera(String packageName) {}
    static void onAlarm() {}
}
