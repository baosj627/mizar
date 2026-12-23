package org.mizar.playground;

import org.junit.Test;
import org.mizar.tasks.AndroidNativeTasks;
import org.mizar.tasks.NativeTaskCoordinator;
import java.lang.reflect.Method;
import java.nio.charset.StandardCharsets;
import java.util.Map;
import static org.junit.Assert.*;

/** The actual production digest function, without Android SQLite/Filesystem ports. */
public class MizarNativeDigestTest {
    @SuppressWarnings("unchecked")
    private Map<String, Object> digest(String value) throws Exception {
        Method method = Class.forName("org.mizar.tasks.AndroidDigestBackend").getDeclaredMethod("hashTask", byte[].class, NativeTaskCoordinator.Control.class); method.setAccessible(true);
        return (Map<String, Object>)method.invoke(null, value.getBytes(StandardCharsets.UTF_8), new NativeTaskCoordinator.Control());
    }
    @Test public void knownSha256VectorsAndBackendAreReal() throws Exception {
        assertEquals("e3b0c44298fc1c149afbf4c8996fb92427ae41e4649b934ca495991b7852b855", digest("").get("hash"));
        Map<String, Object> result = digest("abc");
        assertEquals("ba7816bf8f01cfea414140de5dae2223b00361a396177a9cb410ff61f20015ad", result.get("hash"));
        assertEquals(3, result.get("size")); assertEquals("android-threadpool", result.get("backend")); assertEquals("sha256", result.get("type"));
        assertEquals(10, digest("中文😀").get("size"));
    }
}
