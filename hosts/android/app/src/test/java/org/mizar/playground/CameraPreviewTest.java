package org.mizar.playground;

import org.junit.Test;
import static org.junit.Assert.*;
import java.util.*;

/** Actual production state/gate/registry/policy; only OS/camera/I/O completion is a fixture port. */
public class CameraPreviewTest {
    private static Map<String, Object> start() {
        return new HashMap<>(Map.of("viewId", "view-1", "sessionId", "session-1", "devicePosition", "back", "timeout", 10000));
    }
    private static void invalid(Map<String, Object> value) throws Exception {
        try { CameraPreviewPolicy.arguments("startCameraPreview", value); fail("must reject"); }
        catch (CameraPreviewPolicy.Failure error) { assertEquals("INVALID_ARGUMENT", error.code); }
    }
    @Test public void validatesActualPrivateOperationArgumentsAndRejectsCoercion() throws Exception {
        CameraPreviewPolicy.Arguments args = CameraPreviewPolicy.arguments("startCameraPreview", start());
        assertEquals("back", args.devicePosition); assertEquals(10000, args.timeout);
        for (Object timeout : Arrays.asList("10000", 0, -1, 0.5, 600001, Double.NaN, Double.POSITIVE_INFINITY)) {
            Map<String, Object> value = start(); value.put("timeout", timeout); invalid(value);
        }
        Map<String, Object> value = start(); value.put("timeout", null); invalid(value);
        value = start(); value.remove("devicePosition"); invalid(value);
        value = start(); value.put("devicePosition", "sideways"); invalid(value);
        value = start(); value.put("zoom", 2); invalid(value);
        value = start(); value.put("viewId", true); invalid(value);
        value = start(); value.put("sessionId", "with space"); invalid(value);
    }
    @Test public void photoAndStopHaveDistinctRequiredKeySets() throws Exception {
        CameraPreviewPolicy.Arguments stop = CameraPreviewPolicy.arguments("stopCameraPreview", Map.of("viewId", "v", "sessionId", "s"));
        assertEquals(0, stop.timeout);
        CameraPreviewPolicy.Arguments photo = CameraPreviewPolicy.arguments("takeCameraPhoto", Map.of("viewId", "v", "sessionId", "s", "requestId", "r", "timeout", 600000));
        assertEquals("r", photo.requestId);
        try { CameraPreviewPolicy.arguments("stopCameraPreview", start()); fail(); } catch (CameraPreviewPolicy.Failure expected) {}
        try { CameraPreviewPolicy.arguments("takeCameraPhoto", Map.of("viewId", "v", "sessionId", "s", "timeout", 10)); fail(); } catch (CameraPreviewPolicy.Failure expected) {}
    }
    @Test public void undispatchedStopAcknowledgesZeroResourcesButAnOldSessionCannotStopALiveReplacement() {
        assertTrue(CameraPreviewPolicy.canStop(null, "never-dispatched"));
        CameraPreviewState current = new CameraPreviewState("new-session"); CameraResourceGate gate = new CameraResourceGate();
        assertTrue(gate.acquire(current)); current.cameraBound(); current.previewReady();
        assertFalse(CameraPreviewPolicy.canStop(current.sessionId, "old-session")); assertTrue(current.live()); assertTrue(gate.owns(current));
        assertTrue(CameraPreviewPolicy.canStop(current.sessionId, "new-session")); current.stop(); current.cameraClosed();
        assertTrue(current.settled(false, false)); gate.release(current); assertTrue(CameraPreviewPolicy.canStop(null, "old-session"));
    }
    @Test public void validatesRealJpegBytesAndDimensionsRatherThanInventingMetadata() throws Exception {
        CameraPreviewPolicy.photoMetadata(50L * 1024 * 1024, "image/jpeg", 6000, 4000);
        for (int[] size : new int[][]{{0,1},{1,0},{8193,1},{1,8193},{6001,4000}}) {
            try { CameraPreviewPolicy.photoMetadata(100, "image/jpeg", size[0], size[1]); fail(); } catch (CameraPreviewPolicy.Failure e) { assertEquals("MEDIA_ERROR", e.code); }
        }
        try { CameraPreviewPolicy.photoMetadata(1, "image/png", 1, 1); fail(); } catch (CameraPreviewPolicy.Failure e) { assertEquals("MEDIA_ERROR", e.code); }
        try { CameraPreviewPolicy.photoMetadata(50L*1024*1024+1, "image/jpeg", 1, 1); fail(); } catch (CameraPreviewPolicy.Failure e) { assertEquals("RESOURCE_EXHAUSTED", e.code); }
    }
    @Test public void theProcessSlotRejectsStealingAndForeignRelease() {
        CameraResourceGate gate = new CameraResourceGate(); Object capture = new Object(), view = new Object(), album = new Object();
        assertTrue(gate.acquire(capture)); assertFalse(gate.acquire(view)); assertFalse(gate.release(view)); assertTrue(gate.owns(capture));
        assertTrue(gate.release(capture)); assertTrue(gate.acquire(view)); assertFalse(gate.acquire(album));
        assertTrue(gate.release(view)); assertTrue(gate.acquire(album)); assertFalse(gate.acquire(capture)); gate.release(album);
    }
    @Test public void merelyBindingOrMountingIsNotAStartedPreview() {
        CameraPreviewState state = new CameraPreviewState("s"); assertEquals("starting", state.phase());
        assertFalse(state.previewReady()); assertFalse(state.beginPhoto());
        state.cameraBound(); assertTrue(state.previewReady()); assertEquals("previewing", state.phase()); assertFalse(state.previewReady());
    }
    @Test public void stoppedProviderCallbackCannotReviveTheCameraOrReleaseTheSlotEarly() {
        CameraPreviewState state = new CameraPreviewState("s"); CameraResourceGate gate = new CameraResourceGate(); assertTrue(gate.acquire(state));
        state.providerStarted(); state.stop(); assertFalse(state.settled(false, false)); assertFalse(state.previewReady());
        assertFalse(gate.acquire(new Object())); state.providerFinished(); assertTrue(state.settled(false, false)); gate.release(state);
    }
    @Test public void stopNeedsRealCameraClosedNotJustUnbindOrLifecycleDown() {
        CameraPreviewState state = new CameraPreviewState("s"); state.cameraBound(); state.previewReady(); state.stop();
        assertFalse(state.settled(false, false)); assertTrue(state.physicalPending()); state.cameraClosed(); assertTrue(state.settled(false, false));
    }
    @Test public void photoCallbackAndMetadataIoHoldTheLeaseAfterStopAndCannotCommitLate() {
        CameraPreviewState state = new CameraPreviewState("s"); state.cameraBound(); state.previewReady(); assertTrue(state.beginPhoto());
        assertFalse(state.beginPhoto()); assertTrue(state.canCommitPhoto()); state.stop(); state.cameraClosed();
        assertFalse(state.canCommitPhoto()); assertFalse(state.settled(false, false)); state.photoFinished(); assertTrue(state.settled(false, false));
    }
    @Test public void failedDeleteKeepsPhysicalOwnerUntilCleanupReallySucceeds() {
        CameraPreviewState state = new CameraPreviewState("s"); CameraResourceGate gate = new CameraResourceGate(); gate.acquire(state);
        state.stop(); assertFalse(state.settled(false, true)); assertFalse(gate.acquire(new Object()));
        assertTrue(state.settled(false, false)); gate.release(state); assertTrue(gate.acquire(new Object()));
    }
    @Test public void logicalPermissionCancelDoesNotCompletePreviewStopUntilRealOsCallback() {
        CameraPreviewState state = new CameraPreviewState("s"); CapturePermissionLease permissions = new CapturePermissionLease();
        CapturePermissionLease.Request request = permissions.begin(new BridgeResult.Once(value -> {}), () -> {});
        assertTrue(request.claimOs()); state.stop(); request.cancel(); assertFalse(state.settled(permissions.pending(), false));
        request.nativeResult(BridgeResult.success(Map.of("status", "granted"))); assertTrue(state.settled(permissions.pending(), false)); assertFalse(state.previewReady());
    }
    @Test public void successfulPhotoReturnsToPreviewButStopStaysTerminal() {
        CameraPreviewState state = new CameraPreviewState("new"); state.cameraBound(); state.previewReady(); state.beginPhoto();
        state.photoFinished(); assertEquals("previewing", state.phase()); assertTrue(state.matches("new")); assertFalse(state.matches("old"));
        state.stop(); state.photoFinished(); assertEquals("stopping", state.phase()); assertFalse(state.beginPhoto());
    }
    @Test public void actualContextIdentityAndExactRuntimeBoundariesPreventCrossRendererLookup() {
        ScopedCameraRegistry<Object,Object,Object> registry = new ScopedCameraRegistry<>();
        Object context = new String("same"), otherContext = new String("same"), runtime = new Object(), otherRuntime = new Object(), view = new Object();
        assertTrue(registry.register(context,"v",view)); assertTrue(registry.claim(context,runtime));
        assertSame(view,registry.resolve(context,runtime,"v")); assertNull(registry.resolve(otherContext,runtime,"v")); assertNull(registry.resolve(context,otherRuntime,"v"));
        assertFalse(registry.claim(context,otherRuntime)); assertFalse(registry.register(context,"v",new Object()));
    }
    @Test public void staleNodeRemovalCannotRemoveAReplacementAndDisposeCannotReviveViews() {
        ScopedCameraRegistry<Object,Object,Object> registry = new ScopedCameraRegistry<>(); Object context = new Object(), runtime = new Object(), old = new Object(), replacement = new Object();
        registry.claim(context,runtime); registry.register(context,"v",old); registry.remove(context,"v",old); registry.register(context,"v",replacement);
        registry.remove(context,"v",old); assertSame(replacement,registry.resolve(context,runtime,"v"));
        assertEquals(List.of(replacement),registry.close(context,runtime)); assertNull(registry.resolve(context,runtime,"v")); assertFalse(registry.register(context,"x",new Object()));
        registry.remove(context,"v",replacement); assertTrue(registry.all().isEmpty());
    }
    @Test public void closedScopeRetainsExactOwnerStopUntilRealCameraAndPermissionSettleThenMissingMeansZeroOwned() {
        ScopedCameraRegistry<Object,Object,CameraPreviewState> registry = new ScopedCameraRegistry<>();
        Object context = new Object(), runtime = new Object(), foreign = new Object();
        CameraPreviewState state = new CameraPreviewState("session"); CameraResourceGate gate = new CameraResourceGate();
        CapturePermissionLease permissions = new CapturePermissionLease();
        CapturePermissionLease.Request request = permissions.begin(new BridgeResult.Once(value -> {}), () -> {});
        assertTrue(request.claimOs()); assertTrue(gate.acquire(state)); state.cameraBound();
        registry.claim(context,runtime); registry.register(context,"v",state); registry.close(context,runtime); state.stop(); request.cancel();
        assertNull(registry.resolve(context,runtime,"v"));
        assertSame(state,registry.resolveForStop(context,runtime,"v"));
        assertNull(registry.resolveForStop(context,foreign,"v"));
        assertFalse(state.settled(permissions.pending(),false)); assertFalse(gate.acquire(new Object()));
        state.cameraClosed(); assertFalse(state.settled(permissions.pending(),false));
        request.nativeResult(BridgeResult.success(Map.of("status","granted")));
        assertTrue(state.settled(permissions.pending(),false));
        registry.remove(context,"v",state); gate.release(state);
        assertNull(registry.resolveForStop(context,runtime,"v")); assertTrue(registry.all().isEmpty());
        assertTrue(CameraPreviewPolicy.canStop(null,"session"));
    }
}
