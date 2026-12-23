package org.mizar.tasks;

import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Arrays;
import java.util.List;
import java.util.Locale;

/** Shared production validation, independent of Android's SQLite runtime for focused JVM checks. */
public final class TaskPolicy {
    public static final int DATA_LIMIT = 2 * 1024 * 1024, INPUT_LIMIT = 1024 * 1024;
    private static final String ALPHABET = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
    private TaskPolicy() {}
    public static boolean insertionHasRowId(String command, long rowsAffected) {
        return rowsAffected > 0 && ("insert".equals(command) || "replace".equals(command));
    }
    public static int migrationVersion(Object raw) throws TaskFailure {
        if (!(raw instanceof Number)) throw TaskFailure.invalid();
        double value = ((Number)raw).doubleValue();
        if (Double.isNaN(value) || Double.isInfinite(value) || value < 0 || value > Integer.MAX_VALUE || value != Math.floor(value)) throw TaskFailure.invalid();
        return (int)value;
    }

    public static void identity(String id) throws TaskFailure {
        if (id == null || id.isEmpty() || id.length() > 128 || !id.matches("[A-Za-z0-9_.:-]+")) throw TaskFailure.invalid();
    }
    public static void databaseName(String name) throws TaskFailure {
        if (name == null || !name.matches("[A-Za-z0-9_-]{1,64}")) throw TaskFailure.invalid();
    }
    public static void namespace(String name) throws TaskFailure {
        if (name == null || name.isEmpty() || name.length() > 1024) throw TaskFailure.invalid();
        for (int i = 0; i < name.length(); i++) if (name.charAt(i) < 32 || name.charAt(i) > 126) throw TaskFailure.invalid();
    }
    public static void number(Number value) throws TaskFailure {
        if (value == null) throw TaskFailure.invalid();
        double number = value.doubleValue();
        if (Double.isNaN(number) || Double.isInfinite(number) || (number == Math.floor(number) && Math.abs(number) > 9007199254740991D)) throw TaskFailure.invalid();
    }
    public static double outputNumber(double value) throws TaskFailure {
        if (Double.isNaN(value) || Double.isInfinite(value) || (value == Math.floor(value) && Math.abs(value) > 9007199254740991D)) {
            throw new TaskFailure("STORAGE_ERROR", "Database number exceeds the portable range; CAST it to TEXT.");
        }
        return value;
    }
    public static void unicode(String value) throws TaskFailure {
        if (value == null) throw TaskFailure.invalid();
        for (int i = 0; i < value.length(); i++) {
            char c = value.charAt(i);
            if (Character.isHighSurrogate(c)) { if (++i == value.length() || !Character.isLowSurrogate(value.charAt(i))) throw TaskFailure.invalid(); }
            else if (Character.isLowSurrogate(c)) throw TaskFailure.invalid();
        }
    }
    public static byte[] decodeBase64(String value, int maximum) throws TaskFailure {
        if (value == null || value.length() % 4 != 0) throw TaskFailure.invalid();
        if (value.length() > 4L * ((maximum + 2L) / 3L)) throw TaskFailure.quota();
        int length = value.length(), padding = length == 0 ? 0 : value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
        int size = length / 4 * 3 - padding;
        if (size > maximum) throw TaskFailure.quota();
        for (int i = 0; i < length - padding; i++) if (ALPHABET.indexOf(value.charAt(i)) < 0) throw TaskFailure.invalid();
        if (length != 0) {
            int last = ALPHABET.indexOf(value.charAt(length - padding - 1));
            if ((padding == 2 && (last & 15) != 0) || (padding == 1 && (last & 3) != 0)) throw TaskFailure.invalid();
        }
        byte[] bytes = new byte[size]; int target = 0;
        for (int offset = 0; offset < length; offset += 4) {
            int bits = 0;
            for (int i = 0; i < 4; i++) bits = (bits << 6) | (value.charAt(offset + i) == '=' ? 0 : ALPHABET.indexOf(value.charAt(offset + i)));
            if (target < size) bytes[target++] = (byte)(bits >>> 16);
            if (target < size) bytes[target++] = (byte)(bits >>> 8);
            if (target < size) bytes[target++] = (byte)bits;
        }
        return bytes;
    }
    public static String encodeBase64(byte[] bytes) {
        StringBuilder result = new StringBuilder(4 * ((bytes.length + 2) / 3));
        for (int i = 0; i < bytes.length; i += 3) {
            int remaining = bytes.length - i;
            int bits = ((bytes[i] & 255) << 16) | (remaining > 1 ? (bytes[i + 1] & 255) << 8 : 0) | (remaining > 2 ? bytes[i + 2] & 255 : 0);
            result.append(ALPHABET.charAt(bits >>> 18)).append(ALPHABET.charAt((bits >>> 12) & 63));
            result.append(remaining > 1 ? ALPHABET.charAt((bits >>> 6) & 63) : '=').append(remaining > 2 ? ALPHABET.charAt(bits & 63) : '=');
        }
        return result.toString();
    }

    public static String validateSql(String sql, String kind, int parameters, boolean readOnly) throws TaskFailure {
        unicode(sql);
        if (sql.indexOf('\0') >= 0 || sql.getBytes(StandardCharsets.UTF_8).length > 8192 || parameters < 0 || parameters > 128) throw TaskFailure.invalid();
        List<String> tokens = tokens(sql);
        if (tokens.isEmpty()) throw TaskFailure.invalid();
        if (";".equals(tokens.get(tokens.size() - 1))) tokens.remove(tokens.size() - 1);
        if (tokens.isEmpty() || tokens.contains(";")) throw TaskFailure.invalid();
        String command = tokens.get(0); boolean query = "query".equals(kind);
        if (query) { if (!"select".equals(command)) throw TaskFailure.invalid(); }
        else {
            if (!"exec".equals(kind) || readOnly) throw TaskFailure.invalid();
            if (Arrays.asList("insert", "update", "delete", "replace").contains(command)) { /* bounded write */ }
            else if ("alter".equals(command) && tokens.size() > 1 && "table".equals(tokens.get(1))) { /* schema */ }
            else if (("create".equals(command) || "drop".equals(command)) && tokens.size() > 1 &&
                    ("table".equals(tokens.get(1)) || "index".equals(tokens.get(1)) ||
                     ("create".equals(command) && tokens.size() > 2 && "unique".equals(tokens.get(1)) && "index".equals(tokens.get(2))))) { /* schema */ }
            else throw TaskFailure.invalid();
        }
        int count = 0;
        for (String token : tokens) {
            if ("?".equals(token)) count++;
            String identifier = token.startsWith("#identifier:") ? token.substring(12) : token;
            if (Arrays.asList("attach", "detach", "pragma", "begin", "commit", "rollback", "savepoint", "release", "vacuum", "load_extension", "readfile", "writefile", "eval", "fts3_tokenizer").contains(identifier) || identifier.startsWith("pragma_")) throw TaskFailure.invalid();
        }
        if (count != parameters) throw TaskFailure.invalid();
        // New framework databases are all rowid-backed. Without this boundary
        // SQLite can return an unrelated earlier last_insert_rowid() for writes.
        for (int i = 0; i + 1 < tokens.size(); i++) {
            if ("without".equals(tokens.get(i)) && "rowid".equals(tokens.get(i + 1))) throw TaskFailure.invalid();
        }
        return command;
    }
    private static List<String> tokens(String sql) throws TaskFailure {
        List<String> result = new ArrayList<>();
        for (int i = 0; i < sql.length();) {
            char c = sql.charAt(i);
            if (Character.isWhitespace(c)) { i++; continue; }
            if (c == '-' && i + 1 < sql.length() && sql.charAt(i + 1) == '-') { i += 2; while (i < sql.length() && sql.charAt(i) != '\n' && sql.charAt(i) != '\r') i++; continue; }
            if (c == '/' && i + 1 < sql.length() && sql.charAt(i + 1) == '*') { int end = sql.indexOf("*/", i + 2); if (end < 0) throw TaskFailure.invalid(); i = end + 2; continue; }
            if (c == '\'' || c == '"' || c == '`' || c == '[') {
                char end = c == '[' ? ']' : c; boolean closed = false; StringBuilder value = new StringBuilder(); i++;
                while (i < sql.length()) {
                    char inner = sql.charAt(i++);
                    if (inner == end) {
                        if (c != '[' && i < sql.length() && sql.charAt(i) == end) { value.append(end); i++; }
                        else { closed = true; break; }
                    } else value.append(inner);
                }
                if (!closed) throw TaskFailure.invalid();
                result.add(c == '\'' ? "#literal" : "#identifier:" + value.toString().toLowerCase(Locale.ROOT)); continue;
            }
            if (c == ':' || c == '@' || c == '$') throw TaskFailure.invalid();
            if (c == '?') { if (i + 1 < sql.length() && Character.isDigit(sql.charAt(i + 1))) throw TaskFailure.invalid(); result.add("?"); i++; continue; }
            if (Character.isLetter(c) || c == '_') {
                int start = i++; while (i < sql.length() && (Character.isLetterOrDigit(sql.charAt(i)) || sql.charAt(i) == '_')) i++;
                result.add(sql.substring(start, i).toLowerCase(Locale.ROOT)); continue;
            }
            result.add(String.valueOf(c)); i++;
        }
        return result;
    }
}
