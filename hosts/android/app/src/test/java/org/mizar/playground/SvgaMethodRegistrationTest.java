package org.mizar.playground;

import java.io.InputStream;
import java.nio.charset.StandardCharsets;
import org.junit.Test;
import static org.junit.Assert.*;
import static org.junit.Assume.assumeTrue;

/** Exercise the explicit SVGA invoker in the built variant. */
public class SvgaMethodRegistrationTest {
    @Test public void compiledInvokerIncludesSvgaBridgeCommand() throws Exception {
        assumeTrue(BuildConfig.MIZAR_MODULE_SVGA);
        String resource = "/org/mizar/playground/MizarSvgaUI$$MethodInvoker.class";
        try (InputStream bytes = getClass().getResourceAsStream(resource)) {
            assertNotNull("SVGA was enabled but its Lynx method invoker is missing", bytes);
            // The actual compiled dispatcher must reference the case/method in its constant pool.
            // Merely testing that MizarSvgaUI declares the method misses registration failures.
            assertTrue("Built Lynx invoker does not dispatch mizarSvga",
                    new String(bytes.readAllBytes(), StandardCharsets.ISO_8859_1).contains("mizarSvga"));
        }
    }
}
