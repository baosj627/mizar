package org.mizar.playground;

import java.io.ByteArrayOutputStream;
import java.nio.ByteBuffer;
import java.nio.charset.CharacterCodingException;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.ArrayDeque;
import java.util.LinkedHashMap;
import java.util.Map;

/** Restartable, process-serialized migration policy, independent of Android/JNI for tests. */
final class StorageMigration {
    static final String MARKER = "legacy-storage-v1";
    static final String COMPLETE = "complete";

    interface Store extends StorageOperations.Store {
        boolean contains(String key);
        void flush();
    }

    interface Source { Map<String, ?> read(); }

    private StorageMigration() { }

    static synchronized void migrate(Source source, Store target, Store metadata) {
        if (metadata.contains(MARKER)) {
            if (!COMPLETE.equals(metadata.get(MARKER))) throw failure();
            return; // Never reimport deleted keys from the retained legacy source.
        }

        Map<String, String> expected = new LinkedHashMap<>();
        Map<String, String> missing = new LinkedHashMap<>();
        // Validate the complete snapshot, including existing destination values, before writes.
        Map<String, ?> snapshot = source.read();
        if (snapshot == null) throw failure();
        for (Map.Entry<String, ?> entry : snapshot.entrySet()) {
            String key = entry.getKey();
            if (!validNamespacedKey(key)) continue; // Non-Mizar keys remain in the source, untouched.
            if (!(entry.getValue() instanceof String)
                    || !validJson((String) entry.getValue())) throw failure();
            String value = (String) entry.getValue();
            if (target.contains(key)) {
                value = target.get(key);
                if (!validJson(value)) throw failure();
            } else {
                missing.put(key, value);
            }
            expected.put(key, value);
        }
        for (Map.Entry<String, String> entry : missing.entrySet()) {
            if (!target.set(entry.getKey(), entry.getValue())) throw failure();
        }
        target.flush();
        for (Map.Entry<String, String> entry : expected.entrySet()) {
            if (!target.contains(entry.getKey()) || !entry.getValue().equals(target.get(entry.getKey()))) {
                throw failure();
            }
        }
        // The separate metadata store cannot collide with application keys. It is written last.
        try {
            if (!metadata.set(MARKER, COMPLETE)) throw failure();
            metadata.flush();
            if (!metadata.contains(MARKER) || !COMPLETE.equals(metadata.get(MARKER))) throw failure();
        } catch (RuntimeException error) {
            // A backend may mutate before returning false/throwing. Do not retain a failed marker.
            try { metadata.remove(MARKER); metadata.flush(); } catch (RuntimeException ignored) { }
            throw error;
        }
    }

    private static IllegalStateException failure() {
        return new IllegalStateException("Persistent storage migration failed.");
    }

    static boolean validNamespacedKey(String key) {
        if (key == null) return false;
        String[] parts = key.split(":", -1);
        if (parts.length != 4 || !"mizar".equals(parts[0])) return false;
        for (int index = 1; index < parts.length; index++) {
            if (!canonicalURIComponent(parts[index])) return false;
        }
        return true;
    }

    private static boolean uriLiteral(int value) {
        return value >= 'A' && value <= 'Z' || value >= 'a' && value <= 'z'
                || value >= '0' && value <= '9' || "-_.!~*'()".indexOf(value) >= 0;
    }

    private static boolean canonicalURIComponent(String value) {
        if (value.isEmpty()) return false;
        ByteArrayOutputStream bytes = new ByteArrayOutputStream();
        for (int index = 0; index < value.length(); index++) {
            char item = value.charAt(index);
            if (uriLiteral(item)) { bytes.write(item); continue; }
            if (item != '%' || index + 2 >= value.length()) return false;
            int high = Character.digit(value.charAt(++index), 16);
            int low = Character.digit(value.charAt(++index), 16);
            if (high < 0 || low < 0) return false;
            bytes.write(high * 16 + low);
        }
        byte[] encoded = bytes.toByteArray();
        try {
            StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT)
                    .onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(encoded));
        } catch (CharacterCodingException error) { return false; }
        StringBuilder canonical = new StringBuilder();
        String hex = "0123456789ABCDEF";
        for (byte item : encoded) {
            int unsigned = item & 255;
            if (uriLiteral(unsigned)) canonical.append((char) unsigned);
            else canonical.append('%').append(hex.charAt(unsigned >>> 4)).append(hex.charAt(unsigned & 15));
        }
        return canonical.toString().equals(value);
    }

    /** Strict JSON grammar, including scalar/null roots; iterative for deeply nested old values. */
    static boolean validJson(String json) {
        return json != null && new JsonSyntax(json).valid();
    }

    private static final class JsonSyntax {
        private final String text;
        private int offset;
        JsonSyntax(String text) { this.text = text; }
        boolean valid() {
            // 0 root value, 1 root end, 2 first array value, 3 array delimiter,
            // 4 next array value, 5 first object key, 6 next key, 7 colon, 8 value, 9 delimiter.
            ArrayDeque<Integer> stack = new ArrayDeque<>();
            stack.push(0);
            while (!stack.isEmpty()) {
                whitespace();
                int state = stack.pop();
                char next = offset < text.length() ? text.charAt(offset) : '\0';
                if (state == 1) return offset == text.length();
                if (state == 3 || state == 9) {
                    if (next == (state == 3 ? ']' : '}')) { offset++; continue; }
                    if (next != ',') return false;
                    offset++; stack.push(state == 3 ? 4 : 6); continue;
                }
                if (state == 5 || state == 6) {
                    if (state == 5 && next == '}') { offset++; continue; }
                    if (!string()) return false;
                    stack.push(7); continue;
                }
                if (state == 7) {
                    if (next != ':') return false;
                    offset++; stack.push(8); continue;
                }
                if (state == 2 && next == ']') { offset++; continue; }
                stack.push(state == 0 ? 1 : state == 8 ? 9 : 3);
                if (next == '{') { offset++; stack.push(5); }
                else if (next == '[') { offset++; stack.push(2); }
                else if (next == '"') { if (!string()) return false; }
                else if (next == 't') { if (!literal("true")) return false; }
                else if (next == 'f') { if (!literal("false")) return false; }
                else if (next == 'n') { if (!literal("null")) return false; }
                else if (!number()) return false;
            }
            return false;
        }
        private void whitespace() {
            while (offset < text.length() && " \t\r\n".indexOf(text.charAt(offset)) >= 0) offset++;
        }
        private boolean literal(String value) {
            if (!text.startsWith(value, offset)) return false;
            offset += value.length(); return true;
        }
        private boolean string() {
            if (offset >= text.length() || text.charAt(offset++) != '"') return false;
            while (offset < text.length()) {
                char item = text.charAt(offset++);
                if (item == '"') return true;
                if (item < 0x20) return false;
                if (item != '\\') continue;
                if (offset >= text.length()) return false;
                char escape = text.charAt(offset++);
                if (escape == 'u') {
                    for (int index = 0; index < 4; index++) {
                        if (offset >= text.length() || "0123456789abcdefABCDEF".indexOf(text.charAt(offset++)) < 0) return false;
                    }
                } else if ("\"\\/bfnrt".indexOf(escape) < 0) return false;
            }
            return false;
        }
        private boolean digit() { return offset < text.length() && text.charAt(offset) >= '0' && text.charAt(offset) <= '9'; }
        private boolean number() {
            if (offset < text.length() && text.charAt(offset) == '-') offset++;
            if (!digit()) return false;
            if (text.charAt(offset) == '0') offset++;
            else while (digit()) offset++;
            if (offset < text.length() && text.charAt(offset) == '.') {
                offset++; if (!digit()) return false; while (digit()) offset++;
            }
            if (offset < text.length() && (text.charAt(offset) == 'e' || text.charAt(offset) == 'E')) {
                offset++;
                if (offset < text.length() && (text.charAt(offset) == '+' || text.charAt(offset) == '-')) offset++;
                if (!digit()) return false; while (digit()) offset++;
            }
            return true;
        }
    }
}
