package org.mizar.playground;

import static org.junit.Assert.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import org.junit.Test;

/** Runs the actual production inspection/filter/size policy without JNI. */
public class StorageInspectionTest {
    private static final String NS = "mizar:mizar.app:development:";

    private static final class MemoryStore implements StorageOperations.Store {
        final Map<String, String> values = new LinkedHashMap<>();
        final List<String> reads = new ArrayList<>();
        String[] inventory;
        int flushes;
        boolean failKeys, failFlush;
        @Override public String get(String key) { reads.add(key); return values.get(key); }
        @Override public boolean set(String key, String value) { values.put(key, value); return true; }
        @Override public boolean remove(String key) { values.remove(key); return true; }
        @Override public String[] keys() {
            if (failKeys) throw new IllegalStateException("backend unavailable");
            return inventory == null ? values.keySet().toArray(new String[0]) : inventory;
        }
        @Override public void flush() { flushes++; if (failFlush) throw new IllegalStateException("flush failed"); }
    }

    @Test public void keysOnlyFiltersBeforeReadingAndDoesNotExposeMetadataOrForeignValues() {
        MemoryStore store = new MemoryStore();
        store.values.put(NS + "z", "broken JSON");
        store.values.put(NS + "%E4%B8%AD%E6%96%87", "\"中😀\"");
        store.values.put("mizar:mizar.app:production:x", "broken foreign JSON");
        store.values.put("mizar:another:development:x", "broken foreign JSON");
        store.values.put(StorageMigration.MARKER, "complete");
        Map<String, Object> result = inspect(store, false);
        assertEquals("mmkv", result.get("backend"));
        assertEquals(Arrays.asList(NS + "%E4%B8%AD%E6%96%87", NS + "z"), keys(result));
        for (Map<?, ?> entry : entries(result)) assertNull(entry.get("valueBytes"));
        assertTrue(store.reads.isEmpty()); assertEquals(5, store.values.size());
    }

    @Test public void valueSizesAreStrictUtf8OriginalJsonAndNotMmkvPhysicalSize() {
        MemoryStore store = new MemoryStore();
        store.values.put(NS + "a", "  {\"中文\":[1,true,null,\"😀\"]}  ");
        store.values.put(NS + "b", "null");
        store.values.put(NS + "c", "\"\\uD800\"");
        store.values.put("mizar:foreign:development:a", "bad");
        Map<String, Object> result = inspect(store, true);
        for (Map<?, ?> entry : entries(result)) {
            String key = (String) entry.get("key");
            assertEquals(store.values.get(key).getBytes(StandardCharsets.UTF_8).length, entry.get("valueBytes"));
            assertFalse(entry.containsKey("value"));
        }
        assertEquals(Arrays.asList(NS + "a", NS + "b", NS + "c"), store.reads);
    }

    @Test public void corruptedValuesAndInvalidUtf16FailWithoutPartialSuccess() {
        for (String bad : new String[]{null, "broken", "\"bad\uD800\"", "{\"x\":1,}"}) {
            MemoryStore store = new MemoryStore(); store.values.put(NS + "a", "1"); store.values.put(NS + "b", bad);
            assertCode("STORAGE_ERROR", new StorageOperations(() -> store).inspect(arguments(true)));
            assertEquals(bad, store.values.get(NS + "b")); assertEquals(0, store.flushes);
        }
    }

    @Test public void onlyMatchingMalformedOrDuplicateKeysAreRejected() {
        for (String malformed : new String[]{NS, NS + "%2f", NS + "%41", NS + "%FF", NS + "中", NS + "a:b"}) {
            MemoryStore store = new MemoryStore(); store.inventory = new String[]{"foreign:bad", malformed};
            assertCode("STORAGE_ERROR", new StorageOperations(() -> store).inspect(arguments(false)));
            assertTrue(store.reads.isEmpty());
        }
        MemoryStore duplicate = new MemoryStore(); duplicate.inventory = new String[]{NS + "x", NS + "x"};
        assertCode("STORAGE_ERROR", new StorageOperations(() -> duplicate).inspect(arguments(false)));
        MemoryStore foreign = new MemoryStore(); foreign.inventory = new String[]{null, "foreign:bad", "foreign:bad"};
        assertTrue(entries(inspect(foreign, true)).isEmpty()); assertTrue(foreign.reads.isEmpty());
    }

    @Test public void validatesExactPayloadBeforeOpeningStorage() {
        StorageOperations operations = new StorageOperations(() -> { throw new AssertionError("must not open"); });
        for (Map<String, Object> args : Arrays.<Map<String, Object>>asList(
                Map.of(), Map.of("namespace", NS), Map.of("namespace", NS, "includeValues", "true"),
                Map.of("namespace", NS, "includeValues", true, "all", true),
                Map.of("namespace", "mizar:a:b:no-colon", "includeValues", false),
                Map.of("namespace", "mizar:%61:b:", "includeValues", false),
                Map.of("namespace", "mizar:a:b:" + "a".repeat(1024), "includeValues", false))) {
            assertCode("INVALID_ARGUMENT", operations.inspect(args));
        }
        for (Map<String, Object> args : Arrays.<Map<String, Object>>asList(Map.of(),
                Map.of("namespace", NS, "includeValues", false), Map.of("namespace", 1))) {
            assertCode("INVALID_ARGUMENT", operations.flush(args));
        }
    }

    @Test public void namespaceCanonicalEncodingAndExactLengthLimitMatchCore() {
        assertTrue(StorageInspection.validNamespace("mizar:a:b:"));
        assertTrue(StorageInspection.validNamespace("mizar:%E4%B8%AD:prod%3Aenv:"));
        String boundary = "mizar:" + "a".repeat(1015) + ":b:";
        assertEquals(1024, boundary.length()); assertTrue(StorageInspection.validNamespace(boundary));
        assertFalse(StorageInspection.validNamespace("mizar:" + "a".repeat(1016) + ":b:"));
        for (String namespace : new String[]{null, "", "mizar:a:b", "mizar:a:b:x:", "mizar:%2f:b:", "mizar:a::", "mizar:中:b:"})
            assertFalse(namespace, StorageInspection.validNamespace(namespace));
    }

    @Test public void matchingEntryLimitIs4096AndForeignKeysDoNotConsumeIt() {
        MemoryStore store = new MemoryStore();
        for (int index = 0; index < StorageInspection.ENTRY_LIMIT; index++) store.values.put(NS + "k" + index, "null");
        store.values.put("foreign", "bad");
        assertEquals(StorageInspection.ENTRY_LIMIT, entries(inspect(store, false)).size());
        store.values.put(NS + "overflow", "null");
        assertCode("RESOURCE_EXHAUSTED", new StorageOperations(() -> store).inspect(arguments(false)));
        assertTrue(store.reads.isEmpty()); assertEquals(StorageInspection.ENTRY_LIMIT + 2, store.values.size());
    }

    @Test public void exactCompactReplyDataByteLimitHasNoPartialSuccess() {
        String empty = "{\"backend\":\"mmkv\",\"entries\":[]}";
        String entry = "{\"key\":\"\",\"valueBytes\":null}";
        int keyLength = StorageInspection.REPLY_LIMIT - empty.length() - entry.length();
        MemoryStore store = new MemoryStore();
        String key = NS + "x".repeat(keyLength - NS.length()); store.values.put(key, "1");
        Map<String, Object> success = inspect(store, false);
        assertEquals(key, entries(success).get(0).get("key"));
        store.values.clear(); store.values.put(key + "x", "1");
        assertCode("RESOURCE_EXHAUSTED", new StorageOperations(() -> store).inspect(arguments(false)));
        assertTrue(store.reads.isEmpty()); assertEquals(1, store.values.size());
    }

    @Test public void valueSizeDigitsAreIncludedInReplyBudget() {
        String empty = "{\"backend\":\"mmkv\",\"entries\":[]}";
        String entry = "{\"key\":\"\",\"valueBytes\":1026}";
        int keyLength = StorageInspection.REPLY_LIMIT - empty.length() - entry.length();
        MemoryStore store = new MemoryStore();
        String key = NS + "x".repeat(keyLength - NS.length());
        store.values.put(key, "\"" + "v".repeat(1024) + "\""); assertEquals(1, entries(inspect(store, true)).size());
        store.values.clear(); store.values.put(key + "x", "\"" + "v".repeat(1024) + "\"");
        assertCode("RESOURCE_EXHAUSTED", new StorageOperations(() -> store).inspect(arguments(true)));
    }

    @Test public void flushUsesActualBackendHookWithoutEnumeratingOrReadingValues() {
        MemoryStore store = new MemoryStore(); store.failKeys = true; store.values.put(NS + "a", "broken");
        StorageOperations operations = new StorageOperations(() -> store);
        assertNull(operations.flush(Map.of("namespace", NS)).get("data"));
        assertEquals(1, store.flushes); assertTrue(store.reads.isEmpty());
        store.failFlush = true; assertCode("STORAGE_ERROR", operations.flush(Map.of("namespace", NS)));
        assertEquals(2, store.flushes); assertEquals("broken", store.values.get(NS + "a"));
    }

    @Test public void initializationAndEnumerationFailuresAreTypedAndNeverMutate() {
        StorageOperations unavailable = new StorageOperations(() -> { throw new IllegalStateException("init"); });
        assertCode("STORAGE_ERROR", unavailable.inspect(arguments(false)));
        assertCode("STORAGE_ERROR", unavailable.flush(Map.of("namespace", NS)));
        MemoryStore store = new MemoryStore(); store.values.put(NS + "a", "1"); store.failKeys = true;
        assertCode("STORAGE_ERROR", new StorageOperations(() -> store).inspect(arguments(true)));
        assertEquals(1, store.values.size()); assertEquals(0, store.flushes);
    }

    @Test public void memoryAllocationFailuresCannotPretendInspectionSucceeded() {
        StorageOperations operations = new StorageOperations(() -> { throw new OutOfMemoryError("modeled allocation"); });
        assertCode("RESOURCE_EXHAUSTED", operations.inspect(arguments(false)));
        assertCode("RESOURCE_EXHAUSTED", operations.flush(Map.of("namespace", NS)));
    }

    private static Map<String, Object> arguments(boolean values) { return Map.of("namespace", NS, "includeValues", values); }
    @SuppressWarnings("unchecked")
    private static Map<String, Object> inspect(MemoryStore store, boolean values) {
        Map<String, Object> reply = new StorageOperations(() -> store).inspect(arguments(values));
        assertFalse(reply.toString(), reply.containsKey("error")); return (Map<String, Object>) reply.get("data");
    }
    @SuppressWarnings("unchecked")
    private static List<Map<?, ?>> entries(Map<String, Object> result) { return (List<Map<?, ?>>) result.get("entries"); }
    private static List<String> keys(Map<String, Object> result) {
        List<String> resultKeys = new ArrayList<>(); for (Map<?, ?> entry : entries(result)) resultKeys.add((String) entry.get("key")); return resultKeys;
    }
    private static void assertCode(String code, Map<String, Object> reply) {
        assertNull(reply.get("data")); assertEquals(code, ((Map<?, ?>) reply.get("error")).get("code"));
    }
}
