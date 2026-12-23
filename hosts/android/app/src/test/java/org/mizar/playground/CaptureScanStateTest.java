package org.mizar.playground;

import org.junit.Test;
import static org.junit.Assert.*;

public class CaptureScanStateTest {
    @Test public void selectedImageBlocksOldFramesAndRetainsTheLeaseUntilTheRealPickerReturn() {
        CaptureScanState state = new CaptureScanState(); int original = state.generation();
        assertTrue(state.acceptsFrame(original)); assertTrue(state.beginPicker());
        assertFalse(state.acceptsFrame(original)); assertTrue(state.paused()); assertTrue(state.pending());
        assertFalse(state.beginPicker()); assertFalse(state.beginDecode());
        state.cancel(); assertTrue(state.pending()); assertTrue(state.pickerPending());
        assertTrue(state.pickerReturned()); assertFalse(state.pickerReturned());
        assertFalse(state.pending()); assertFalse(state.acceptsFrame(state.generation())); assertFalse(state.beginPicker());
    }
    @Test public void noCodeOrPickerCancelCanResumeButNeverAcceptAQueuedOldCameraFrame() {
        CaptureScanState state = new CaptureScanState(); int before = state.generation();
        assertTrue(state.beginPicker()); assertTrue(state.pickerReturned());
        assertFalse(state.acceptsFrame(before)); assertTrue(state.acceptsFrame(state.generation()));
        assertTrue(state.beginDecode()); assertFalse(state.acceptsFrame(state.generation()));
        assertFalse(state.beginPicker()); state.decoderFinished();
        assertTrue(state.acceptsFrame(state.generation())); assertTrue(state.beginPicker());
    }
    @Test public void cancelDoesNotReleaseADecoderThatIsStillReadingOrRecognizing() {
        CaptureScanState state = new CaptureScanState(); state.beginPicker(); state.pickerReturned(); state.beginDecode();
        state.cancel(); assertTrue(state.pending()); assertTrue(state.paused());
        state.decoderFinished(); assertFalse(state.pending()); assertTrue(state.paused());
    }
    @Test public void imageBudgetIsValidatedBeforeBitmapAllocationAndRotationKeepsActualPixels() {
        assertEquals(4, CaptureScanAlbumPolicy.sample(8000, 3000));
        assertEquals(1, CaptureScanAlbumPolicy.sample(1920, 1000));
        CaptureScanAlbumPolicy.pixels(1920, 1000, 1920 * 1000 * 4, 1024, 256L * 1024 * 1024);
        assertArrayEquals(new int[]{4, 1, 5, 2, 6, 3}, CaptureScanAlbumPolicy.rotate90(3, 2, new int[]{1, 2, 3, 4, 5, 6}));
        for (int[] size : new int[][]{{0, 1}, {1, 0}, {8193, 1}, {6000, 6000}}) {
            try { CaptureScanAlbumPolicy.sample(size[0], size[1]); fail("Unbounded source dimensions accepted"); }
            catch (IllegalArgumentException expected) {}
        }
        try { CaptureScanAlbumPolicy.pixels(2000, 2000, 16000000, 1024, 256L * 1024 * 1024); fail("Pixel budget accepted"); }
        catch (IllegalArgumentException expected) {}
        try { CaptureScanAlbumPolicy.pixels(1, 1, 4, CaptureScanAlbumPolicy.ENCODED_LIMIT + 1, 256L * 1024 * 1024); fail("Encoded budget accepted"); }
        catch (IllegalArgumentException expected) {}
        try { CaptureScanAlbumPolicy.pixels(1920, 1000, 1920 * 1000 * 4, 1024, 32L * 1024 * 1024); fail("Working memory budget accepted"); }
        catch (IllegalArgumentException expected) {}
    }
}
