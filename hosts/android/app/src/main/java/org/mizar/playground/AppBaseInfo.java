package org.mizar.playground;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.function.IntSupplier;
import java.util.function.LongSupplier;

/** Pure envelope and empty-argument policy used by the actual PackageManager bridge. */
final class AppBaseInfo {
    interface Port { Snapshot read() throws Exception; }

    static final class Snapshot {
        final String id, name, version;
        final Long versionCode;

        Snapshot(String id, String name, String version, Long versionCode) {
            this.id = id; this.name = name; this.version = version; this.versionCode = versionCode;
        }
    }

    private AppBaseInfo() {}

    static Map<String, Object> perform(String json, Port port) {
        if (!emptyArguments(json)) return BridgeResult.failure("INVALID_ARGUMENT", "App information accepts an empty JSON object only.");
        try {
            Snapshot snapshot = port.read();
            if (snapshot == null) return BridgeResult.failure("SYSTEM_ERROR", "Installed application information is unavailable.");
            Map<String, Object> data = new LinkedHashMap<>();
            data.put("platform", "android");
            data.put("appId", optional(snapshot.id));
            data.put("appName", optional(snapshot.name));
            data.put("appVersion", optional(snapshot.version));
            data.put("appVersionCode", snapshot.versionCode == null ? null : Long.toString(snapshot.versionCode));
            return BridgeResult.success(data);
        } catch (Exception error) {
            // PackageManager exceptions may contain private paths or package metadata.
            return BridgeResult.failure("SYSTEM_ERROR", "Installed application information is unavailable.");
        } catch (OutOfMemoryError error) {
            return BridgeResult.failure("RESOURCE_EXHAUSTED", "Application information allocation failed.");
        }
    }

    /** No JSON coercion: only an empty object, with the four allowed JSON whitespace characters. */
    static boolean emptyArguments(String json) {
        if (json == null || json.length() > 4096) return false;
        int index = skipSpace(json, 0);
        if (index >= json.length() || json.charAt(index++) != '{') return false;
        index = skipSpace(json, index);
        if (index >= json.length() || json.charAt(index++) != '}') return false;
        return skipSpace(json, index) == json.length();
    }

    private static int skipSpace(String value, int index) {
        while (index < value.length()) {
            char character = value.charAt(index);
            if (character != ' ' && character != '\t' && character != '\n' && character != '\r') break;
            index++;
        }
        return index;
    }

    private static String optional(String value) { return value == null || value.trim().isEmpty() ? null : value; }

    /** Read the long version code on API 28+, without touching that API on older supported hosts. */
    static long versionCode(int sdk, IntSupplier legacy, LongSupplier modern) {
        return sdk >= 28 ? modern.getAsLong() : legacy.getAsInt();
    }
}
