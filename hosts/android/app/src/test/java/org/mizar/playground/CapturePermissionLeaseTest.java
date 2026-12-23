package org.mizar.playground;

import static org.junit.Assert.*;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import org.junit.Test;

/** Actual production lease/request state. Only Android's eventual OS callback is the fixture port. */
public class CapturePermissionLeaseTest {
    private static Map<String, Object> granted() { return BridgeResult.success(Map.of("status", "granted")); }
    private static Map<String, Object> cancelled() { return BridgeResult.failure("CANCELLED", "owner closed"); }
    private static String code(Map<String, Object> value) { return (String)((Map<?, ?>)value.get("error")).get("code"); }
    private static final class OsPort {
        final List<CapturePermissionLease.Request> active = new ArrayList<>();
        void request(CapturePermissionLease.Request request) {
            if (!request.claimOs()) request.nativeResult(BridgeResult.failure("RESOURCE_EXHAUSTED", "another OS dialog"));
            else active.add(request);
        }
        void settle(CapturePermissionLease.Request request, Map<String, Object> result) { active.remove(request); request.nativeResult(result); }
    }

    @Test public void logicalCancelDoesNotReleaseRealOsLifetimeOrAllowAnotherOwnerToOpenADialog() {
        OsPort os = new OsPort(); CapturePermissionLease first = new CapturePermissionLease(), second = new CapturePermissionLease();
        List<Map<String, Object>> replies = new ArrayList<>(), blocked = new ArrayList<>(); int[] releases = {0};
        CapturePermissionLease.Request request = first.begin(new BridgeResult.Once(replies::add), () -> releases[0]++);
        os.request(request); request.cancel(); assertTrue(first.pending()); assertTrue(request.pending()); assertEquals(0, releases[0]);
        CapturePermissionLease.Request other = second.begin(new BridgeResult.Once(blocked::add), () -> {});
        os.request(other); assertEquals("RESOURCE_EXHAUSTED", code(blocked.get(0))); assertFalse(second.pending()); assertEquals(1, os.active.size());
        os.settle(request, granted()); assertFalse(first.pending()); assertFalse(request.pending()); assertEquals(1, releases[0]);
        assertEquals(1, replies.size()); assertEquals("CANCELLED", code(replies.get(0)));
        CapturePermissionLease.Request next = second.begin(new BridgeResult.Once(blocked::add), () -> {});
        os.request(next); assertTrue(second.pending()); os.settle(next, granted()); assertFalse(second.pending());
    }
    @Test public void deviceDisposeReplyCannotPretendAndroidOnRequestPermissionsResultArrived() {
        CapturePermissionLease state = new CapturePermissionLease(); OsPort os = new OsPort(); List<Map<String, Object>> replies = new ArrayList<>();
        CapturePermissionLease.Request request = state.begin(new BridgeResult.Once(replies::add), () -> {});
        os.request(request);
        request.logical.complete(cancelled()); // Same direct logical pending.complete() used by Fragment disposal.
        assertTrue(state.pending()); assertTrue(request.pending()); assertEquals(1, os.active.size());
        os.settle(request, granted()); assertFalse(state.pending()); assertEquals(1, replies.size()); assertEquals("CANCELLED", code(replies.get(0)));
    }
    @Test public void cameraThenMicrophoneRetainsTheOwnerCounterAcrossNestedActualCallbacks() {
        CapturePermissionLease state = new CapturePermissionLease(); OsPort os = new OsPort(); CapturePermissionLease.Request[] microphone = {null};
        int[] launches = {0}, releases = {0};
        CapturePermissionLease.Request camera = state.begin(new BridgeResult.Once(value -> {
            microphone[0] = state.begin(new BridgeResult.Once(audio -> launches[0]++), () -> releases[0]++);
            os.request(microphone[0]); assertTrue(microphone[0].pending()); assertTrue(state.pending());
        }), () -> releases[0]++);
        os.request(camera); os.settle(camera, granted()); assertTrue(state.pending()); assertEquals(0, launches[0]); assertEquals(1, releases[0]);
        os.settle(microphone[0], granted()); assertFalse(state.pending()); assertEquals(1, launches[0]); assertEquals(2, releases[0]);
    }
    @Test public void timeoutOrDisposeDuringMicrophoneCannotReviveALateLaunch() {
        CapturePermissionLease state = new CapturePermissionLease(); OsPort os = new OsPort(); boolean[] live = {true}; int[] launches = {0};
        CapturePermissionLease.Request request = state.begin(new BridgeResult.Once(value -> { if (live[0] && !value.containsKey("error")) launches[0]++; }), () -> {});
        os.request(request); live[0] = false; request.cancel(); assertTrue(state.pending());
        os.settle(request, granted()); assertFalse(state.pending()); assertEquals(0, launches[0]);
    }
    @Test public void actualActivityDestructionSettlesOnceAndIgnoresAnyLaterOsCallback() {
        CapturePermissionLease state = new CapturePermissionLease(); OsPort os = new OsPort(); List<Map<String, Object>> replies = new ArrayList<>(); int[] releases = {0};
        CapturePermissionLease.Request request = state.begin(new BridgeResult.Once(replies::add), () -> releases[0]++);
        os.request(request); request.cancel(); os.settle(request, cancelled()); request.nativeResult(granted()); request.cancel();
        assertFalse(state.pending()); assertEquals(1, replies.size()); assertEquals(1, releases[0]);
    }
    @Test public void failedStartOrImmediateGrantedNeverStrandsAnAuthorizationLease() {
        for (boolean grant : new boolean[]{true, false}) {
            CapturePermissionLease state = new CapturePermissionLease(); List<Map<String, Object>> replies = new ArrayList<>();
            CapturePermissionLease.Request request = state.begin(new BridgeResult.Once(replies::add), () -> {});
            if (!grant) assertTrue(request.claimOs());
            request.nativeResult(grant ? granted() : BridgeResult.failure("SYSTEM_ERROR", "OS start failed"));
            assertFalse(state.pending()); assertFalse(request.pending()); assertEquals(1, replies.size());
        }
    }
    @Test public void throwingLogicalConsumerCannotPreventRealReleaseOrBlockTheNextOsRequest() {
        CapturePermissionLease state = new CapturePermissionLease(); CapturePermissionLease.Request request = state.begin(new BridgeResult.Once(value -> { throw new IllegalStateException("consumer unavailable"); }), () -> {});
        assertTrue(request.claimOs());
        try { request.nativeResult(granted()); fail("consumer should throw"); } catch (IllegalStateException expected) {}
        assertFalse(state.pending()); CapturePermissionLease.Request next = state.begin(new BridgeResult.Once(value -> {}), () -> {});
        assertTrue(next.claimOs()); next.nativeResult(granted()); assertFalse(state.pending());
    }
    @Test public void aForeignLogicalCancellationCannotReleaseAnotherOwnerOsClaim() {
        CapturePermissionLease first = new CapturePermissionLease(), foreign = new CapturePermissionLease();
        CapturePermissionLease.Request active = first.begin(new BridgeResult.Once(value -> {}), () -> {}); assertTrue(active.claimOs());
        CapturePermissionLease.Request unrelated = foreign.begin(new BridgeResult.Once(value -> {}), () -> {});
        unrelated.cancel(); unrelated.nativeResult(cancelled()); assertFalse(foreign.pending()); assertTrue(first.pending());
        CapturePermissionLease.Request blocked = foreign.begin(new BridgeResult.Once(value -> {}), () -> {});
        assertFalse(blocked.claimOs()); blocked.nativeResult(cancelled()); active.nativeResult(granted()); assertFalse(first.pending());
    }
    @Test public void destroyedFlagDuringConfigurationRecreationIsNotARealOsEnd() {
        for (boolean finishing : new boolean[]{false, true}) {
            CapturePermissionLease state = new CapturePermissionLease(); OsPort os = new OsPort(); List<Map<String, Object>> replies = new ArrayList<>();
            CapturePermissionLease.Request request = state.begin(new BridgeResult.Once(replies::add), () -> {});
            os.request(request); request.hostDestroyed(true, finishing, true);
            assertTrue(state.pending()); assertTrue(request.pending()); assertEquals(1, os.active.size()); assertEquals("CANCELLED", code(replies.get(0)));
            os.settle(request, granted()); assertFalse(state.pending()); assertEquals(1, replies.size());
        }
    }
    @Test public void retainedReceiverRebindsTheSameRequestAndRoutesTheRealResultWithoutRevivingBusiness() {
        CapturePermissionLease owner = new CapturePermissionLease(), other = new CapturePermissionLease(); OsPort os = new OsPort(); int[] launches = {0};
        CapturePermissionLease.Request retainedRequest = owner.begin(new BridgeResult.Once(value -> { if (!value.containsKey("error")) launches[0]++; }), () -> {});
        os.request(retainedRequest); retainedRequest.hostDestroyed(true, false, true);
        // OS model port rebinds the same retained Fragment/request, not a new JS runtime request.
        CapturePermissionLease.Request reboundReceiver = retainedRequest;
        CapturePermissionLease.Request attempt = other.begin(new BridgeResult.Once(value -> {}), () -> {});
        os.request(attempt); assertFalse(other.pending()); assertTrue(owner.pending()); assertEquals(1, os.active.size());
        os.settle(reboundReceiver, granted()); assertFalse(owner.pending()); assertEquals(0, launches[0]);
        CapturePermissionLease.Request next = other.begin(new BridgeResult.Once(value -> {}), () -> {});
        os.request(next); assertTrue(other.pending()); os.settle(next, granted()); assertFalse(other.pending());
    }
    @Test public void finalDestructionOnTheRecreatedHostReleasesTheRetainedAuthorizationOnce() {
        CapturePermissionLease state = new CapturePermissionLease(); OsPort os = new OsPort(); int[] released = {0};
        CapturePermissionLease.Request request = state.begin(new BridgeResult.Once(value -> {}), () -> released[0]++);
        os.request(request); request.hostDestroyed(true, false, true); assertTrue(state.pending());
        request.hostDestroyed(false, true, true); assertFalse(state.pending()); assertEquals(1, released[0]);
        request.nativeResult(granted()); assertEquals(1, released[0]);
    }
    @Test public void hostFinalityPolicyNeverUsesDetachedOrDestroyedAloneAsAConfigurationEnd() {
        assertFalse(CapturePermissionHostPolicy.finalDestruction(true, false, true));
        assertFalse(CapturePermissionHostPolicy.finalDestruction(true, true, true));
        assertFalse(CapturePermissionHostPolicy.finalDestruction(false, false, false));
        assertTrue(CapturePermissionHostPolicy.finalDestruction(false, true, false));
        assertTrue(CapturePermissionHostPolicy.finalDestruction(false, false, true));
    }
}
