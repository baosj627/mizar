package org.mizar.playground;

import java.nio.CharBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.HashSet;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.Set;

/** Namespace-only inspection; real MMKV allKeys/sync are supplied by Store.
 * Filtering is adapted from the original MizarMmkvModule keys operation, but
 * whole-file disk stats, foreign namespace reads and value exposure are not.
 */
final class StorageInspection {
    static final int ENTRY_LIMIT = 4096, REPLY_LIMIT = 1024 * 1024;
    private static final String EMPTY_REPLY = "{\"backend\":\"mmkv\",\"entries\":[]}";
    private static final String ENTRY_PREFIX = "{\"key\":\"\",\"valueBytes\":";

    static final class Failure extends RuntimeException {
        final String code;
        Failure(String code, String message) { super(message); this.code = code; }
    }

    static final class Request {
        final String namespace;
        final boolean includeValues;
        Request(String namespace, boolean includeValues) { this.namespace = namespace; this.includeValues = includeValues; }
    }

    private StorageInspection() {}

    static Request request(Map<String, Object> arguments, boolean inspection) {
        if (arguments == null || arguments.size() != (inspection ? 2 : 1)
                || !arguments.containsKey("namespace")
                || (inspection && !arguments.containsKey("includeValues"))) throw invalid();
        for (String key : arguments.keySet()) {
            if (!"namespace".equals(key) && !(inspection && "includeValues".equals(key))) throw invalid();
        }
        Object namespace = arguments.get("namespace");
        if (!(namespace instanceof String) || !validNamespace((String) namespace)
                || (inspection && !(arguments.get("includeValues") instanceof Boolean))) throw invalid();
        return new Request((String) namespace, inspection && (Boolean) arguments.get("includeValues"));
    }

    static boolean validNamespace(String namespace) {
        return namespace != null && !namespace.isEmpty() && namespace.length() <= 1024
                && namespace.endsWith(":") && StorageMigration.validNamespacedKey(namespace + "probe");
    }

    static Map<String, Object> inspect(StorageOperations.Store store, String namespace, boolean includeValues) {
        if (!validNamespace(namespace)) throw invalid();
        List<String> selected = new ArrayList<>();
        Set<String> seen = new HashSet<>();
        String[] allKeys = store.keys();
        if (allKeys != null) {
            for (String key : allKeys) {
                // Do not decode, validate or read foreign namespaces/metadata.
                if (key == null || !key.startsWith(namespace)) continue;
                if (!StorageMigration.validNamespacedKey(key) || !seen.add(key)) throw corrupt();
                if (selected.size() >= ENTRY_LIMIT) throw quota();
                selected.add(key);
            }
        }
        Collections.sort(selected); // Raw UTF-16 order; public core sorts decoded logical keys.
        List<Map<String, Object>> entries = new ArrayList<>();
        long replyBytes = EMPTY_REPLY.length();
        for (String key : selected) {
            Integer bytes = null;
            if (includeValues) {
                String value = store.get(key);
                if (!StorageMigration.validJson(value)) throw corrupt();
                try {
                    bytes = StandardCharsets.UTF_8.newEncoder()
                            .onMalformedInput(CodingErrorAction.REPORT)
                            .onUnmappableCharacter(CodingErrorAction.REPORT)
                            .encode(CharBuffer.wrap(value)).remaining();
                } catch (CharacterCodingException error) { throw corrupt(); }
            }
            // Valid canonical URI keys are ASCII with no quote/backslash/control
            // characters, so this is the exact compact reply-data JSON size.
            replyBytes += (entries.isEmpty() ? 0 : 1) + ENTRY_PREFIX.length() + key.length()
                    + (bytes == null ? 4 : Integer.toString(bytes).length()) + 1;
            if (replyBytes > REPLY_LIMIT) throw quota();
            Map<String, Object> entry = new LinkedHashMap<>();
            entry.put("key", key); entry.put("valueBytes", bytes); entries.add(entry);
        }
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("backend", "mmkv"); result.put("entries", entries);
        return result;
    }

    private static Failure invalid() { return new Failure("INVALID_ARGUMENT", "A canonical storage namespace and exact inspection fields are required."); }
    private static Failure corrupt() { return new Failure("STORAGE_ERROR", "Storage namespace contains an invalid key or JSON value."); }
    private static Failure quota() { return new Failure("RESOURCE_EXHAUSTED", "Storage inspection exceeds 4096 entries or 1 MiB reply capacity."); }
}
