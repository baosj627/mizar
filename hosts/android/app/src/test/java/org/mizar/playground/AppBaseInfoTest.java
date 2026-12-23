package org.mizar.playground;

import static org.junit.Assert.*;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

/** Actual production policy via a metadata port; no assertion of installed-device acceptance. */
public class AppBaseInfoTest {
    @Test public void actualSnapshotIsReturnedWithoutFrameworkNamespaceOrConfiguredVersion() {
        Map<?, ?> data = data(AppBaseInfo.perform("{}", () -> new AppBaseInfo.Snapshot(
                "example.installed.product", "真实安装名", "9.7.3-beta", 4294967298L)));
        assertEquals("android", data.get("platform")); assertEquals("example.installed.product", data.get("appId"));
        assertEquals("真实安装名", data.get("appName")); assertEquals("9.7.3-beta", data.get("appVersion"));
        assertEquals("4294967298", data.get("appVersionCode")); assertEquals(5, data.size());
    }

    @Test public void unknownFieldsTypesMalformedObjectsAndOversizedPayloadNeverQueryThePort() {
        for (String payload : new String[]{null, "", "[]", "null", "true", "1", "\"{}\"", "{\"x\":1}", "{\"appId\":null}",
                "{,}", "{}{}", "{}x", "{/*comment*/}", "{\u00a0}", "\uFEFF{}", "{}" + " ".repeat(4095)}) {
            assertCode("INVALID_ARGUMENT", AppBaseInfo.perform(payload, () -> { throw new AssertionError("must not query metadata"); }));
        }
        for (String payload : new String[]{"{}", " { \t\r\n }\r\n", "{" + " ".repeat(4094) + "}"}) assertTrue(AppBaseInfo.emptyArguments(payload));
    }

    @Test public void missingFieldsRemainNullButNumericZeroIsAnObservedVersion() {
        Map<?, ?> empty = data(AppBaseInfo.perform("{}", () -> new AppBaseInfo.Snapshot(null, " ", "", null)));
        for (String field : new String[]{"appId", "appName", "appVersion", "appVersionCode"}) assertNull(empty.get(field));
        assertEquals("0", data(AppBaseInfo.perform("{}", () -> new AppBaseInfo.Snapshot("id", "name", "  observed  ", 0L))).get("appVersionCode"));
        assertEquals("  observed  ", data(AppBaseInfo.perform("{}", () -> new AppBaseInfo.Snapshot("id", "name", "  observed  ", 0L))).get("appVersion"));
    }

    @Test public void packageManagerFailuresAreTypedAndDoNotLeakExceptionPaths() {
        Map<String, Object> result = AppBaseInfo.perform("{}", () -> { throw new IllegalStateException("/private/install/path credential"); });
        assertCode("SYSTEM_ERROR", result); assertFalse(result.toString().contains("/private")); assertFalse(result.toString().contains("credential"));
        assertCode("SYSTEM_ERROR", AppBaseInfo.perform("{}", () -> null));
        assertCode("RESOURCE_EXHAUSTED", AppBaseInfo.perform("{}", () -> { throw new OutOfMemoryError("/private"); }));
    }

    @Test public void api23To27NeverReadTheApi28LongMethodAndApi28PlusNeverReadLegacy() {
        AtomicInteger legacy = new AtomicInteger(), modern = new AtomicInteger();
        for (int sdk : new int[]{23, 24, 27}) assertEquals(123, AppBaseInfo.versionCode(sdk, () -> { legacy.incrementAndGet(); return 123; }, () -> { throw new AssertionError("API 28 call on older OS"); }));
        for (int sdk : new int[]{28, 29, 35}) assertEquals(4294967298L, AppBaseInfo.versionCode(sdk, () -> { throw new AssertionError("legacy code truncated"); }, () -> { modern.incrementAndGet(); return 4294967298L; }));
        assertEquals(3, legacy.get()); assertEquals(3, modern.get());
    }

    private static Map<?, ?> data(Map<String, Object> result) { assertFalse(result.toString(), result.containsKey("error")); return (Map<?, ?>) result.get("data"); }
    private static void assertCode(String code, Map<String, Object> result) { assertNull(result.get("data")); assertEquals(code, ((Map<?, ?>) result.get("error")).get("code")); }
}
