package org.mizar.playground;

import static org.junit.Assert.*;
import java.io.IOException;
import java.util.Arrays;
import org.junit.Test;

public class DevBundleCacheIdentityTest {
    private static final String MODULES = "0123456789abcdef0123456789abcdef0123456789abcdef0123456789abcdef";
    private static byte[] digest(String app, String env, String profile, String pkg, String modules, long version, long updated) throws IOException {
        return DevBundleCacheIdentity.digest(app, env, profile, pkg, modules, version, updated);
    }
    @Test public void ordinaryRestartKeepsTheSameScope() throws Exception {
        assertArrayEquals(digest("mizar.app", "development", "app", "org.mizar.app", MODULES, 1, 1720000000000L),
                digest("mizar.app", "development", "app", "org.mizar.app", MODULES, 1, 1720000000000L));
    }
    @Test public void everyIdentityDimensionPreventsUsingAnotherBase() throws Exception {
        byte[] base = digest("mizar.app", "development", "app", "org.mizar.app", MODULES, 1, 1720000000000L);
        byte[][] changed = {
            digest("different.app", "development", "app", "org.mizar.app", MODULES, 1, 1720000000000L),
            digest("mizar.app", "production", "app", "org.mizar.app", MODULES, 1, 1720000000000L),
            digest("mizar.app", "development", "explorer", "org.mizar.app", MODULES, 1, 1720000000000L),
            digest("mizar.app", "development", "app", "org.mizar.explorer", MODULES, 1, 1720000000000L),
            digest("mizar.app", "development", "app", "org.mizar.app", MODULES.replace('a', 'b'), 1, 1720000000000L),
            digest("mizar.app", "development", "app", "org.mizar.app", MODULES, 2, 1720000000000L),
            digest("mizar.app", "development", "app", "org.mizar.app", MODULES, 1, 1720000000001L),
        };
        for (byte[] value : changed) assertFalse(Arrays.equals(base, value));
    }
    @Test public void missingOrUntrustedMetadataCannotShareAUniversalFallbackScope() throws Exception {
        for (String app : new String[] {null, "", "app\nother"}) {
            try { digest(app, "development", "app", "org.mizar.app", MODULES, 1, 1); fail(); } catch (IOException expected) {}
        }
        try { digest("mizar.app", "development", "app", "org.mizar.app", "", 1, 1); fail(); } catch (IOException expected) {}
        try { digest("mizar.app", "development", "app", "org.mizar.app", MODULES, 1, 0); fail(); } catch (IOException expected) {}
    }
}
