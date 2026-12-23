package org.mizar.playground;

import android.provider.Settings;

/**
 * Adapted from mizar MizarAppRuntimeModule's 20 setting categories, without its
 * pre-26 notification fallback or non-public tether-settings literal.
 * Uses only public Android Settings actions; no permission is requested and no
 * setting is changed. https://developer.android.com/reference/android/provider/Settings
 */
final class MizarSystemSettingsPolicy {
    private MizarSystemSettingsPolicy() {}

    static String action(String section, int sdk) {
        if (section == null) throw new IllegalArgumentException("Unknown settings section");
        switch (section) {
            case "app": return Settings.ACTION_APPLICATION_DETAILS_SETTINGS;
            case "wifi": return Settings.ACTION_WIFI_SETTINGS;
            case "wireless": return Settings.ACTION_WIRELESS_SETTINGS;
            case "location": return Settings.ACTION_LOCATION_SOURCE_SETTINGS;
            case "security":
            // The original password entry opens the public security category,
            // not an undocumented password sub-page or password-change dialog.
            case "lock-password": return Settings.ACTION_SECURITY_SETTINGS;
            case "bluetooth": return Settings.ACTION_BLUETOOTH_SETTINGS;
            case "data-roaming": return Settings.ACTION_DATA_ROAMING_SETTINGS;
            case "date": return Settings.ACTION_DATE_SETTINGS;
            case "display": return Settings.ACTION_DISPLAY_SETTINGS;
            case "notifications":
                if (sdk < 26) throw new UnsupportedOperationException("Notification settings require API 26");
                return Settings.ACTION_APP_NOTIFICATION_SETTINGS;
            case "sound": return Settings.ACTION_SOUND_SETTINGS;
            case "storage": return Settings.ACTION_INTERNAL_STORAGE_SETTINGS;
            case "battery-optimization": return Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS;
            case "nfc": return Settings.ACTION_NFC_SETTINGS;
            case "device": return Settings.ACTION_DEVICE_INFO_SETTINGS;
            case "vpn": return Settings.ACTION_VPN_SETTINGS;
            case "accessibility": return Settings.ACTION_ACCESSIBILITY_SETTINGS;
            case "development": return Settings.ACTION_APPLICATION_DEVELOPMENT_SETTINGS;
            case "hotspot":
                // ACTION_TETHER_SETTINGS is @hide/@SystemApi in Android's
                // actual SDK source. A literal would not make it a public API.
                throw new UnsupportedOperationException("Hotspot has no public settings action");
            default: throw new IllegalArgumentException("Unknown settings section");
        }
    }
}
