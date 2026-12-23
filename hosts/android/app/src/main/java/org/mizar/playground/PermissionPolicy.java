// Android mappings derived from mizar MizarAppRuntimeModule / MizarRuntimePermissionPolicy.
package org.mizar.playground;
import java.util.Arrays;
import java.util.Collections;
import java.util.List;
import java.util.Set;

/** Public permission scopes and Android API branches; no hardware or OS prompt in this policy. */
final class PermissionPolicy {
    static final List<String> NAMES = Collections.unmodifiableList(Arrays.asList("camera", "microphone", "photos", "location", "notifications", "videos", "photos-add-only",
            "location-when-in-use", "contacts", "calendar", "calendar-write-only", "calendar-full-access", "reminders", "speech", "app-tracking-transparency",
            "bluetooth", "bluetooth-scan", "bluetooth-connect", "bluetooth-advertise"));
    static String[] permissions(String name, int sdk) {
        switch (name) {
            case "camera": return new String[]{"android.permission.CAMERA"};
            case "microphone": case "speech": return new String[]{"android.permission.RECORD_AUDIO"};
            case "location": case "location-when-in-use": return new String[]{"android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"};
            case "notifications": return sdk >= 33 ? new String[]{"android.permission.POST_NOTIFICATIONS"} : new String[0];
            case "photos":
                return sdk >= 34 ? new String[]{"android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO", "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"}
                        : sdk >= 33 ? new String[]{"android.permission.READ_MEDIA_IMAGES", "android.permission.READ_MEDIA_VIDEO"} : new String[]{"android.permission.READ_EXTERNAL_STORAGE"};
            case "videos": return sdk >= 34 ? new String[]{"android.permission.READ_MEDIA_VIDEO", "android.permission.READ_MEDIA_VISUAL_USER_SELECTED"}
                    : sdk >= 33 ? new String[]{"android.permission.READ_MEDIA_VIDEO"} : new String[]{"android.permission.READ_EXTERNAL_STORAGE"};
            case "contacts": return new String[]{"android.permission.READ_CONTACTS", "android.permission.WRITE_CONTACTS"};
            case "calendar": case "calendar-full-access": return new String[]{"android.permission.READ_CALENDAR", "android.permission.WRITE_CALENDAR"};
            case "calendar-write-only": return new String[]{"android.permission.WRITE_CALENDAR"};
            case "bluetooth": case "bluetooth-connect": return new String[]{sdk >= 31 ? "android.permission.BLUETOOTH_CONNECT" : "android.permission.BLUETOOTH"};
            case "bluetooth-scan": return new String[]{sdk >= 31 ? "android.permission.BLUETOOTH_SCAN" : "android.permission.ACCESS_FINE_LOCATION"};
            case "bluetooth-advertise": return new String[]{sdk >= 31 ? "android.permission.BLUETOOTH_ADVERTISE" : "android.permission.BLUETOOTH_ADMIN"};
            default: return null;
        }
    }
    static boolean requestSupported(String name, int sdk, int target, Set<String> declared) {
        String[] values = permissions(name, sdk);
        if (values == null || values.length == 0 || ("notifications".equals(name) && target < 33)) return false;
        if (sdk < 31 && Arrays.asList("bluetooth", "bluetooth-connect", "bluetooth-advertise").contains(name)) return false;
        return declared.containsAll(Arrays.asList(values));
    }
    static boolean isLocation(String name) { return "location".equals(name) || "location-when-in-use".equals(name); }
    // shouldShowRequestPermissionRationale is false both before the first request and after a fixed denial.
    // Remember an actual denial, not just a dispatch: cancelled sheets and expired one-time grants are retryable.
    static boolean canRequestLocation(boolean previouslyDenied, boolean showsRationale) {
        return !previouslyDenied || showsRationale;
    }
}
