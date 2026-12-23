package org.mizar.playground;

import static org.junit.Assert.*;
import org.junit.Test;

public final class MizarFoldWindowTest {
    @Test public void onlyMeasuredClosedHingeIsCoverEvidence() {
        assertTrue(MizarFoldWindow.closedAngle(0f));
        assertTrue(MizarFoldWindow.closedAngle(0.5f));
        for (float angle : new float[]{-1f, 4f, 90f, 179f, 359f, Float.NaN, Float.POSITIVE_INFINITY})
            assertFalse(MizarFoldWindow.closedAngle(angle));
    }
    @Test public void flatSeamHasNoAreaButCrossesInnerWindow() {
        assertTrue(MizarFoldWindow.crossesViewport(1182, 0, 1182, 1672, 0, 0, 2364, 1672));
        assertTrue(MizarFoldWindow.crossesViewport(0, 1182, 1672, 1182, 0, 0, 1672, 2364));
        assertFalse(MizarFoldWindow.crossesViewport(1182, 0, 1182, 0, 0, 0, 2364, 1672));
    }

    @Test public void coverAndPartialWindowsDoNotBorrowInnerFold() {
        assertFalse(MizarFoldWindow.crossesViewport(1182, 0, 1182, 1672, 0, 0, 1168, 1712));
        assertFalse(MizarFoldWindow.crossesViewport(1182, 0, 1182, 1672, 1182, 0, 2364, 1672));
        assertTrue(MizarFoldWindow.crossesViewport(1176, 0, 1188, 1672, 600, 20, 1900, 1600));
    }

    @Test public void staleWindowReceiptsDuringRotationOrDisplaySwitchAreIgnored() {
        assertTrue(MizarFoldWindow.matchesWindow(0, 1672, 2364, 1672));
        assertFalse(MizarFoldWindow.matchesWindow(0, 1672, 1168, 1712));
        assertFalse(MizarFoldWindow.matchesWindow(0, 1672, 1672, 2364));
        assertTrue(MizarFoldWindow.matchesWindow(1672, 0, 1672, 2364));
    }
}
