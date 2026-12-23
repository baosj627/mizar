package org.mizar.playground;

import java.util.*;
import java.util.concurrent.atomic.AtomicLong;
import org.junit.Test;
import static org.junit.Assert.*;

/** Actual production observer registry, with a modeled OS source; device settings are not modified. */
public class MizarSystemPreferencesEventsTest {
    private static final class Source implements MizarSystemPreferencesEvents.Source {
        final Map<String, Object> actual = new LinkedHashMap<>();
        Runnable refresh; int starts, stops; boolean failRead, failStart;
        Source() {
            actual.put("theme", "light"); actual.put("language", "zh-Hans-CN"); actual.put("region", "CN");
            actual.put("timeZone", "Asia/Shanghai"); actual.put("utcOffsetMinutes", 480); actual.put("fontScale", 1.2f);
            actual.put("source", "android-configuration");
        }
        public Map<String, Object> read(long timestamp) {
            if (failRead) throw new IllegalStateException("private OS error");
            Map<String, Object> result = new LinkedHashMap<>(actual); result.put("timestamp", timestamp); return result;
        }
        public void start(Runnable listener) { starts++; refresh = listener; if (failStart) throw new IllegalStateException("private OS error"); }
        public void stop() { stops++; refresh = null; }
        void change(String name, Object value) { actual.put(name, value); if (refresh != null) refresh.run(); }
    }
    @Test public void queriesAreFreshActualSnapshotsAndDoNotAttachObservers() throws Exception {
        Source source = new Source(); AtomicLong clock = new AtomicLong(100);
        MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, clock::get);
        assertEquals(8, events.snapshot().size()); assertEquals(100L, events.snapshot().get("timestamp"));
        source.actual.put("theme", "dark"); clock.set(200);
        assertEquals("dark", events.snapshot().get("theme")); assertEquals(200L, events.snapshot().get("timestamp")); assertEquals(0, source.starts);
        events.snapshot().put("theme", "mutated"); assertEquals("dark", events.snapshot().get("theme"));
    }
    @Test public void argumentsRejectExtrasInvalidTypesAndNonAsciiIds() throws Exception {
        assertNull(MizarSystemPreferencesEvents.arguments("getSystemPreferences", Collections.emptyMap()));
        assertEquals("id:1", MizarSystemPreferencesEvents.arguments("startSystemPreferencesListener", Collections.singletonMap("subscriptionId", "id:1")));
        for (Map<String, Object> args : Arrays.<Map<String, Object>>asList(Collections.emptyMap(), Collections.singletonMap("subscriptionId", null), Collections.singletonMap("subscriptionId", 1), Collections.singletonMap("subscriptionId", " a"), Collections.singletonMap("subscriptionId", "中"), Collections.singletonMap("subscriptionId", "a".repeat(129)), Map.of("subscriptionId", "s", "theme", "dark")))
            assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> MizarSystemPreferencesEvents.arguments("startSystemPreferencesListener", args));
        assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> MizarSystemPreferencesEvents.arguments("getSystemPreferences", Collections.singletonMap("subscriptionId", "s")));
        assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> MizarSystemPreferencesEvents.arguments("unknown", Collections.emptyMap()));
    }
    @Test public void attachesOnceAndInitialSnapshotsUseActualValues() throws Exception {
        Source source = new Source(); MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, () -> 1L);
        List<Map<String, Object>> seen = new ArrayList<>();
        MizarSystemPreferencesEvents.Owner first = events.owner((owner, id, token, snapshot) -> seen.add(snapshot));
        MizarSystemPreferencesEvents.Owner second = events.owner((owner, id, token, snapshot) -> seen.add(snapshot));
        first.start("one"); second.start("two"); assertEquals(1, source.starts); assertEquals(2, seen.size());
        assertEquals("zh-Hans-CN", seen.get(0).get("language"));
        first.stop("one"); first.stop("one"); assertEquals(0, source.stops);
        second.stop("two"); assertEquals(1, source.stops);
        first.start("new"); assertEquals(2, source.starts); first.close(); assertEquals(2, source.stops);
    }
    @Test public void excludesTimestampFromChangeDedupAndUsesActualChangedState() throws Exception {
        Source source = new Source(); AtomicLong clock = new AtomicLong(10);
        MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, clock::get); List<Map<String, Object>> seen = new ArrayList<>();
        events.owner((owner, id, token, snapshot) -> seen.add(snapshot)).start("s");
        clock.set(20); events.refresh(); assertEquals(1, seen.size());
        source.change("utcOffsetMinutes", -300); assertEquals(2, seen.size()); assertEquals(-300, seen.get(1).get("utcOffsetMinutes")); assertEquals(20L, seen.get(1).get("timestamp"));
        clock.set(30); source.change("theme", "dark"); assertEquals("dark", seen.get(2).get("theme"));
    }
    @Test public void listenerBudgetsAndIdsAreOwnedByEachRuntime() throws Exception {
        Source source = new Source(); MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, () -> 1L);
        MizarSystemPreferencesEvents.Owner first = events.owner((o, id, t, s) -> {}), second = events.owner((o, id, t, s) -> {});
        for (int index = 0; index < 32; index++) first.start("s" + index);
        assertEquals("RESOURCE_EXHAUSTED", assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> first.start("overflow")).code);
        assertEquals("INVALID_ARGUMENT", assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> first.start("s0")).code);
        second.start("s0"); first.stop("s0"); first.start("replacement"); first.close(); assertEquals(0, source.stops);
        second.close(); assertEquals(1, source.stops);
    }
    @Test public void stoppedAndReplacedSubscriptionsFenceQueuedTokensAndRetiredCallbacks() throws Exception {
        Source source = new Source(); MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, () -> 1L); List<Long> tokens = new ArrayList<>();
        MizarSystemPreferencesEvents.Owner owner = events.owner((o, id, token, snapshot) -> tokens.add(token)); owner.start("s");
        long retired = tokens.get(0); Runnable late = source.refresh; owner.stop("s"); owner.start("s");
        long current = tokens.get(1); assertFalse(owner.active("s", retired)); assertTrue(owner.active("s", current));
        owner.close(); late.run(); assertFalse(owner.active("s", current)); assertEquals(2, tokens.size());
        assertEquals("CANCELLED", assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> owner.start("new")).code);
    }
    @Test public void observerMutationAndExceptionsDoNotAffectHostOrOtherOwners() throws Exception {
        Source source = new Source(); MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, () -> 1L); List<Map<String, Object>> seen = new ArrayList<>();
        events.owner((o, id, t, snapshot) -> { snapshot.put("theme", "bad"); throw new IllegalStateException("private consumer"); }).start("bad");
        events.owner((o, id, t, snapshot) -> seen.add(snapshot)).start("good"); source.change("theme", "dark");
        assertEquals("dark", seen.get(1).get("theme")); assertEquals("dark", events.snapshot().get("theme"));
    }
    @Test public void separateActivitySourcesNeverCrossDeliver() throws Exception {
        Source first = new Source(), second = new Source(); second.actual.put("language", "en-US");
        List<String> a = new ArrayList<>(), b = new ArrayList<>();
        MizarSystemPreferencesEvents one = new MizarSystemPreferencesEvents(first, () -> 1L), two = new MizarSystemPreferencesEvents(second, () -> 1L);
        one.owner((o, id, t, s) -> a.add((String)s.get("language"))).start("same-id");
        two.owner((o, id, t, s) -> b.add((String)s.get("language"))).start("same-id"); first.change("language", "fr-FR");
        assertEquals(Arrays.asList("zh-Hans-CN", "fr-FR"), a); assertEquals(Collections.singletonList("en-US"), b);
    }
    @Test public void partialStartFailureCleansObserverAndDoesNotClaimSuccess() throws Exception {
        Source source = new Source(); source.failStart = true; MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, () -> 1L); List<Map<String, Object>> seen = new ArrayList<>();
        MizarSystemPreferencesEvents.Owner owner = events.owner((o, id, t, s) -> seen.add(s));
        assertEquals("SYSTEM_ERROR", assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> owner.start("s")).code);
        assertEquals(1, source.stops); assertEquals(0, seen.size()); assertNull(source.refresh);
        source.failStart = false; owner.start("s"); assertEquals(1, seen.size());
    }
    @Test public void readFailuresAreTypedAndDoNotFabricateValues() throws Exception {
        Source source = new Source(); source.failRead = true; MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, () -> 1L);
        MizarSystemPreferencesEvents.Failure error = assertThrows(MizarSystemPreferencesEvents.Failure.class, events::snapshot);
        assertEquals("SYSTEM_ERROR", error.code); assertFalse(error.getMessage().contains("private"));
        assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> events.owner((o, id, t, s) -> {}).start("s")); assertEquals(0, source.starts);
    }
    @Test public void destructionDetachesAndSuppressesLateCallbacksAndFurtherReads() throws Exception {
        Source source = new Source(); MizarSystemPreferencesEvents events = new MizarSystemPreferencesEvents(source, () -> 1L); List<Map<String, Object>> seen = new ArrayList<>();
        MizarSystemPreferencesEvents.Owner owner = events.owner((o, id, t, s) -> seen.add(s)); owner.start("s"); Runnable late = source.refresh;
        events.close(); events.close(); source.actual.put("theme", "dark"); late.run();
        assertEquals(1, seen.size()); assertEquals(1, source.stops);
        assertEquals("CANCELLED", assertThrows(MizarSystemPreferencesEvents.Failure.class, events::snapshot).code);
        assertThrows(MizarSystemPreferencesEvents.Failure.class, () -> events.owner((o, id, t, s) -> {}));
    }
}
