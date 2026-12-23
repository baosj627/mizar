package org.mizar.playground;

import static org.junit.Assert.*;
import org.junit.Test;

/** Runs against each generated flavor/build-type BuildConfig, not a mock identity. */
public class BuildVariantContractTest {
    @Test public void productHasItsOwnInstallIdentityWithoutForkingTheHostNamespace() {
        if (!"app".equals(BuildConfig.FLAVOR) && !"explorer".equals(BuildConfig.FLAVOR)) {
            fail("Unknown Mizar product flavor: " + BuildConfig.FLAVOR);
        }
        String configuredIdentity = System.getProperty("mizar.expectedApplicationId");
        assertNotNull("Gradle must supply the configured product identity", configuredIdentity);
        assertEquals(configuredIdentity, BuildConfig.APPLICATION_ID);
        assertEquals("org.mizar.playground", MainActivity.class.getPackage().getName());
    }

    @Test public void releaseProductNeverUsesTheConfiguredOrIntentDevelopmentUrl() {
        if (!BuildConfig.DEBUG) {
            assertEquals("", BuildConfig.MIZAR_DEV_URL);
            assertEquals(DevBundlePolicy.ASSET_NAME, DevBundlePolicy.select(BuildConfig.DEBUG,
                    "http://localhost:4311/main.lynx.bundle", BuildConfig.MIZAR_DEV_URL));
        } else {
            assertEquals("http://localhost:4311/main.lynx.bundle", DevBundlePolicy.select(BuildConfig.DEBUG,
                    "http://localhost:4311/main.lynx.bundle", BuildConfig.MIZAR_DEV_URL));
        }
    }
}
