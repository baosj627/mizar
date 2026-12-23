package org.mizar.playground;
import static org.junit.Assert.*;
import java.util.ArrayList;
import java.util.List;
import org.junit.Test;

/** Real production lifecycle/owner policy; Android framework delivery is the fixture port. */
public class PermissionRequestEventsTest {
    private static final String[] CAMERA = {"android.permission.CAMERA"};
    @Test public void requestConfirmCompleteComeFromActualDispatchAndSettleOnlyOnce() {
        PermissionRequestEvents.Hub hub = new PermissionRequestEvents.Hub(); List<String> phases = new ArrayList<>();
        PermissionRequestEvents.Owner owner = hub.owner((id, generation, request, phase, names) -> phases.add(phase)); owner.start("permission-one");
        PermissionRequestEvents.Request request = hub.begin(CAMERA, true); request.confirm(); assertEquals(List.of("request"), phases);
        request.dispatched(); request.confirm(); request.confirm(); request.complete(); request.complete(); request.confirm();
        assertEquals(List.of("request", "confirm", "complete"), phases); owner.close();
    }
    @Test public void alreadyGrantedPermanentDenialAndUnknownProtectionNeverPretendToShowADialog() {
        assertFalse(PermissionRequestEvents.shouldConfirm(true, true, false, false));
        assertFalse(PermissionRequestEvents.shouldConfirm(false, true, false, true));
        assertFalse(PermissionRequestEvents.shouldConfirm(false, false, true, false));
        assertTrue(PermissionRequestEvents.shouldConfirm(false, true, false, false));
        assertTrue(PermissionRequestEvents.shouldConfirm(false, true, true, true));
    }
    @Test public void immediateRealResultSuppressesQueuedConfirmationAndFailureStillCompletes() {
        PermissionRequestEvents.Hub hub = new PermissionRequestEvents.Hub(); List<String> phases = new ArrayList<>();
        PermissionRequestEvents.Owner owner = hub.owner((id, generation, request, phase, names) -> phases.add(phase)); owner.start("permission-one");
        PermissionRequestEvents.Request request = hub.begin(CAMERA, true); request.complete(); request.dispatched(); request.confirm();
        assertEquals(List.of("request", "complete"), phases); owner.close();
    }
    @Test public void stoppedOwnerCannotReceiveLateCallbacksButAnotherLiveRuntimeCanObserveActualCompletion() {
        PermissionRequestEvents.Hub hub = new PermissionRequestEvents.Hub(); List<String> first = new ArrayList<>(), second = new ArrayList<>();
        PermissionRequestEvents.Owner a = hub.owner((id, generation, request, phase, names) -> first.add(phase));
        PermissionRequestEvents.Owner b = hub.owner((id, generation, request, phase, names) -> second.add(phase)); a.start("permission-a"); b.start("permission-b");
        PermissionRequestEvents.Request request = hub.begin(CAMERA, true); a.close(); request.dispatched(); request.confirm(); request.complete();
        assertEquals(List.of("request"), first); assertEquals(List.of("request", "confirm", "complete"), second); b.close();
    }
    @Test public void oldGenerationDoesNotReviveWhenTheSameIdIsRegisteredAgain() {
        PermissionRequestEvents.Hub hub = new PermissionRequestEvents.Hub(); long[] generation = {0};
        PermissionRequestEvents.Owner owner = hub.owner((id, value, request, phase, names) -> generation[0] = value); owner.start("permission-a");
        hub.begin(CAMERA, false); long old = generation[0]; owner.stop("permission-a"); owner.start("permission-a"); hub.begin(CAMERA, false);
        assertFalse(owner.active("permission-a", old)); assertTrue(owner.active("permission-a", generation[0])); owner.close();
    }
    @Test public void permissionNamesAreClonedAndDuplicateNamesNormalize() {
        PermissionRequestEvents.Hub hub = new PermissionRequestEvents.Hub(); List<String> seen = new ArrayList<>();
        PermissionRequestEvents.Owner a = hub.owner((id, value, request, phase, names) -> { names[0] = "mutated"; });
        PermissionRequestEvents.Owner b = hub.owner((id, value, request, phase, names) -> seen.add(names[0] + ":" + names.length));
        a.start("permission-a"); b.start("permission-b"); hub.begin(new String[]{CAMERA[0], CAMERA[0]}, false);
        assertEquals(List.of(CAMERA[0] + ":1"), seen); a.close(); b.close();
    }
    @Test public void invalidAndExhaustedSubscriptionsDoNotMutateOtherOwners() {
        PermissionRequestEvents.Hub hub = new PermissionRequestEvents.Hub(); PermissionRequestEvents.Owner owner = hub.owner((a,b,c,d,e) -> {});
        try { owner.start("../../private"); fail(); } catch (PermissionRequestEvents.Failure expected) { assertEquals("INVALID_ARGUMENT", expected.code); }
        for (int i=0;i<16;i++) owner.start("permission-" + i);
        try { owner.start("permission-more"); fail(); } catch (PermissionRequestEvents.Failure expected) { assertEquals("RESOURCE_EXHAUSTED", expected.code); }
        owner.close(); try { owner.start("permission-new"); fail(); } catch (PermissionRequestEvents.Failure expected) { assertEquals("CANCELLED", expected.code); }
    }
}
