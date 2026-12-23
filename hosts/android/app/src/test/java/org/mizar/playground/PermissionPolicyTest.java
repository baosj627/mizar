package org.mizar.playground;
import static org.junit.Assert.*;
import java.util.Arrays;
import java.util.HashSet;
import java.util.Set;
import org.junit.Test;
public class PermissionPolicyTest {
    @Test public void bothLocationAliasesCanPromptUntilARealNonRetryableDenial() {
        assertTrue(PermissionPolicy.isLocation("location")); assertTrue(PermissionPolicy.isLocation("location-when-in-use"));
        assertFalse(PermissionPolicy.isLocation("camera"));
        assertTrue(PermissionPolicy.canRequestLocation(false, false)); // first request or expired one-time grant
        assertTrue(PermissionPolicy.canRequestLocation(true, true)); // ordinary retryable denial
        assertFalse(PermissionPolicy.canRequestLocation(true, false)); // settings required
    }
    @Test public void hasAll19NamesAndNeverMapsAppleOnlyScopesToAnEmptyGrant() {
        assertEquals(19, PermissionPolicy.NAMES.size());
        for (String name : Arrays.asList("photos-add-only", "reminders", "app-tracking-transparency")) {
            assertNull(PermissionPolicy.permissions(name, 35)); assertFalse(PermissionPolicy.requestSupported(name, 35, 35, new HashSet<>()));
        }
        assertNull(PermissionPolicy.permissions("private", 35));
    }
    @Test public void mediaApiBranchesKeepCombinedPhotosAndVideoOnlyScopeSeparate() {
        assertArrayEquals(new String[]{"android.permission.READ_EXTERNAL_STORAGE"}, PermissionPolicy.permissions("videos", 32));
        assertArrayEquals(new String[]{"android.permission.READ_MEDIA_VIDEO"}, PermissionPolicy.permissions("videos", 33));
        assertEquals(3, PermissionPolicy.permissions("photos", 34).length); assertEquals(2, PermissionPolicy.permissions("videos", 34).length);
        assertEquals("android.permission.READ_MEDIA_VISUAL_USER_SELECTED", PermissionPolicy.permissions("videos", 34)[1]);
    }
    @Test public void bluetooth31UsesRealScopesAndLegacyNormalPermissionsAreCheckOnly() {
        assertArrayEquals(new String[]{"android.permission.BLUETOOTH_CONNECT"}, PermissionPolicy.permissions("bluetooth", 31));
        assertArrayEquals(new String[]{"android.permission.BLUETOOTH_SCAN"}, PermissionPolicy.permissions("bluetooth-scan", 31));
        assertArrayEquals(new String[]{"android.permission.ACCESS_FINE_LOCATION"}, PermissionPolicy.permissions("bluetooth-scan", 30));
        assertFalse(PermissionPolicy.requestSupported("bluetooth-connect", 30, 35, Set.of("android.permission.BLUETOOTH")));
        assertTrue(PermissionPolicy.requestSupported("bluetooth-scan", 30, 35, Set.of("android.permission.ACCESS_FINE_LOCATION")));
    }
    @Test public void contactsCalendarAndEveryRuntimePromptRequireActualHostDeclarations() {
        assertArrayEquals(new String[]{"android.permission.READ_CONTACTS", "android.permission.WRITE_CONTACTS"}, PermissionPolicy.permissions("contacts", 23));
        assertArrayEquals(new String[]{"android.permission.WRITE_CALENDAR"}, PermissionPolicy.permissions("calendar-write-only", 23));
        assertFalse(PermissionPolicy.requestSupported("contacts", 35, 35, Set.of("android.permission.READ_CONTACTS")));
        assertTrue(PermissionPolicy.requestSupported("contacts", 35, 35, Set.of("android.permission.READ_CONTACTS", "android.permission.WRITE_CONTACTS")));
        for (String name : PermissionPolicy.NAMES) assertFalse(PermissionPolicy.requestSupported(name, 35, 35, Set.of()));
    }
    @Test public void notificationsNeverPretendAnEmptyRuntimeRequestSucceededBeforeApi33() {
        assertEquals(0, PermissionPolicy.permissions("notifications", 32).length);
        assertFalse(PermissionPolicy.requestSupported("notifications", 32, 35, Set.of("android.permission.POST_NOTIFICATIONS")));
        assertFalse(PermissionPolicy.requestSupported("notifications", 33, 32, Set.of("android.permission.POST_NOTIFICATIONS")));
        assertTrue(PermissionPolicy.requestSupported("notifications", 33, 35, Set.of("android.permission.POST_NOTIFICATIONS")));
    }
}
