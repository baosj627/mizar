package org.mizar.playground;

import java.util.Map;

/** Small independently testable boundary; false disk commits are failures, not success. */
final class StorageOperations {
    interface Store {
        String get(String key);
        boolean set(String key, String value);
        boolean remove(String key);
        default String[] keys() { throw new IllegalStateException("Storage enumeration is unavailable."); }
        default void flush() { throw new IllegalStateException("Storage synchronization is unavailable."); }
        default void trim() { throw new IllegalStateException("Storage trimming is unavailable."); }
        default long totalSize() { throw new IllegalStateException("Storage size is unavailable."); }
        default long actualSize() { throw new IllegalStateException("Storage size is unavailable."); }
    }

    interface Factory {
        Store open();
    }

    private final Factory factory;
    private final java.util.function.Predicate<String> fastJson;

    StorageOperations(Factory factory) {
        this(factory, text -> false);
    }

    StorageOperations(Factory factory, java.util.function.Predicate<String> fastJson) {
        this.factory = factory;
        this.fastJson = fastJson;
    }

    Map<String, Object> get(String key) {
        if (!validKey(key)) return invalid();
        try {
            String value = factory.open().get(key);
            if (value != null && !fastJson.test(value) && !StorageMigration.validJson(value)) return storageError("Stored value is not valid JSON.");
            return BridgeResult.success(value);
        } catch (RuntimeException error) {
            return storageError("Persistent storage read failed.");
        }
    }

    Map<String, Object> set(String key, String jsonString) {
        if (!validKey(key) || (!fastJson.test(jsonString) && !StorageMigration.validJson(jsonString))) return invalid();
        try {
            if (!factory.open().set(key, jsonString)) {
                return storageError("Persistent storage commit failed.");
            }
            return BridgeResult.success(null);
        } catch (RuntimeException error) {
            return storageError("Persistent storage write failed.");
        }
    }

    Map<String, Object> remove(String key) {
        if (!validKey(key)) return invalid();
        try {
            if (!factory.open().remove(key)) {
                return storageError("Persistent storage removal commit failed.");
            }
            return BridgeResult.success(null);
        } catch (RuntimeException error) {
            return storageError("Persistent storage removal failed.");
        }
    }

    Map<String, Object> inspect(Map<String, Object> arguments) {
        try {
            StorageInspection.Request request = StorageInspection.request(arguments, true);
            return BridgeResult.success(StorageInspection.inspect(factory.open(), request.namespace, request.includeValues));
        } catch (StorageInspection.Failure failure) {
            return BridgeResult.failure(failure.code, failure.getMessage());
        } catch (RuntimeException error) {
            return storageError("Persistent storage inspection failed.");
        } catch (OutOfMemoryError error) {
            return BridgeResult.failure("RESOURCE_EXHAUSTED", "Persistent storage inspection exceeds memory capacity.");
        }
    }

    Map<String, Object> flush(Map<String, Object> arguments) {
        try {
            StorageInspection.request(arguments, false);
            // MMKV sync() is synchronous but has no error-status return. This
            // means the SDK call returned, not a verified power-loss guarantee.
            factory.open().flush();
            return BridgeResult.success(null);
        } catch (StorageInspection.Failure failure) {
            return BridgeResult.failure(failure.code, failure.getMessage());
        } catch (RuntimeException error) {
            return storageError("Persistent storage synchronization failed.");
        } catch (OutOfMemoryError error) {
            return BridgeResult.failure("RESOURCE_EXHAUSTED", "Persistent storage synchronization exceeds memory capacity.");
        }
    }

    Map<String, Object> maintain(String action, Map<String, Object> arguments) {
        try {
            StorageInspection.Request request = StorageInspection.request(arguments, false);
            Store store = factory.open();
            if ("clearStorage".equals(action)) {
                @SuppressWarnings("unchecked") java.util.List<Map<String, Object>> entries =
                    (java.util.List<Map<String, Object>>)StorageInspection.inspect(store, request.namespace, false).get("entries");
                // Preflight finishes before deletion; only validated owned keys reach remove.
                for (Map<String, Object> entry : entries) if (!store.remove((String)entry.get("key"))) throw new IllegalStateException("Removal failed.");
                store.flush();
                if (!((java.util.List<?>)StorageInspection.inspect(store, request.namespace, false).get("entries")).isEmpty()) throw new IllegalStateException("Removal verification failed.");
                Map<String, Object> result = new java.util.LinkedHashMap<>(); result.put("removedCount", entries.size()); result.put("scope", "namespace");
                return BridgeResult.success(result);
            }
            if (!"trimStorage".equals(action) && !"getStorageBackendInfo".equals(action)) return invalid();
            if ("trimStorage".equals(action)) { store.trim(); store.flush(); }
            long total = store.totalSize(), actual = store.actualSize();
            if (total < 0 || actual < 0 || actual > total || total > 9007199254740991L) throw new IllegalStateException("Invalid SDK size.");
            Map<String, Object> result = new java.util.LinkedHashMap<>(); result.put("backend", "mmkv"); result.put("scope", "shared-store"); result.put("totalBytes", total); result.put("actualBytes", actual);
            return BridgeResult.success(result);
        } catch (StorageInspection.Failure failure) { return BridgeResult.failure(failure.code, failure.getMessage()); }
        catch (RuntimeException error) { return storageError("Persistent storage maintenance failed."); }
        catch (OutOfMemoryError error) { return BridgeResult.failure("RESOURCE_EXHAUSTED", "Storage maintenance exceeds memory capacity."); }
    }

    private static boolean validKey(String key) {
        // The core owns appId/environment namespacing. Do not modify or double-prefix keys.
        return key != null && !key.isEmpty();
    }

    private static Map<String, Object> invalid() {
        return BridgeResult.failure("INVALID_ARGUMENT", "A key and serialized JSON value are required.");
    }

    private static Map<String, Object> storageError(String message) {
        return BridgeResult.failure("STORAGE_ERROR", message);
    }
}
