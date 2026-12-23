package org.mizar.playground;

import static org.junit.Assert.*;
import java.util.Set;
import org.junit.Test;

/** Executes the same policy/state classes that actual CameraX Session uses, without a camera device. */
public class CaptureVideoPolicyTest {
    @Test public void privateCaptureActionsRejectUnknownFieldsAndPhotoDurationWithoutRewriting() throws Exception {
        CaptureVideoPolicy.keys(Set.of("sourceType", "mediaType", "count", "timeout", "requestId"), false);
        CaptureVideoPolicy.keys(Set.of("sourceType", "mediaType", "count", "timeout", "requestId", "maxDuration"), true);
        for (String key : new String[]{"url", "saveUri", "audio", "extra", "maxDuration"}) failure("INVALID_ARGUMENT", () -> CaptureVideoPolicy.keys(Set.of(key), false));
        for (String key : new String[]{"url", "saveUri", "audio", "extra"}) failure("INVALID_ARGUMENT", () -> CaptureVideoPolicy.keys(Set.of(key), true));
    }
    @Test public void durationIsExplicitBoundedSecondsAndDefaultsOnlyWhenMissing() throws Exception {
        assertEquals(10, CaptureVideoPolicy.duration(null, false));
        for (int value : new int[]{3, 10, 60}) assertEquals(value, CaptureVideoPolicy.duration(value, true));
        for (Object value : new Object[]{null, "10", true, 2, 61, 3.5, Double.NaN, Double.POSITIVE_INFINITY, Long.MAX_VALUE})
            failure("INVALID_ARGUMENT", () -> CaptureVideoPolicy.duration(value, true));
    }
    @Test public void realContainerMimeAndTrackDimensionsRemainObservedRatherThanAssumedMp4() throws Exception {
        CaptureVideoPolicy.Metadata result = CaptureVideoPolicy.metadata(512, 10, "video/webm", "4567", "1280", "720", "yes");
        assertEquals("video/webm", result.mimeType); assertEquals(4567, result.durationMs); assertEquals(1280, result.width); assertEquals(720, result.height);
    }
    @Test public void deniedOrAbsentAudioCannotSilentlyBecomeAnAcceptedMutedVideo() {
        for (String audio : new String[]{null, "no", "", "true"}) failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(512, 10, "video/mp4", "5000", "1280", "720", audio));
    }
    @Test public void fileLimitAndZeroLengthNeverReturnPartialSuccess() throws Exception {
        CaptureVideoPolicy.metadata(CaptureVideoPolicy.FILE_LIMIT, 60, "video/mp4", "1000", "1280", "720", "yes");
        failure("RESOURCE_EXHAUSTED", () -> CaptureVideoPolicy.metadata(CaptureVideoPolicy.FILE_LIMIT + 1, 60, "video/mp4", "1000", "1280", "720", "yes"));
        for (long size : new long[]{0, -1}) failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(size, 60, "video/mp4", "1000", "1280", "720", "yes"));
    }
    @Test public void explicitSingleVideoCanUseExactly100MiBButNoMore() throws Exception {
        long limit = 100L * 1024 * 1024;
        assertEquals(limit, CaptureVideoPolicy.budget(limit));
        for (Object invalid : new Object[]{limit + 1, 0, true, "104857600", 1.5})
            failure("INVALID_ARGUMENT", () -> CaptureVideoPolicy.budget(invalid));
        CaptureVideoPolicy.metadata(limit, limit, 60, "video/mp4", "1000", "1280", "720", "yes");
        failure("RESOURCE_EXHAUSTED", () -> CaptureVideoPolicy.metadata(limit + 1, limit, 60, "video/mp4", "1000", "1280", "720", "yes"));
    }
    @Test public void containerTrailingFrameAllowanceIsBoundedAndNotAnUnlimitedDurationGuess() throws Exception {
        CaptureVideoPolicy.metadata(512, 3, "video/mp4", "4000", "1280", "720", "yes");
        failure("RESOURCE_EXHAUSTED", () -> CaptureVideoPolicy.metadata(512, 3, "video/mp4", "4001", "1280", "720", "yes"));
        for (String duration : new String[]{null, "0", "-1", "1000.5", "abc", "9999999999999999999"}) failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(512, 10, "video/mp4", duration, "1280", "720", "yes"));
    }
    @Test public void invalidMimeOrVideoTrackGeometryCannotProduceAValidMediaHandle() {
        for (String mime : new String[]{null, "", "audio/mp4", "video/", "video/mp4\n", " video/mp4"}) failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(512, 10, mime, "1000", "1280", "720", "yes"));
        for (String width : new String[]{null, "", "0", "-1", "0x400", "1280.0", "8193", "9999999999999999999"}) failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(512, 10, "video/mp4", "1000", width, "720", "yes"));
        failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(512, 10, "video/mp4", "1000", "10000", "10000", "yes"));
    }
    @Test public void dimensionAndPixelBudgetsMatchTheShared8192And24MegapixelContract() throws Exception {
        CaptureVideoPolicy.metadata(512, 10, "video/mp4", "1000", "8192", "1", "yes");
        CaptureVideoPolicy.metadata(512, 10, "video/mp4", "1000", "1", "8192", "yes");
        CaptureVideoPolicy.metadata(512, 10, "video/mp4", "1000", "8000", "3000", "yes");
        failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(512, 10, "video/mp4", "1000", "8193", "1", "yes"));
        failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(512, 10, "video/mp4", "1000", "1", "8193", "yes"));
        failure("MEDIA_ERROR", () -> CaptureVideoPolicy.metadata(512, 10, "video/mp4", "1000", "8000", "3001", "yes"));
    }
    @Test public void successfulRecordingRetainsItsSlotThroughFinalizeAndMetadataUntilActualCompletion() {
        CaptureVideoState state = new CaptureVideoState(); assertFalse(state.pending()); assertFalse(state.canRegister());
        assertTrue(state.begin()); assertTrue(state.pending()); assertFalse(state.canRegister()); assertFalse(state.begin());
        assertTrue(state.beginFinalize()); assertTrue(state.pending()); assertTrue(state.canRegister()); assertFalse(state.beginFinalize());
        state.finishMetadata(); assertFalse(state.pending()); assertFalse(state.canRegister()); assertFalse(state.begin());
    }
    @Test public void cancellationDuringWritingCannotReleaseEarlyOrAllowLateRegistration() {
        CaptureVideoState state = new CaptureVideoState(); assertTrue(state.begin()); state.cancel();
        assertTrue(state.pending()); assertFalse(state.canRegister()); assertTrue(state.beginFinalize());
        assertTrue(state.pending()); assertFalse(state.canRegister()); state.finishMetadata(); assertFalse(state.pending());
    }
    @Test public void cancellationDuringMetadataRetainsTheSlotAndIsIsolatedFromAnotherSession() {
        CaptureVideoState first = new CaptureVideoState(), second = new CaptureVideoState();
        assertTrue(first.begin()); assertTrue(second.begin()); assertTrue(first.beginFinalize()); first.cancel();
        assertTrue(first.pending()); assertFalse(first.canRegister()); assertTrue(second.beginFinalize()); assertTrue(second.canRegister());
        first.finishMetadata(); assertFalse(first.pending()); assertTrue(second.pending()); second.finishMetadata(); assertFalse(second.pending());
    }
    @Test public void cancelledBeforeStartAndFailedStartCannotStartOrAcceptStaleFinalizeCallbacks() {
        CaptureVideoState cancelled = new CaptureVideoState(); cancelled.cancel(); assertFalse(cancelled.begin()); assertFalse(cancelled.pending()); assertFalse(cancelled.beginFinalize());
        CaptureVideoState failed = new CaptureVideoState(); assertTrue(failed.begin()); failed.startFailed(); assertFalse(failed.pending()); assertFalse(failed.beginFinalize()); assertFalse(failed.canRegister());
    }
    private interface Checked { void run() throws Exception; }
    private static void failure(String expected, Checked work) {
        try { work.run(); fail("Expected " + expected); }
        catch (CaptureVideoPolicy.Failure error) { assertEquals(expected, error.code); }
        catch (Exception other) { throw new AssertionError(other); }
    }
}
