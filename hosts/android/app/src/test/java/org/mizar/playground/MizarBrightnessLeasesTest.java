package org.mizar.playground;

import org.junit.Test;
import static org.junit.Assert.*;

/** Runs the production coordinator with a fallible window port; no OS mutation. */
public class MizarBrightnessLeasesTest {
    private static final class Port implements MizarBrightnessLeases.Port {
        float value = -1; int writes; boolean fail;
        public float read() { return value; }
        public void write(float next) { if (fail) throw new IllegalStateException("OS failure"); value = next; writes++; }
    }
    @Test public void separateBrokersAndOwnersRestoreOnlyTheTopLease() {
        Object window = new Object(); Port port = new Port();
        MizarBrightnessLeases.set(window, "broker-a:same", .2f, port);
        MizarBrightnessLeases.set(window, "broker-b:same", .8f, port);
        MizarBrightnessLeases.restore(window, "unknown", port); assertEquals(.8f, port.value, 0);
        MizarBrightnessLeases.restore(window, "broker-b:same", port); assertEquals(.2f, port.value, 0);
        MizarBrightnessLeases.restore(window, "broker-a:same", port); assertEquals(-1f, port.value, 0);
    }
    @Test public void retiringNonTopOwnerDoesNotOverwriteAnotherOwner() {
        Object window = new Object(); Port port = new Port();
        MizarBrightnessLeases.set(window, "a", .2f, port); MizarBrightnessLeases.set(window, "b", .8f, port);
        int count = port.writes; MizarBrightnessLeases.restore(window, "a", port);
        assertEquals(count, port.writes); assertEquals(.8f, port.value, 0);
        MizarBrightnessLeases.restore(window, "b", port); assertEquals(-1f, port.value, 0);
    }
    @Test public void updatingAnOwnerMovesItToTheTopWithoutReplacingOriginalBaseline() {
        Object window = new Object(); Port port = new Port(); port.value = .3f;
        MizarBrightnessLeases.set(window, "a", .2f, port); MizarBrightnessLeases.set(window, "b", .8f, port); MizarBrightnessLeases.set(window, "a", .5f, port);
        MizarBrightnessLeases.restore(window, "a", port); assertEquals(.8f, port.value, 0);
        MizarBrightnessLeases.restore(window, "b", port); assertEquals(.3f, port.value, 0);
    }
    @Test public void observableForeignChangesCannotBeRestoredByAnyStaleOwner() {
        Object window = new Object(); Port port = new Port();
        MizarBrightnessLeases.set(window, "a", .2f, port); MizarBrightnessLeases.set(window, "b", .8f, port); port.value = .4f;
        int count = port.writes; MizarBrightnessLeases.restore(window, "b", port); MizarBrightnessLeases.restore(window, "a", port);
        assertEquals(count, port.writes); assertEquals(.4f, port.value, 0);
        MizarBrightnessLeases.set(window, "a", .9f, port); MizarBrightnessLeases.restore(window, "a", port); assertEquals(.4f, port.value, 0);
    }
    @Test public void failedWritesDoNotAcquireAndFailedRestoreCanBeRetriedByItsOwner() {
        Object window = new Object(); Port port = new Port(); port.fail = true;
        try { MizarBrightnessLeases.set(window, "a", .2f, port); fail(); } catch (IllegalStateException expected) { }
        port.fail = false; MizarBrightnessLeases.restore(window, "a", port); assertEquals(0, port.writes);
        MizarBrightnessLeases.set(window, "a", .2f, port); port.fail = true;
        try { MizarBrightnessLeases.restore(window, "a", port); fail(); } catch (IllegalStateException expected) { }
        port.fail = false; MizarBrightnessLeases.restore(window, "a", port); assertEquals(-1f, port.value, 0);
    }
    @Test public void fractionsAndSentinelAreStrictAndDifferentWindowsAreIndependent() {
        assertTrue(MizarBrightnessLeases.valid(-1)); assertTrue(MizarBrightnessLeases.valid(0)); assertTrue(MizarBrightnessLeases.valid(1));
        for (float value : new float[]{Float.NaN, Float.POSITIVE_INFINITY, -2, -.5f, 2}) assertFalse(MizarBrightnessLeases.valid(value));
        Object first = new Object(), second = new Object(); Port a = new Port(), b = new Port();
        MizarBrightnessLeases.set(first, "same", .2f, a); MizarBrightnessLeases.set(second, "same", .8f, b);
        MizarBrightnessLeases.restore(first, "same", a); assertEquals(-1, a.value, 0); assertEquals(.8f, b.value, 0);
        MizarBrightnessLeases.restore(second, "same", b);
    }
    @Test public void failedLifecycleCleanupRetiresTheDeadOwnerWithoutLosingOriginalBaseline() {
        Object window = new Object(); Port port = new Port();
        MizarBrightnessLeases.set(window, "dead", .2f, port); port.fail = true;
        try { MizarBrightnessLeases.restore(window, "dead", port); fail(); } catch (IllegalStateException expected) { MizarBrightnessLeases.retire(window, "dead"); }
        port.fail = false; MizarBrightnessLeases.set(window, "new", .8f, port);
        MizarBrightnessLeases.restore(window, "new", port); assertEquals(-1f, port.value, 0);
        MizarBrightnessLeases.restore(window, "dead", port); assertEquals(-1f, port.value, 0);
    }
}
