package org.mizar.playground;

import java.util.*;
import org.junit.Test;
import static org.junit.Assert.*;

/** Actual production entry journal/owners; Android Intent/UI delivery is not simulated as hardware proof. */
public class MizarAppEnterEventsTest {
    private MizarAppEnterEvents source() { MizarAppEnterEvents source = new MizarAppEnterEvents(() -> 123456); source.capture(true, "mizar-test://entry/first?a=1", "test.launch", "/first", null, new LinkedHashMap<>(), true); return source; }
    @Test public void initialRemainsFixedAndSamePayloadWarmEntriesAdvanceSequence() throws Exception {
        MizarAppEnterEvents source = source();
        source.capture(false, "mizar-test://entry/warm", "test.enter", "/warm", null, Map.of("hello", "world"), true);
        source.capture(false, "mizar-test://entry/warm", "test.enter", "/warm", null, Map.of("hello", "world"), true);
        assertEquals("launch", source.snapshot(true).get("kind")); assertEquals(0L, source.snapshot(true).get("sequence"));
        assertEquals("reenter", source.snapshot(false).get("kind")); assertEquals(2L, source.snapshot(false).get("sequence")); assertEquals("android-activity", source.snapshot(false).get("source"));
        source.capture(true, null, null, null, null, null, false); assertEquals("mizar-test://entry/first?a=1", source.snapshot(true).get("url"));
    }
    @Test public void backgroundResumeDoesNotRecycleOldUriOrParameters() throws Exception {
        MizarAppEnterEvents source = source(); source.resume(); Map<String, Object> receipt = source.snapshot(false);
        for (String key : new String[]{"url", "action", "path", "scene", "parameters"}) assertNull(key, receipt.get(key));
        assertEquals(false, receipt.get("parametersComplete")); assertEquals(1L, receipt.get("sequence")); assertEquals("reenter", receipt.get("kind"));
    }
    @Test public void primitivesAreProjectedAndComplexAndUnsafeNumbersAreHonest() throws Exception {
        MizarAppEnterEvents source = source(); Map<String, Object> parameters = new LinkedHashMap<>();
        parameters.put("text", "开阳😀"); parameters.put("integer", 42L); parameters.put("fraction", 1.25); parameters.put("boolean", true); parameters.put("null", null);
        parameters.put("object", Map.of("secret", "never log")); parameters.put("array", Arrays.asList(1)); parameters.put("nan", Double.NaN); parameters.put("infinite", Double.POSITIVE_INFINITY); parameters.put("unsafe", 9007199254740992L);
        source.capture(false, null, null, null, null, parameters, true); Map<?, ?> result = (Map<?, ?>)source.snapshot(false).get("parameters");
        assertEquals(5, result.size()); assertEquals("开阳😀", result.get("text")); assertTrue(result.containsKey("null")); assertEquals(false, source.snapshot(false).get("parametersComplete"));
    }
    @Test public void snapshotAndEachOwnerHaveIndependentMutableParameters() throws Exception {
        MizarAppEnterEvents source = source(); Map<String, Object> input = new LinkedHashMap<>(); input.put("value", "old"); source.capture(false, null, null, null, null, input, true); input.put("value", "changed");
        Map<String, Object> query = source.snapshot(false); ((Map)query.get("parameters")).put("value", "query mutation");
        List<Map<String, Object>> peer = new ArrayList<>();
        source.owner((o, id, g, r) -> ((Map)r.get("parameters")).put("value", "observer mutation")).start("same");
        source.owner((o, id, g, r) -> peer.add(r)).start("same");
        assertEquals("old", ((Map)peer.get(0).get("parameters")).get("value")); assertEquals("old", ((Map)source.snapshot(false).get("parameters")).get("value"));
    }
    @Test public void utf8AndEscapedJsonBudgetsRejectWithoutFalseCompleteness() throws Exception {
        MizarAppEnterEvents source = source(); Map<String, Object> parameters = new LinkedHashMap<>();
        parameters.put("a".repeat(65), "bad"); parameters.put("long", "x".repeat(1025)); parameters.put("surrogate", "\ud800");
        for (int index = 0; index < 64; index++) parameters.put("v" + index, "x");
        source.capture(false, "x".repeat(8193), null, "/path", null, parameters, true);
        assertNull(source.snapshot(false).get("parameters")); assertNull(source.snapshot(false).get("url")); assertNull(source.snapshot(false).get("path")); assertEquals(false, source.snapshot(false).get("parametersComplete"));
        parameters.clear(); for (int index = 0; index < 64; index++) parameters.put("v" + index, "\0".repeat(1024));
        source.capture(false, null, null, null, null, parameters, true);
        assertTrue(((Map)source.snapshot(false).get("parameters")).size() < 64); assertEquals(false, source.snapshot(false).get("parametersComplete"));
        assertFalse(MizarAppEnterEvents.text("开".repeat(2731), 8192, 8192)); assertFalse(MizarAppEnterEvents.text("\ud800", 1024, 4096));
    }
    @Test public void subscribersReceiveCurrentSnapshotStopIsIdempotentAndRuntimeCloseLeavesSourceAlive() throws Exception {
        MizarAppEnterEvents source = source(); List<Long> one = new ArrayList<>(), two = new ArrayList<>();
        MizarAppEnterEvents.Owner first = source.owner((o,id,g,r)->one.add((Long)r.get("sequence"))), second = source.owner((o,id,g,r)->two.add((Long)r.get("sequence")));
        first.start("same"); second.start("same"); first.stop("same"); first.stop("same"); source.resume(); first.close(); source.resume();
        assertEquals(Arrays.asList(0L), one); assertEquals(Arrays.asList(0L, 1L, 2L), two); assertTrue(source.ready());
        source.owner((o,id,g,r)->one.add((Long)r.get("sequence"))).start("new-runtime"); assertEquals(Arrays.asList(0L, 2L), one);
    }
    @Test public void callbackCanStopItselfAndReentrantEntryKeepsPeerSequenceInOrder() throws Exception {
        MizarAppEnterEvents source = source(); List<Long> peer = new ArrayList<>();
        MizarAppEnterEvents.Owner first = source.owner((o,id,g,r)-> { if ((Long)r.get("sequence") == 1L) source.resume(); });
        first.start("first"); source.owner((o,id,g,r)->peer.add((Long)r.get("sequence"))).start("peer"); source.resume();
        assertEquals(Arrays.asList(0L, 1L, 2L), peer);
        source.owner((o,id,g,r)->o.stop(id)).start("self"); source.resume();
    }
    @Test public void throwingObserverCannotPreventPeerAndRetirementCancelsOwnersAndReads() throws Exception {
        MizarAppEnterEvents source = source(); List<Long> peer = new ArrayList<>();
        source.owner((o,id,g,r)-> { throw new IllegalStateException("private payload must not be logged"); }).start("throwing");
        MizarAppEnterEvents.Owner owner = source.owner((o,id,g,r)->peer.add((Long)r.get("sequence"))); owner.start("peer"); source.retire(); source.resume();
        assertEquals(Arrays.asList(0L), peer); assertFalse(source.ready());
        assertEquals("CANCELLED", assertThrows(MizarAppEnterEvents.Failure.class, () -> source.snapshot(true)).code);
        assertEquals("CANCELLED", assertThrows(MizarAppEnterEvents.Failure.class, () -> owner.start("new")).code);
    }
    @Test public void nativeOptionsRequireExactFieldsAndIdsAndBoundListenerCounts() throws Exception {
        assertNull(MizarAppEnterEvents.arguments("getLaunchOptions", Collections.emptyMap()));
        assertThrows(MizarAppEnterEvents.Failure.class, () -> MizarAppEnterEvents.arguments("getEnterOptions", Map.of("url", "x")));
        for (Object id : Arrays.asList("", "x\n", "x".repeat(129), 1, true, null)) { Map<String,Object> args = new HashMap<>(); args.put("subscriptionId", id); assertThrows(MizarAppEnterEvents.Failure.class, () -> MizarAppEnterEvents.arguments("startAppEnterListener", args)); }
        MizarAppEnterEvents source = source(); MizarAppEnterEvents.Owner owner = source.owner((o,id,g,r)->{});
        for (int index = 0; index < 32; index++) owner.start("id"+index);
        assertEquals("RESOURCE_EXHAUSTED", assertThrows(MizarAppEnterEvents.Failure.class, () -> owner.start("overflow")).code);
        assertThrows(MizarAppEnterEvents.Failure.class, () -> owner.start("id0"));
    }
}
