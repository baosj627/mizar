package org.mizar.playground;

import java.io.*;
import java.nio.ByteBuffer;
import java.nio.charset.CodingErrorAction;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Bounded authenticated namespace payload. Logical keys are values, not paths or object properties. */
final class MizarSecureStoragePolicy {
    static final int VALUE_BYTES = 4096, VALUE_TOTAL = 256 * 1024, FILE_BYTES = 1024 * 1024, ENTRIES = 64;
    static final List<String> OPERATIONS = Arrays.asList("setSecureStorage", "getSecureStorage", "removeSecureStorage", "clearSecureStorage");
    static final class Failure extends Exception { final String code; Failure(String code) { super("Protected storage operation did not complete."); this.code = code; } }
    static Failure invalid() { return new Failure("INVALID_ARGUMENT"); }
    static Failure corrupt() { return new Failure("STORAGE_ERROR"); }
    static byte[] utf8(String text) throws Failure {
        if (text == null) throw invalid();
        try { ByteBuffer data = StandardCharsets.UTF_8.newEncoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).encode(java.nio.CharBuffer.wrap(text)); byte[] result = new byte[data.remaining()]; data.get(result); return result; }
        catch (java.nio.charset.CharacterCodingException error) { throw invalid(); }
    }
    static String namespace(String value) throws Failure {
        if (value == null || value.length() > 1024 || !value.endsWith(":")) throw invalid();
        for (int i = 0; i < value.length(); i++) if (value.charAt(i) < 32 || value.charAt(i) > 126) throw invalid();
        if (!StorageMigration.validNamespacedKey(value + "probe")) throw invalid(); return value;
    }
    static String key(String value) throws Failure {
        if (value == null || value.length() > 256 || utf8(value).length > 256) throw invalid();
        boolean nonspace = false;
        for (int i = 0; i < value.length(); i++) { char c = value.charAt(i); if (!(c == 9 || c == 10 || c == 11 || c == 12 || c == 13 || c == 32 || c == 160 || c == 0x1680 || c >= 0x2000 && c <= 0x200A || c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F || c == 0x3000 || c == 0xFEFF)) nonspace = true; }
        if (!nonspace) throw invalid(); return value;
    }
    static String value(String value) throws Failure { return value(value,VALUE_BYTES); }
    static String value(String value,int maximum) throws Failure {
        if (value == null || value.length() > maximum || utf8(value).length > maximum || !new Json(value).valid()) throw invalid(); return value;
    }
    static boolean validWire(String value) { return validWire(value,32768); }
    static boolean validWire(String value,int maximum) { try { return value != null && value.length() <= maximum && utf8(value).length <= maximum && new Json(value).valid(); } catch (Exception error) { return false; } }
    static void quota(Map<String,String> entries) throws Failure { quota(entries,VALUE_BYTES,ENTRIES); }
    static void quota(Map<String,String> entries,int maximum,int count) throws Failure {
        if (entries.size() > count) throw new Failure("RESOURCE_EXHAUSTED"); int total = 0;
        for (Map.Entry<String,String> entry : entries.entrySet()) { key(entry.getKey()); value(entry.getValue(),maximum); total += utf8(entry.getValue()).length; }
        if (total > VALUE_TOTAL) throw new Failure("RESOURCE_EXHAUSTED");
    }
    static byte[] encode(String namespace, Map<String,String> entries) throws Exception { return encode(namespace,entries,false); }
    static byte[] encode(String namespace, Map<String,String> entries,boolean checkpoint) throws Exception {
        if(checkpoint){if(namespace==null||!namespace.matches("[0-9a-f]{64}"))throw invalid();}else namespace(namespace); quota(entries,checkpoint?16384:VALUE_BYTES,checkpoint?16:ENTRIES); ByteArrayOutputStream buffer = new ByteArrayOutputStream();
        DataOutputStream out = new DataOutputStream(buffer); out.writeInt(checkpoint?0x4d5a4301:0x4d5a5301); write(out, namespace); out.writeInt(entries.size());
        for (Map.Entry<String,String> entry : entries.entrySet()) { write(out, entry.getKey()); write(out, entry.getValue()); }
        out.flush(); byte[] value = buffer.toByteArray(); if (value.length > FILE_BYTES - 32) throw new Failure("RESOURCE_EXHAUSTED"); return value;
    }
    static LinkedHashMap<String,String> decode(String expected, byte[] input) throws Failure { return decode(expected,input,false); }
    static LinkedHashMap<String,String> decode(String expected, byte[] input,boolean checkpoint) throws Failure {
        try {
            if (input == null || input.length > FILE_BYTES - 32) throw corrupt(); DataInputStream in = new DataInputStream(new ByteArrayInputStream(input));
            if (in.readInt() != (checkpoint?0x4d5a4301:0x4d5a5301) || !expected.equals(read(in, 1024))) throw corrupt(); int count = in.readInt();
            if (count < 0 || count > (checkpoint?16:ENTRIES)) throw corrupt(); LinkedHashMap<String,String> entries = new LinkedHashMap<>();
            for (int i = 0; i < count; i++) { String key = key(read(in, 256)), value = value(read(in, checkpoint?16384:VALUE_BYTES),checkpoint?16384:VALUE_BYTES); if (entries.containsKey(key)) throw corrupt(); entries.put(key, value); }
            if (in.read() != -1) throw corrupt(); quota(entries,checkpoint?16384:VALUE_BYTES,checkpoint?16:ENTRIES); return entries;
        } catch (Exception error) { throw corrupt(); }
    }
    private static void write(DataOutputStream out, String value) throws Exception { byte[] data = utf8(value); out.writeInt(data.length); out.write(data); }
    private static String read(DataInputStream in, int limit) throws Exception {
        int length = in.readInt(); if (length < 0 || length > limit || length > in.available()) throw corrupt(); byte[] data = new byte[length]; in.readFully(data);
        try { return StandardCharsets.UTF_8.newDecoder().onMalformedInput(CodingErrorAction.REPORT).onUnmappableCharacter(CodingErrorAction.REPORT).decode(ByteBuffer.wrap(data)).toString(); }
        finally { Arrays.fill(data, (byte)0); }
    }
    /** Strict JSON including decoded Unicode, finite numbers and bounded nodes/depth. */
    private static final class Json {
        final String text; int at, nodes; Json(String text) { this.text = text; }
        boolean valid() { try { parse(0); ws(); return at == text.length(); } catch (Exception error) { return false; } }
        void ws() { while (at < text.length() && " \r\n\t".indexOf(text.charAt(at)) >= 0) at++; }
        char peek() throws Exception { ws(); if (at >= text.length()) throw new Exception(); return text.charAt(at); }
        void take(char c) throws Exception { if (peek() != c) throw new Exception(); at++; }
        void parse(int depth) throws Exception {
            if (depth > 16 || ++nodes > 1024) throw new Exception(); char c = peek();
            if (c == '"') { string(); return; }
            if (c == '{') { at++; Set<String> keys = new HashSet<>(); if (peek() == '}') { at++; return; }
                do { String key = string(); if (!keys.add(key)) throw new Exception(); take(':'); parse(depth + 1); c = peek(); if (c == '}') { at++; return; } take(','); } while (true); }
            if (c == '[') { at++; if (peek() == ']') { at++; return; } do { parse(depth + 1); c = peek(); if (c == ']') { at++; return; } take(','); } while (true); }
            for (String literal : Arrays.asList("null", "true", "false")) if (text.startsWith(literal, at)) { at += literal.length(); return; }
            int start = at; while (at < text.length() && "-+0123456789.eE".indexOf(text.charAt(at)) >= 0) at++;
            String number = text.substring(start, at); if (!number.matches("-?(?:0|[1-9][0-9]*)(?:\\.[0-9]+)?(?:[eE][+-]?[0-9]+)?")) throw new Exception(); double parsed=Double.parseDouble(number);if(Double.isNaN(parsed)||Double.isInfinite(parsed))throw new Exception();
        }
        String string() throws Exception {
            take('"'); StringBuilder value = new StringBuilder();
            while (at < text.length()) { char c = text.charAt(at++); if (c == '"') { utf8(value.toString()); return value.toString(); } if (c < 32) throw new Exception();
                if (c == '\\') { if (at >= text.length()) throw new Exception(); c = text.charAt(at++); if (c == 'u') { if (at + 4 > text.length()) throw new Exception(); String hex = text.substring(at, at + 4); if (!hex.matches("[0-9a-fA-F]{4}")) throw new Exception(); value.append((char)Integer.parseInt(hex,16)); at += 4; }
                    else { int index = "\"\\/bfnrt".indexOf(c); if (index < 0) throw new Exception(); value.append(new char[]{'"','\\','/','\b','\f','\n','\r','\t'}[index]); } }
                else value.append(c);
            } throw new Exception();
        }
    }
}
