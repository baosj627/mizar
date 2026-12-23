package org.mizar.playground;

import static org.junit.Assert.*;
import java.util.LinkedHashMap;
import java.util.Map;
import org.junit.Test;

public class StorageMigrationTest {
    private static final String KEY = "mizar:mizar.app:development:%E4%B8%AD%E6%96%87";
    private static final class MemoryStore implements StorageMigration.Store {
        final Map<String, String> values = new LinkedHashMap<>();
        boolean failWrite, failFlush, loseOnFlush;
        @Override public boolean contains(String key) { return values.containsKey(key); }
        @Override public String get(String key) { return values.get(key); }
        @Override public boolean set(String key, String value) { values.put(key, value); return !failWrite; }
        @Override public boolean remove(String key) { values.remove(key); return true; }
        @Override public void flush() {
            if (loseOnFlush) values.clear();
            if (failFlush) throw new IllegalStateException("flush");
        }
    }
    @Test public void importsJsonVerbatimAndRetainsSource() {
        Map<String, Object> source = new LinkedHashMap<>(); source.put(KEY, "{\"中文\":[1,true,null]}");
        source.put("foreign", 7); source.put("mizar:not-canonical", "bad");
        MemoryStore target = new MemoryStore(), metadata = new MemoryStore();
        StorageMigration.migrate(() -> source, target, metadata);
        assertEquals(source.get(KEY), target.get(KEY)); assertEquals(3, source.size());
        assertEquals("complete", metadata.get(StorageMigration.MARKER)); assertEquals(1, target.values.size());
    }
    @Test public void existingDestinationWinsAndDeletionDoesNotResurrect() {
        MemoryStore target = new MemoryStore(), metadata = new MemoryStore(); target.set(KEY, "2");
        StorageMigration.migrate(() -> Map.of(KEY, "1"), target, metadata); assertEquals("2", target.get(KEY));
        target.remove(KEY);
        StorageMigration.migrate(() -> { throw new AssertionError("completed migration cannot read source"); }, target, metadata);
        assertNull(target.get(KEY));
    }
    @Test public void completePreflightProtectsDestinationOnCorruptSource() {
        MemoryStore target = new MemoryStore(), metadata = new MemoryStore();
        Map<String, Object> source = new LinkedHashMap<>(); source.put(KEY, "1"); source.put(KEY + "2", "broken");
        assertThrows(IllegalStateException.class, () -> StorageMigration.migrate(() -> source, target, metadata));
        assertTrue(target.values.isEmpty()); assertTrue(metadata.values.isEmpty()); assertEquals(2, source.size());
        assertThrows(IllegalStateException.class, () -> StorageMigration.migrate(() -> Map.of(KEY, 1), target, metadata));
    }
    @Test public void corruptDestinationIsNotOverwrittenOrMarkedComplete() {
        MemoryStore target = new MemoryStore(), metadata = new MemoryStore(); target.set(KEY, "broken");
        assertThrows(IllegalStateException.class, () -> StorageMigration.migrate(() -> Map.of(KEY, "1"), target, metadata));
        assertEquals("broken", target.get(KEY)); assertTrue(metadata.values.isEmpty());
    }
    @Test public void interruptedCopyRetriesWithoutOverwritingPreviouslyCopiedRecord() {
        MemoryStore target = new MemoryStore(), metadata = new MemoryStore(); target.failWrite = true;
        assertThrows(IllegalStateException.class, () -> StorageMigration.migrate(() -> Map.of(KEY, "1"), target, metadata));
        assertTrue(metadata.values.isEmpty()); target.failWrite = false;
        StorageMigration.migrate(() -> Map.of(KEY, "2"), target, metadata);
        assertEquals("1", target.get(KEY)); assertEquals("complete", metadata.get(StorageMigration.MARKER));
    }
    @Test public void flushLossOrFailureCannotWriteCompleteMarker() {
        for (boolean lose : new boolean[] { true, false }) {
            MemoryStore target = new MemoryStore(), metadata = new MemoryStore();
            target.loseOnFlush = lose; target.failFlush = !lose;
            assertThrows(IllegalStateException.class, () -> StorageMigration.migrate(() -> Map.of(KEY, "1"), target, metadata));
            assertTrue(metadata.values.isEmpty());
        }
    }
    @Test public void failedMarkerThatMutatedIsRemovedAndRetried() {
        MemoryStore target = new MemoryStore(), metadata = new MemoryStore(); metadata.failWrite = true;
        assertThrows(IllegalStateException.class, () -> StorageMigration.migrate(() -> Map.of(KEY, "1"), target, metadata));
        assertFalse(metadata.contains(StorageMigration.MARKER)); metadata.failWrite = false;
        StorageMigration.migrate(() -> Map.of(KEY, "1"), target, metadata);
        assertEquals("complete", metadata.get(StorageMigration.MARKER));
    }
    @Test public void emptySourceStillCommitsMarkerAndBadMarkerNeverReimports() {
        MemoryStore target = new MemoryStore(), metadata = new MemoryStore();
        StorageMigration.migrate(Map::of, target, metadata); assertEquals("complete", metadata.get(StorageMigration.MARKER));
        metadata.set(StorageMigration.MARKER, "invalid");
        assertThrows(IllegalStateException.class, () -> StorageMigration.migrate(() -> Map.of(KEY, "1"), target, metadata));
        assertTrue(target.values.isEmpty());
    }
    @Test public void canonicalNamespaceMatchesEncodeURIComponentWithoutNewLengthLimit() {
        for (String key : new String[] { KEY, "mizar:a:b:%2F", "mizar:a:b:!~*'()", "mizar:a:b:" + "a".repeat(600) }) assertTrue(key, StorageMigration.validNamespacedKey(key));
        for (String key : new String[] { "mizar:a:b:", "mizar:a:b:%2f", "mizar:a:b:%41", "mizar:a:b:%FF", "mizar:a:b:中", "mizar:a:b:c:d" }) assertFalse(key, StorageMigration.validNamespacedKey(key));
    }
    @Test public void jsonValidationAcceptsAllRootsAndRejectsMalformedGrammar() {
        for (String value : new String[] { "null", "false", "true", "0", "-1.2e+3", "\"中文😀\"", "[]", "{}", "{\"x\":[1,null]}" }) assertTrue(value, StorageMigration.validJson(value));
        for (String value : new String[] { "", "undefined", "NaN", "01", "1.", "-", "[1,]", "{\"x\":1,}", "1 2", "\"line\n\"", "\"\\u00GG\"" }) assertFalse(value, StorageMigration.validJson(value));
    }
}
