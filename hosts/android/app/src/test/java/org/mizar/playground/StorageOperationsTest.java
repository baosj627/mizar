package org.mizar.playground;

import static org.junit.Assert.*;
import java.util.HashMap;
import java.util.Map;
import org.junit.Test;

public class StorageOperationsTest {
    private static final class MemoryStore implements StorageOperations.Store {
        final Map<String, String> values = new HashMap<>();
        boolean commit = true;
        int flushes,trims;
        @Override public String get(String key) { return values.get(key); }
        @Override public boolean set(String key, String value) { values.put(key, value); return commit; }
        @Override public boolean remove(String key) { values.remove(key); return commit; }
        @Override public String[] keys(){return values.keySet().toArray(new String[0]);}
        @Override public void flush(){flushes++;}
        @Override public void trim(){trims++;}
        @Override public long totalSize(){return 8192;}
        @Override public long actualSize(){return 1024;}
    }

    @Test public void preservesJsonAndCoreNamespacedKey() {
        MemoryStore store = new MemoryStore();
        StorageOperations ops = new StorageOperations(() -> store);
        String key = "mizar:playground:development:filter";
        String value = "{\"query\":\"窗口\",\"count\":2}";
        assertNull(ops.get(key).get("data"));
        assertNull(ops.set(key, value).get("data"));
        assertEquals(value, ops.get(key).get("data"));
        assertEquals(value, store.values.get(key));
        assertNull(ops.remove(key).get("data"));
        assertNull(ops.get(key).get("data"));
    }

    @Test public void failedCommitReturnsStorageErrorForSetAndRemove() {
        MemoryStore store = new MemoryStore();
        store.commit = false;
        StorageOperations ops = new StorageOperations(() -> store);
        assertCode("STORAGE_ERROR", ops.set("key", "null"));
        assertCode("STORAGE_ERROR", ops.remove("key"));
    }

    @Test public void exceptionsDoNotPretendStorageSucceeded() {
        StorageOperations ops = new StorageOperations(() -> { throw new IllegalStateException("disk"); });
        assertCode("STORAGE_ERROR", ops.get("key"));
        assertCode("STORAGE_ERROR", ops.set("key", "\"value\""));
        assertCode("STORAGE_ERROR", ops.remove("key"));
    }

    @Test public void invalidArgumentsDoNotOpenStorage() {
        StorageOperations ops = new StorageOperations(() -> { throw new AssertionError("must not open"); });
        assertCode("INVALID_ARGUMENT", ops.get(null));
        assertCode("INVALID_ARGUMENT", ops.set("key", null));
        assertCode("INVALID_ARGUMENT", ops.set("key", ""));
        assertCode("INVALID_ARGUMENT", ops.remove(""));
    }
    @Test public void namespaceClearRemovesCorruptOwnValuesButPreservesOtherAppsAndMigrationMetadata(){
        MemoryStore store=new MemoryStore();String prefix="mizar:test:development:";store.values.put(prefix+"a","broken");store.values.put("mizar:other:development:a","preserve");store.values.put("legacy-storage-v1","complete");StorageOperations ops=new StorageOperations(()->store);Map<String,Object> args=new HashMap<>();args.put("namespace",prefix);
        Map<?,?> result=(Map<?,?>)ops.maintain("clearStorage",args).get("data");assertEquals(1,result.get("removedCount"));assertEquals("namespace",result.get("scope"));assertFalse(store.values.containsKey(prefix+"a"));assertEquals("preserve",store.values.get("mizar:other:development:a"));assertEquals("complete",store.values.get("legacy-storage-v1"));assertEquals(0,((Map<?,?>)ops.maintain("clearStorage",args).get("data")).get("removedCount"));
    }
    @Test public void malformedNamespaceKeyPreflightRejectsBeforeDestructiveMaintenance(){
        MemoryStore store=new MemoryStore();String prefix="mizar:test:development:";store.values.put(prefix+"a","1");store.values.put(prefix+"%41","2");StorageOperations ops=new StorageOperations(()->store);Map<String,Object> args=new HashMap<>();args.put("namespace",prefix);assertCode("STORAGE_ERROR",ops.maintain("clearStorage",args));assertEquals(2,store.values.size());assertEquals(0,store.flushes);
    }
    @Test public void trimCallsActualPortAndReturnsExplicitSharedStoreSdkSizesWithoutClearingKeys(){
        MemoryStore store=new MemoryStore();store.values.put("mizar:test:development:a","1");StorageOperations ops=new StorageOperations(()->store);Map<String,Object> args=new HashMap<>();args.put("namespace","mizar:test:development:");Map<?,?> result=(Map<?,?>)ops.maintain("trimStorage",args).get("data");assertEquals("shared-store",result.get("scope"));assertEquals(8192L,result.get("totalBytes"));assertEquals(1024L,result.get("actualBytes"));assertEquals(1,store.trims);assertEquals(1,store.flushes);assertEquals(1,store.values.size());ops.maintain("getStorageBackendInfo",args);assertEquals(1,store.trims);
    }

    private static void assertCode(String code, Map<String, Object> result) {
        assertNull(result.get("data"));
        assertEquals(code, ((Map<?, ?>) result.get("error")).get("code"));
    }
}
