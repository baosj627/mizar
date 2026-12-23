package org.mizar.playground;
import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;
public class MizarAccessibilityPolicyTest {
    @Test public void acceptsBoundedUnicodeWithoutChangingCallerText() {
        for (String text : new String[]{"Mizar", "开阳😀", "第一行\n第二行\r\t", " a "}) assertEquals(text, MizarAccessibilityPolicy.announcement(Map.of("text", text)));
        assertEquals(1024, MizarAccessibilityPolicy.announcement(Map.of("text", "x".repeat(1024))).length());
    }
    @Test public void rejectsBlankControlsSurrogatesAndExcessText() {
        for (String text : new String[]{"", " \n\t", "\u00a0\u2000\ufeff", "\0", "\u0001", "\u0085", "\ud800", "\udc00", "x".repeat(1025)})
            assertThrows(IllegalArgumentException.class, () -> MizarAccessibilityPolicy.announcement(Map.of("text", text)));
    }
    @Test public void requiresExactFieldAndStringInsteadOfCoercing() {
        assertThrows(IllegalArgumentException.class, () -> MizarAccessibilityPolicy.announcement(Collections.emptyMap()));
        assertThrows(IllegalArgumentException.class, () -> MizarAccessibilityPolicy.announcement(Map.of("text", 1)));
        assertThrows(IllegalArgumentException.class, () -> MizarAccessibilityPolicy.announcement(Map.of("text", "ok", "bundleName", "foreign")));
        Map<String,Object> nullValue = new HashMap<>(); nullValue.put("text", null); assertThrows(IllegalArgumentException.class, () -> MizarAccessibilityPolicy.announcement(nullValue));
    }
}
