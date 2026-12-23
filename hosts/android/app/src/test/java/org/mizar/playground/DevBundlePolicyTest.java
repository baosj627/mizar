package org.mizar.playground;

import static org.junit.Assert.*;
import org.junit.Test;

public class DevBundlePolicyTest {
    @Test public void releaseAlwaysLoadsAssetAndIgnoresUrlInputs() {
        assertEquals("main.lynx.bundle", DevBundlePolicy.select(false,
                "https://example.com/bundle", "http://localhost:3000/main.lynx.bundle"));
    }

    @Test public void debugDefaultsToAsset() {
        assertEquals("main.lynx.bundle", DevBundlePolicy.select(true, null, ""));
    }

    @Test public void debugLauncherUsesLastReadyButReleaseAndExplicitUrlsNeverSelectIt() {
        DevBundlePolicy.CacheProbe forbidden = () -> { throw new AssertionError("Unexpected cache read"); };
        assertEquals(DevBundlePolicy.CACHED_DEVELOPMENT, DevBundlePolicy.select(true, null, "", () -> true));
        assertEquals(DevBundlePolicy.ASSET_NAME, DevBundlePolicy.select(true, " ", " ", () -> false));
        assertEquals(DevBundlePolicy.ASSET_NAME, DevBundlePolicy.select(false, null, "", forbidden));
        String local = "http://127.0.0.1:4311/main.lynx.bundle";
        assertEquals(local, DevBundlePolicy.select(true, local, "", forbidden));
        assertEquals(local, DevBundlePolicy.select(true, null, local, forbidden));
    }

    @Test public void acceptsLocalServerAndIntentOverride() {
        String local = "http://192.168.1.25:3000/main.lynx.bundle";
        assertEquals(local, DevBundlePolicy.select(true, local, "http://localhost:3000/main.lynx.bundle"));
        DevBundlePolicy.requireLocalDevUrl("http://10.0.2.2:3000/main.lynx.bundle");
        DevBundlePolicy.requireLocalDevUrl("http://127.0.0.1:3000/main.lynx.bundle");
        DevBundlePolicy.requireLocalDevUrl("http://[::1]:3000/main.lynx.bundle");
        DevBundlePolicy.requireLocalDevUrl("https://172.16.0.5/main.lynx.bundle");
    }

    @Test public void rejectsPublicHostsCredentialsNonHttpAndInvalidPrivateAddresses() {
        String[] invalid = {"https://example.com/bundle", "http://8.8.8.8/bundle",
                "http://user:secret@localhost/bundle", "file:///tmp/bundle",
                "http://192.168.1.999/bundle", "http://172.32.1.1/bundle",
                "http://127.0.0.1.example.com/bundle", "http://localhost/bundle#fragment"};
        for (String url : invalid) {
            try {
                DevBundlePolicy.requireLocalDevUrl(url);
                fail("Accepted invalid URL: " + url);
            } catch (IllegalArgumentException expected) { }
        }
    }
}
