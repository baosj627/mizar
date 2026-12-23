package org.mizar.playground;

import org.junit.Test;
import static org.junit.Assert.*;

/** Executes production policy compiled against the actual public Android SDK.
 * Does not launch OS UI, request permissions, or prove device availability. */
public class MizarSystemSettingsPolicyTest {
    @Test public void reusesNineteenPublicOriginalCategoryActions() {
        String[][] cases = {
            {"app", "android.settings.APPLICATION_DETAILS_SETTINGS"},
            {"wifi", "android.settings.WIFI_SETTINGS"},
            {"wireless", "android.settings.WIRELESS_SETTINGS"},
            {"location", "android.settings.LOCATION_SOURCE_SETTINGS"},
            {"security", "android.settings.SECURITY_SETTINGS"},
            {"lock-password", "android.settings.SECURITY_SETTINGS"},
            {"bluetooth", "android.settings.BLUETOOTH_SETTINGS"},
            {"data-roaming", "android.settings.DATA_ROAMING_SETTINGS"},
            {"date", "android.settings.DATE_SETTINGS"},
            {"display", "android.settings.DISPLAY_SETTINGS"},
            {"notifications", "android.settings.APP_NOTIFICATION_SETTINGS"},
            {"sound", "android.settings.SOUND_SETTINGS"},
            {"storage", "android.settings.INTERNAL_STORAGE_SETTINGS"},
            {"battery-optimization", "android.settings.IGNORE_BATTERY_OPTIMIZATION_SETTINGS"},
            {"nfc", "android.settings.NFC_SETTINGS"},
            {"device", "android.settings.DEVICE_INFO_SETTINGS"},
            {"vpn", "android.settings.VPN_SETTINGS"},
            {"accessibility", "android.settings.ACCESSIBILITY_SETTINGS"},
            {"development", "android.settings.APPLICATION_DEVELOPMENT_SETTINGS"}
        };
        for (String[] entry : cases) assertEquals(entry[0], entry[1], MizarSystemSettingsPolicy.action(entry[0], 35));
    }
    @Test public void notificationVersionGateNeverFallsBackToApplicationDetails() {
        for (int sdk : new int[]{23, 24, 25}) {
            try { MizarSystemSettingsPolicy.action("notifications", sdk); fail("Expected explicit unsupported"); }
            catch (UnsupportedOperationException expected) { }
        }
        assertEquals("android.settings.APP_NOTIFICATION_SETTINGS", MizarSystemSettingsPolicy.action("notifications", 26));
    }
    @Test public void supportedPublicEntriesRemainAvailableAtHostMinimum() {
        for (String section : new String[]{"app", "wifi", "wireless", "location", "security", "lock-password", "bluetooth", "data-roaming", "date", "display", "sound", "storage", "battery-optimization", "nfc", "device", "vpn", "accessibility", "development"}) assertNotNull(MizarSystemSettingsPolicy.action(section, 23));
    }
    @Test public void hiddenTetherSettingsLiteralIsNotPromotedToAPublicAPI() {
        for (int sdk : new int[]{23, 26, 35, 37}) {
            try { MizarSystemSettingsPolicy.action("hotspot", sdk); fail("Expected no public hotspot entry"); }
            catch (UnsupportedOperationException expected) { }
        }
    }
    @Test public void unknownAndNoncanonicalCategoriesNeverChooseADefaultHandler() {
        for (String section : new String[]{null, "", "WIFI", "wifi ", "date\n", "wifi-settings", "application", "invented"}) {
            try { MizarSystemSettingsPolicy.action(section, 35); fail("Expected invalid category"); }
            catch (IllegalArgumentException expected) { }
        }
    }
}
