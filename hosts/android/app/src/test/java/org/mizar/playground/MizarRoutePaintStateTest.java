package org.mizar.playground;

import static org.junit.Assert.*;
import org.junit.Test;

public class MizarRoutePaintStateTest {
    @Test public void traversalBudgetRejectsBeforeAddingOversizedChildrenOrOverflow() {
        assertTrue(MizarRoutePaintBudget.mayEnqueue(1, 0, 511));
        assertTrue(MizarRoutePaintBudget.mayEnqueue(512, 0, 0));
        assertTrue(MizarRoutePaintBudget.mayEnqueue(200, 300, 12));
        assertFalse(MizarRoutePaintBudget.mayEnqueue(1, 0, 512));
        assertFalse(MizarRoutePaintBudget.mayEnqueue(200, 300, 13));
        assertFalse(MizarRoutePaintBudget.mayEnqueue(1, 0, Integer.MAX_VALUE));
        assertFalse(MizarRoutePaintBudget.mayEnqueue(1, Integer.MAX_VALUE, 0));
        assertFalse(MizarRoutePaintBudget.mayEnqueue(-1, 0, 1));
    }
    @Test public void zeroCssAlphaIsRetainedEvenWhenPhysicalZeroNeedsNoWrite() {
        MizarRoutePaintState state = new MizarRoutePaintState();
        state.alpha(.7f); state.visibility(4, true);
        assertEquals(0f, state.actualAlpha(), 0);
        state.alpha(0f); state.visibility(0, true);
        assertEquals(0f, state.actualAlpha(), 0);
    }
    @Test public void cssVisibilityAndAlphaArePreservedWhileNativePaintIsSuppressed() {
        MizarRoutePaintState state = new MizarRoutePaintState();
        state.alpha(.67f); state.visibility(4, true);
        assertTrue(state.retained()); assertEquals(4, state.requestedVisibility());
        assertEquals(0, state.actualVisibility()); assertEquals(0f, state.actualAlpha(), 0);
        state.alpha(.82f); assertEquals(0f, state.actualAlpha(), 0);
        state.visibility(0, true);
        assertFalse(state.retained()); assertEquals(.82f, state.actualAlpha(), 0);
    }
    @Test public void fallbackIsStickyUntilShownEvenAfterFocusOrAccessibilityClears() {
        MizarRoutePaintState state = new MizarRoutePaintState();
        state.visibility(4, true); state.fallback();
        state.visibility(4, true); assertFalse(state.retained()); assertEquals(4, state.actualVisibility());
        state.visibility(0, true); state.visibility(4, true); assertTrue(state.retained());
    }
    @Test public void unsupportedAndGoneNeverRetainAndInitialHiddenCannotBePromoted() {
        MizarRoutePaintState state = new MizarRoutePaintState();
        state.visibility(4, false); state.visibility(4, true); assertFalse(state.retained());
        state.visibility(0, false); state.visibility(8, true); assertEquals(8, state.actualVisibility());
        state.visibility(4, true); assertFalse(state.retained());
        state.visibility(0, false); state.visibility(4, true); assertTrue(state.retained());
    }
    @Test public void repeatedAndInterruptedRequestsDoNotResetLatestAnimationAlpha() {
        MizarRoutePaintState state = new MizarRoutePaintState();
        for (int index = 0; index < 1000; index++) {
            state.alpha(.3f); state.visibility(4, true); state.visibility(4, true);
            state.alpha(.4f); state.visibility(0, false); assertEquals(.4f, state.actualAlpha(), 0);
            state.alpha(1f); state.visibility(0, false); assertEquals(1f, state.actualAlpha(), 0);
        }
    }
}
