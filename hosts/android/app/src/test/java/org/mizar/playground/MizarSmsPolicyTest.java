package org.mizar.playground;

import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;

/** Real production native input policy; no composer/device/send-success assertion. */
public class MizarSmsPolicyTest {
    private static Map<String, Object> args(Object to, Object body) {
        Map<String, Object> result = new LinkedHashMap<>(); result.put("to", to); result.put("body", body); return result;
    }
    @Test public void acceptsNormalizedRecipientsAndOptionalBody() {
        MizarSmsPolicy.Request request = MizarSmsPolicy.arguments(Collections.singletonMap("to", Arrays.asList("+8613000000000", "123", "0")));
        assertEquals(Arrays.asList("+8613000000000", "123", "0"), request.to); assertEquals("", request.body);
        assertEquals("你好\tMizar\n\r😀", MizarSmsPolicy.arguments(args(Collections.singletonList("1"), "你好\tMizar\n\r😀")).body);
    }
    @Test public void doesNotNormalizeArbitraryNativeValuesOrAllowUriInjection() {
        for (Object recipient : Arrays.asList("", " 1", "1 ", "+", "++1", "1-2", "(123)", "1;2", "1?body=secret", "1%3B2", "١٢", "１", "1\n", 123, null))
            assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(Collections.singletonList(recipient), "")));
        assertEquals("+" + "1".repeat(20), MizarSmsPolicy.arguments(args(Collections.singletonList("+" + "1".repeat(20)), "")).to.get(0));
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(Collections.singletonList("1".repeat(21)), "")));
    }
    @Test public void enforcesRecipientCountAndContainerAndBodyTypes() {
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(Collections.emptyList(), "")));
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(Arrays.asList("1", "2", "3", "4", "5", "6", "7", "8", "9", "10", "11"), "")));
        assertEquals(10, MizarSmsPolicy.arguments(args(Arrays.asList("1", "2", "3", "4", "5", "6", "7", "8", "9", "10"), "")).to.size());
        for (Object to : Arrays.asList("1", new String[]{"1"}, null, 42))
            assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(to, "")));
        for (Object body : Arrays.asList(null, 42, true, Collections.emptyList()))
            assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(Collections.singletonList("1"), body)));
    }
    @Test public void rejectsControlAndMalformedUnicodeAndHonorsUtf16Limit() {
        for (String body : new String[]{"\0", "\u0001", "\u000b", "\u000c", "\u001f", "\u007f", "\u0085", "\u009f", "\ud800", "\udc00", "\ud800x", "x\udc00"})
            assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(Collections.singletonList("1"), body)));
        assertEquals(10000, MizarSmsPolicy.arguments(args(Collections.singletonList("1"), "😀".repeat(5000))).body.length());
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(Collections.singletonList("1"), "a".repeat(10001))));
    }
    @Test public void rejectsUnknownFieldsMissingRecipientsAndNulls() {
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(null));
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(Collections.emptyMap()));
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(Collections.singletonMap("body", "hi")));
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(Map.of("to", Collections.singletonList("1"), "send", true)));
        assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(Map.of("to", Collections.singletonList("1"), "body", "", "attachment", "file")));
    }
    @Test public void snapshotsRecipientsAndCannotMutateAcceptedRequest() {
        List<String> to = new ArrayList<>(Arrays.asList("1", "+2"));
        MizarSmsPolicy.Request request = MizarSmsPolicy.arguments(args(to, "hi")); to.set(0, "invalid");
        assertEquals(Arrays.asList("1", "+2"), request.to);
        assertThrows(UnsupportedOperationException.class, () -> request.to.add("3"));
    }
    @Test public void rejectsUnboundedAndDeepWireBeforePlatformJsonParser() {
        assertTrue(MizarSmsPolicy.boundedWire("{\"to\":[\"1\"],\"body\":\"{[\\\"text\\\"]}\"}"));
        assertFalse(MizarSmsPolicy.boundedWire(null));
        assertFalse(MizarSmsPolicy.boundedWire("{\"to\":[[[\"1\"]]]}"));
        assertFalse(MizarSmsPolicy.boundedWire("[".repeat(20000) + "]".repeat(20000)));
        assertFalse(MizarSmsPolicy.boundedWire(" ".repeat(128 * 1024 + 1)));
        assertFalse(MizarSmsPolicy.boundedWire("{\"body\":\"unterminated}"));
    }
    @Test public void rejectsDuplicateCanonicalRecipientsAtNativeBoundary() {
        for (List<String> to : Arrays.asList(Arrays.asList("123", "123"), Arrays.asList("+8613000000000", "1", "+8613000000000")))
            assertThrows(IllegalArgumentException.class, () -> MizarSmsPolicy.arguments(args(to, "hi")));
        assertEquals(Arrays.asList("123", "+123"), MizarSmsPolicy.arguments(args(Arrays.asList("123", "+123"), "")).to);
        // No inferred country-code equivalence between local and international numbers.
    }
}
