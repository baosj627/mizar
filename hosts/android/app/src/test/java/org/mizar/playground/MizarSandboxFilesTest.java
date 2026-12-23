package org.mizar.playground;

import org.junit.Test;
import static org.junit.Assert.*;
import java.lang.reflect.InvocationTargetException;
import java.lang.reflect.Method;

/** Real production validators; filesystem integration remains separate device evidence. */
public class MizarSandboxFilesTest {
    private int size(String value) throws Exception {
        Method method = MizarSandboxFiles.class.getDeclaredMethod("base64Size", String.class); method.setAccessible(true);
        try { return (Integer)method.invoke(null, value); } catch (InvocationTargetException error) { throw (Exception)error.getCause(); }
    }
    @Test public void acceptsExactUnicodeLogicalPaths() throws Exception {
        assertEquals("notes/中文😀.txt", MizarSandboxFiles.logicalPath("notes/中文😀.txt"));
        assertEquals("x".repeat(80), MizarSandboxFiles.logicalPath("x".repeat(80)));
    }
    @Test public void rejectsTraversalSchemesControlsAndSurrogates() {
        for (String path : new String[]{"", "/a", "a/", "a//b", "a/../b", "a/./b", "C:a", "https:x", "a\\b", " a", "a/\uFEFFb", "a\u0085b", "\uD800", "\uDC00", "中".repeat(27)}) {
            try { MizarSandboxFiles.logicalPath(path); fail(path); } catch (Exception expected) { }
        }
    }
    @Test public void canonicalBase64IncludesEmptyAndBinary() throws Exception {
        assertEquals(0, size("")); assertEquals(1, size("AA==")); assertEquals(2, size("AP8=")); assertEquals(3, size("////"));
    }
    @Test public void rejectsPaddingBitsAndWhitespace() {
        for (String value : new String[]{"AA", "AAA", "====", "AA=A", "AB==", "AAB=", "AA-_", "AA==\n", " AA=="}) {
            try { size(value); fail(value); } catch (Exception expected) { }
        }
    }
    @Test public void fullSizeBase64UsesBoundedLinearValidation() throws Exception {
        assertEquals(2097152, size("AAAA".repeat(699050) + "AAA="));
        try { size("AAAA".repeat(699051)); fail(); } catch (Exception expected) { }
    }
    @Test public void appendMergesDecodedBytesInsteadOfConcatenatingPaddedBase64() throws Exception {
        assertArrayEquals(new byte[]{0, (byte)255, 1}, MizarSandboxFiles.mergeBase64("AA==", "/wE="));
        assertArrayEquals(new byte[]{0}, MizarSandboxFiles.mergeBase64("", "AA=="));
        assertArrayEquals(new byte[0], MizarSandboxFiles.mergeBase64("", ""));
        try { MizarSandboxFiles.mergeBase64("AAAA".repeat(699050) + "AAA=", "AA=="); fail(); } catch (Exception expected) { }
    }
}
