package org.mizar.playground;

import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;

/** Real native production policy, not Android vibration/hardware evidence. */
public class MizarHapticPolicyTest {
    @Test public void selectionAcceptsOnlyTheEmptyNativeObject() {
        assertEquals("selection", MizarHapticPolicy.type("selectionFeedback", Collections.emptyMap()));
        assertThrows(IllegalArgumentException.class, () -> MizarHapticPolicy.type("selectionFeedback", Map.of("type", "light")));
        assertThrows(IllegalArgumentException.class, () -> MizarHapticPolicy.type("selectionFeedback", null));
    }
    @Test public void notificationRequiresExactlyOneKnownString() {
        for (String type : new String[]{"success", "warning", "error"}) assertEquals(type, MizarHapticPolicy.type("notificationFeedback", Map.of("type", type)));
        for (Object type : Arrays.asList("", "light", "Success", "success\n", 1, true, null)) {
            Map<String, Object> args = new HashMap<>(); args.put("type", type);
            assertThrows(IllegalArgumentException.class, () -> MizarHapticPolicy.type("notificationFeedback", args));
        }
        assertThrows(IllegalArgumentException.class, () -> MizarHapticPolicy.type("notificationFeedback", Collections.emptyMap()));
        assertThrows(IllegalArgumentException.class, () -> MizarHapticPolicy.type("notificationFeedback", Map.of("type", "success", "repeat", true)));
        assertThrows(IllegalArgumentException.class, () -> MizarHapticPolicy.type("vibrateShort", Map.of("type", "success")));
    }
    @Test public void allWaveformsAreDistinctBoundedAndNonEmpty() {
        Set<String> values = new HashSet<>();
        for (String type : new String[]{"success", "warning", "error"}) {
            long[] pattern = MizarHapticPolicy.notificationPattern(type);
            assertEquals(0, pattern[0]); assertEquals(0, pattern.length % 2);
            long total = 0;
            for (int index = 0; index < pattern.length; index++) { assertTrue(pattern[index] >= 0); if (index % 2 == 1) assertTrue(pattern[index] > 0); total += pattern[index]; }
            assertTrue(total <= 600); assertTrue(values.add(Arrays.toString(pattern)));
        }
        assertThrows(IllegalArgumentException.class, () -> MizarHapticPolicy.notificationPattern("light"));
        assertThrows(IllegalArgumentException.class, () -> MizarHapticPolicy.notificationPattern(null));
    }
    @Test public void callerMutationCannotAlterANewDispatchPattern() {
        long[] first = MizarHapticPolicy.notificationPattern("success"); first[1] = 5000;
        assertArrayEquals(new long[]{0, 35, 65, 55}, MizarHapticPolicy.notificationPattern("success"));
    }
}
