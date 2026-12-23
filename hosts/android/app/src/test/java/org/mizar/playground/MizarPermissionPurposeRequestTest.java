package org.mizar.playground;

import static org.junit.Assert.*;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.Test;

/** Production disclosure state and OS leases; scheduler/window are CPU ports, not device proof. */
public class MizarPermissionPurposeRequestTest {
    private static final String[] CAMERA = {"android.permission.CAMERA"};
    private static final class Port implements MizarPermissionPurposeRequest.Port {
        final List<String> order = new ArrayList<>();
        Runnable queued; boolean active = true, accepted = true, shown; int hides;
        public boolean active() { return active; }
        public void show() { order.add("show"); shown = true; }
        public boolean later(Runnable work, long delay) { order.add("later:" + delay); queued = work; return accepted; }
        public void remove(Runnable work) { if (queued == work) queued = null; }
        public void hide() { if (shown) hides++; shown = false; }
        void run() { Runnable work = queued; queued = null; if (work != null) work.run(); }
    }
    private static final class Fixture {
        final Port port = new Port();
        final CapturePermissionLease leases = new CapturePermissionLease();
        final List<Map<String, Object>> replies = new ArrayList<>();
        final List<String> phases = new ArrayList<>();
        final PermissionRequestEvents.Hub hub = new PermissionRequestEvents.Hub();
        final PermissionRequestEvents.Owner listener = hub.owner((subscription, generation, id, phase, permissions) -> phases.add(phase));
        int osCalls, releases;
        final CapturePermissionLease.Request lease = leases.begin(new BridgeResult.Once(replies::add), () -> releases++);
        MizarPermissionPurposeRequest request; PermissionRequestEvents.Request event;
        void start(boolean throwing) {
            listener.start("permission-purpose"); assertTrue(lease.claimOs()); event = hub.begin(CAMERA, true);
            request = new MizarPermissionPurposeRequest(port, () -> {
                osCalls++; port.order.add("os");
                if (throwing) throw new SecurityException("fixture dispatch denied");
                event.dispatched();
            }, error -> {
                event.complete();
                lease.nativeResult(BridgeResult.failure(error instanceof MizarPermissionPurposeRequest.Cancelled ? "CANCELLED" : "SYSTEM_ERROR", "fixture ended before OS dispatch"));
            });
            request.start();
        }
        void result() { request.complete(); event.complete(); lease.nativeResult(BridgeResult.success(Map.of("status", "granted"))); listener.close(); }
    }

    @Test public void disclosurePrecedesActualDispatchAndConfirmAndCompletesOnlyOnRealResult() {
        Fixture f = new Fixture(); f.start(false);
        assertEquals(List.of("show", "later:120"), f.port.order); assertEquals(List.of("request"), f.phases);
        assertEquals(0, f.osCalls); assertTrue(f.leases.pending()); f.event.confirm(); assertEquals(1, f.phases.size());
        f.port.run(); f.event.confirm(); assertEquals(List.of("request", "confirm"), f.phases);
        assertTrue(f.port.shown); assertTrue(f.lease.pending()); f.result();
        assertEquals(List.of("request", "confirm", "complete"), f.phases); assertFalse(f.port.shown); assertEquals(1, f.releases);
    }
    @Test public void preparedDisposeReallyEndsTheUnsentLeaseAndStaleRunnableCannotOpenTheOsDialog() {
        Fixture f = new Fixture(); f.start(false); Runnable stale = f.port.queued;
        assertTrue(f.request.cancelBeforeDispatch()); assertFalse(f.leases.pending()); assertNull(f.port.queued);
        stale.run(); f.request.start(); assertEquals(0, f.osCalls); assertEquals(List.of("request", "complete"), f.phases);
        assertEquals(1, f.releases); assertEquals(1, f.port.hides);
        CapturePermissionLease.Request next = new CapturePermissionLease.Request(new BridgeResult.Once(value -> {}), () -> {});
        assertTrue(next.claimOs()); next.nativeResult(BridgeResult.success(null)); f.listener.close();
    }
    @Test public void dispatchedLogicalDisposeCannotReleaseOrCompleteTheActualOsLifetime() {
        Fixture f = new Fixture(); f.start(false); f.port.run(); f.lease.cancel();
        assertFalse(f.request.cancelBeforeDispatch()); assertTrue(f.leases.pending()); assertTrue(f.port.shown);
        CapturePermissionLease.Request blocked = new CapturePermissionLease.Request(new BridgeResult.Once(value -> {}), () -> {});
        assertFalse(blocked.claimOs()); blocked.nativeResult(BridgeResult.failure("RESOURCE_EXHAUSTED", "actual OS pending"));
        assertEquals(List.of("request"), f.phases); f.result(); assertEquals(1, f.replies.size()); assertEquals(1, f.releases);
    }
    @Test public void operationCancelledOrTimedOutDuringTheDisclosureDoesNotPrompt() {
        Fixture f = new Fixture(); f.start(false); f.port.active = false; f.port.run();
        assertEquals(0, f.osCalls); assertFalse(f.leases.pending()); assertFalse(f.port.shown);
        assertEquals(List.of("request", "complete"), f.phases); assertEquals(1, f.releases); f.listener.close();
    }
    @Test public void retainedDispatchedFragmentCanDropItsOldWindowWithoutInventingAnOsResult() {
        Fixture f = new Fixture(); f.start(false); f.port.run(); f.request.hide(); f.lease.hostDestroyed(true, false, true);
        assertFalse(f.port.shown); assertTrue(f.leases.pending()); assertEquals(List.of("request"), f.phases);
        f.result(); assertFalse(f.leases.pending()); assertEquals(1, f.port.hides);
    }
    @Test public void finalActivityDestructionStillEndsTheRealLeaseExactlyOnce() {
        Fixture f = new Fixture(); f.start(false); f.port.run(); f.request.hide();
        f.lease.hostDestroyed(false, true, true); f.result();
        assertFalse(f.leases.pending()); assertEquals(1, f.releases); assertEquals(1, f.replies.size());
    }
    @Test public void actualDispatchFailureClearsDisclosureAndLeaseWithoutConfirm() {
        Fixture f = new Fixture(); f.start(true); f.port.run(); f.event.confirm(); f.request.run();
        assertEquals(1, f.osCalls); assertEquals(List.of("request", "complete"), f.phases);
        assertFalse(f.port.shown); assertFalse(f.leases.pending()); assertEquals(1, f.releases); f.listener.close();
    }
    @Test public void rejectedSchedulerAndThrowingConsumerCannotStrandPreparedWork() {
        Port port = new Port(); port.accepted = false; int[] failed = {0};
        MizarPermissionPurposeRequest request = new MizarPermissionPurposeRequest(port, () -> fail("must not dispatch"), error -> { failed[0]++; throw new IllegalStateException("dead consumer"); });
        request.start(); request.cancelBeforeDispatch(); request.run();
        assertEquals(1, failed[0]); assertFalse(port.shown); assertNull(port.queued);
    }
    @Test public void oldRequestCleanupNeverTouchesTheNextCameraToMicrophoneDisclosure() {
        Port first = new Port(), next = new Port();
        MizarPermissionPurposeRequest old = new MizarPermissionPurposeRequest(first, () -> {}, error -> fail("unexpected failure"));
        MizarPermissionPurposeRequest microphone = new MizarPermissionPurposeRequest(next, () -> {}, error -> fail("unexpected failure"));
        old.start(); first.run(); old.complete(); microphone.start(); old.complete(); old.hide();
        assertTrue(next.shown); assertEquals(0, next.hides); microphone.complete();
    }
    @Test public void genericNativePurposesAreGroupedAndDoNotTrustArbitraryPageCopy() {
        String purposes = MizarPermissionPurposeRequest.describe(new String[]{CAMERA[0], "android.permission.RECORD_AUDIO", "android.permission.ACCESS_FINE_LOCATION", "android.permission.ACCESS_COARSE_LOCATION"});
        assertTrue(purposes.contains("相机用于识别二维码、条码")); assertTrue(purposes.contains("麦克风"));
        assertEquals(purposes.indexOf("位置"), purposes.lastIndexOf("位置用于"));
        assertTrue(MizarPermissionPurposeRequest.describe(new String[]{"android.permission.WRITE_EXTERNAL_STORAGE"}).contains("保存"));
        assertEquals("该权限仅用于你当前主动使用的功能", MizarPermissionPurposeRequest.describe(new String[]{"arbitrary page copy", null}));
    }
}
