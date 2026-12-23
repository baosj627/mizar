package org.mizar.playground;

import android.system.ErrnoException;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import org.json.JSONObject;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

/** Persistent logical files, separate from temporary ManagedFile ownership.
 * Adapted from MizarCoroutineModule.runFile/runDownload in the read-only
 * Mizar Android host: bounded chunk writes, same-directory private
 * staging, atomic rename and finally cleanup. HTTP/DB and business IDs are not migrated.
 */
final class MizarSandboxFiles {
    static final int FILE_LIMIT = 2 * 1024 * 1024, NAMESPACE_LIMIT = 32 * 1024 * 1024;
    private static final int RECORD_LIMIT = 3 * 1024 * 1024;
    static final List<String> OPERATIONS = Arrays.asList("writeFile", "appendFile", "readFile", "getFileInfo", "listFiles", "removeFile", "createDirectory", "listDirectory", "removeDirectory", "fileExists", "copyFile", "renameFile");
    static boolean handles(String action) { return OPERATIONS.contains(action); }
    static boolean validNamespace(Object value) {
        if (!(value instanceof String)) return false;
        String namespace = (String)value;
        if (namespace.isEmpty() || namespace.length() > 1024) return false;
        for (int i = 0; i < namespace.length(); i++) if (namespace.charAt(i) < 32 || namespace.charAt(i) > 126) return false;
        return true;
    }
    private static final class Failure extends Exception {
        final String code; Failure(String code, String message) { super(message); this.code = code; }
    }
    // Shared across every bridge/runtime instance, not merely a caller promise lock.
    static synchronized Map<String, Object> perform(File appFiles, String action, String json) {
        if (json == null) return BridgeResult.failure("INVALID_ARGUMENT", "Sandbox arguments must be JSON.");
        try { return BridgeResult.success(run(appFiles, action, new JSONObject(json))); }
        catch (Failure failure) { return BridgeResult.failure(failure.code, failure.getMessage()); }
        catch (org.json.JSONException error) { return BridgeResult.failure("INVALID_ARGUMENT", "Invalid sandbox file arguments."); }
        catch (Exception error) { return BridgeResult.failure("STORAGE_ERROR", "Sandbox file operation failed."); }
        catch (OutOfMemoryError error) { return BridgeResult.failure("RESOURCE_EXHAUSTED", "Sandbox memory allocation failed."); }
    }
    private static Object run(File appFiles, String action, JSONObject args) throws Exception {
        if (!handles(action)) throw new Failure("UNSUPPORTED", "Unknown sandbox file operation.");
        boolean transfer = "copyFile".equals(action) || "renameFile".equals(action);
        keys(args, transfer ? Arrays.asList("namespace", "sourcePath", "destinationPath", "overwrite") : ("writeFile".equals(action) || "appendFile".equals(action)) ? Arrays.asList("namespace", "path", "data", "encoding") :
                "readFile".equals(action) ? Arrays.asList("namespace", "path", "encoding") :
                "listFiles".equals(action) ? Collections.singletonList("namespace") : Arrays.asList("namespace", "path"));
        String namespace = text(args.opt("namespace"));
        if (!validNamespace(args.opt("namespace"))) throw invalid();
        String sourcePath = transfer ? logicalPath(args.opt("sourcePath")) : null;
        String path = transfer ? logicalPath(args.opt("destinationPath")) : "listFiles".equals(action) || "listDirectory".equals(action) && !args.has("path") ? null : logicalPath(args.opt("path"));
        if (transfer && (sourcePath.equals(path) || args.has("overwrite") && !(args.opt("overwrite") instanceof Boolean))) throw invalid();
        boolean append = "appendFile".equals(action), write = "writeFile".equals(action) || append, read = "readFile".equals(action);
        if ((write || read) && !"base64".equals(args.opt("encoding"))) throw invalid();
        String data = write ? text(args.opt("data")) : null;
        int size = write ? base64Size(data) : 0;
        File root = new File(appFiles, "mizar-sandbox-v1"); directory(root);
        File directory = new File(root, hash(namespace)); directory(directory);
        Map<String, Map<String, Object>> directories = new LinkedHashMap<>();
        Map<String, Map<String, Object>> infos = scan(directory, directories);
        if ("fileExists".equals(action)) {
            String kind = infos.containsKey(path) ? "file" : directories.containsKey(path) ? "directory" : null;
            if (kind == null) { String prefix = path + "/"; for (String name : infos.keySet()) if (name.startsWith(prefix)) kind = "directory"; for (String name : directories.keySet()) if (name.startsWith(prefix)) kind = "directory"; }
            Map<String,Object> result = new LinkedHashMap<>(); result.put("exists", kind != null); result.put("type", kind); return result;
        }
        if (transfer) {
            Map<String,Object> sourceInfo = infos.get(sourcePath), destinationInfo = infos.get(path);
            if (sourceInfo == null) throw new Failure("STORAGE_ERROR", "Sandbox source file does not exist.");
            if (destinationInfo != null && !args.optBoolean("overwrite", false)) throw new Failure("STORAGE_ERROR", "Sandbox destination file already exists.");
            int copySize = ((Number)sourceInfo.get("size")).intValue(); long copiedTotal = copySize;
            for (Map<String,Object> item : infos.values()) if (!path.equals(item.get("path"))) copiedTotal += ((Number)item.get("size")).longValue();
            // Reserve the intermediate duplicate. A two-record move is not crash-atomic.
            if ((destinationInfo == null && infos.size() >= 128) || copiedTotal > NAMESPACE_LIMIT) throw new Failure("RESOURCE_EXHAUSTED", "Sandbox namespace quota exhausted.");
            File sourceFile = new File(directory, hash(sourcePath) + ".mzfile"), destinationFile = new File(directory, hash(path) + ".mzfile");
            JSONObject copied = record(sourceFile); long modified = Math.max(0, System.currentTimeMillis());
            copied.put("path", path); copied.put("lastModified", modified);
            atomicWrite(directory, destinationFile, copied.toString().getBytes(StandardCharsets.UTF_8));
            if ("renameFile".equals(action)) {
                try { regular(sourceFile, RECORD_LIMIT); Os.remove(sourceFile.getPath()); }
                catch (Exception error) { throw new Failure("STORAGE_ERROR", "Sandbox destination committed; source retained. Inspect both paths before retrying."); }
            }
            return info(path, copySize, modified);
        }
        if ("listDirectory".equals(action)) return listDirectory(infos, directories, path);
        if ("createDirectory".equals(action) || "removeDirectory".equals(action)) {
            File target = new File(directory, hash(path) + ".mzdir");
            Map<String,Object> result = new LinkedHashMap<>();
            if ("removeDirectory".equals(action)) {
                String prefix = path + "/";
                for (String name : infos.keySet()) if (name.startsWith(prefix)) throw new Failure("STORAGE_ERROR", "Only empty sandbox directories can be removed.");
                for (String name : directories.keySet()) if (name.startsWith(prefix)) throw new Failure("STORAGE_ERROR", "Only empty sandbox directories can be removed.");
                if (directories.containsKey(path)) { regular(target, RECORD_LIMIT); Os.remove(target.getPath()); }
                result.put("removed", directories.containsKey(path)); return result;
            }
            boolean created = !directories.containsKey(path);
            if (created) {
                if (directories.size() >= 128) throw new Failure("RESOURCE_EXHAUSTED", "Sandbox directory quota exhausted.");
                JSONObject marker = new JSONObject(); marker.put("path", path); marker.put("size", 0); marker.put("lastModified", Math.max(0, System.currentTimeMillis())); marker.put("data", "");
                atomicWrite(directory, target, marker.toString().getBytes(StandardCharsets.UTF_8));
            }
            result.put("path", path); result.put("created", created); return result;
        }
        Map<String, Object> old = path == null ? null : infos.get(path);
        File target = path == null ? null : new File(directory, hash(path) + ".mzfile");
        if (append && old != null) {
            JSONObject previous = record(target);
            byte[] merged = mergeBase64(previous.getString("data"), data);
            data = org.mizar.tasks.TaskPolicy.encodeBase64(merged); size = merged.length;
        }
        if ("listFiles".equals(action)) {
            List<Map<String, Object>> values = new ArrayList<>(infos.values());
            values.sort((a, b) -> ((String)a.get("path")).compareTo((String)b.get("path")));
            Map<String, Object> result = new LinkedHashMap<>(); result.put("files", values); return result;
        }
        if ("removeFile".equals(action)) {
            if (old != null) { regular(target, RECORD_LIMIT); Os.remove(target.getPath()); }
            Map<String, Object> result = new LinkedHashMap<>(); result.put("removed", old != null); return result;
        }
        if (!write) {
            if (old == null) throw new Failure("STORAGE_ERROR", "Sandbox file does not exist.");
            if (!read) return old;
            JSONObject record = record(target);
            Map<String, Object> result = new LinkedHashMap<>(old); result.put("data", record.getString("data")); result.put("encoding", "base64"); return result;
        }
        long total = size;
        for (Map<String, Object> info : infos.values()) if (!path.equals(info.get("path"))) total += ((Number)info.get("size")).longValue();
        if ((old == null && infos.size() >= 128) || total > NAMESPACE_LIMIT) throw new Failure("RESOURCE_EXHAUSTED", "Sandbox namespace quota exhausted.");
        long modified = Math.max(0, System.currentTimeMillis());
        JSONObject record = new JSONObject(); record.put("path", path); record.put("size", size); record.put("lastModified", modified); record.put("data", data);
        byte[] bytes = record.toString().getBytes(StandardCharsets.UTF_8);
        if (bytes.length > RECORD_LIMIT) throw new Failure("RESOURCE_EXHAUSTED", "Sandbox record exceeds its bound.");
        atomicWrite(directory, target, bytes);
        return info(path, size, modified);
    }
    private static Map<String, Map<String, Object>> scan(File directory, Map<String, Map<String,Object>> directories) throws Exception {
        Map<String, Map<String, Object>> result = new LinkedHashMap<>();
        File[] entries = directory.listFiles(); if (entries == null) throw corrupt(); long total = 0;
        for (File file : entries) {
            if (file.getName().matches("stage-[0-9]+\\.tmp")) { regular(file, RECORD_LIMIT); Os.remove(file.getPath()); continue; }
            if (!file.getName().matches("[0-9a-f]{64}\\.(?:mzfile|mzdir)")) throw corrupt();
            JSONObject record = record(file); String path = record.getString("path");
            if (file.getName().endsWith(".mzdir")) { if (directories.put(path, info(path, 0, record.getLong("lastModified"))) != null || directories.size() > 128) throw corrupt(); continue; }
            int size = record.getInt("size"); total += size;
            if (result.put(path, info(path, size, record.getLong("lastModified"))) != null || result.size() > 128 || total > NAMESPACE_LIMIT) throw corrupt();
        }
        return result;
    }
    private static JSONObject record(File file) throws Exception {
        try {
            StructStat expected = regular(file, RECORD_LIMIT);
            java.io.FileDescriptor fd = Os.open(file.getPath(), OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW, 0);
            byte[] bytes;
            try (FileInputStream input = new FileInputStream(fd)) {
                StructStat actual = Os.fstat(fd);
                if (!OsConstants.S_ISREG(actual.st_mode) || actual.st_ino != expected.st_ino || actual.st_dev != expected.st_dev || actual.st_size != expected.st_size) throw corrupt();
                bytes = new byte[(int)actual.st_size]; int offset = 0;
                while (offset < bytes.length) { int count = input.read(bytes, offset, bytes.length - offset); if (count <= 0) throw corrupt(); offset += count; }
                if (input.read() != -1) throw corrupt();
            }
            String text = new String(bytes, StandardCharsets.UTF_8);
            if (!Arrays.equals(bytes, text.getBytes(StandardCharsets.UTF_8))) throw corrupt();
            JSONObject record = new JSONObject(text); keys(record, Arrays.asList("path", "size", "lastModified", "data"));
            String path = logicalPath(record.opt("path"));
            int size = base64Size(text(record.opt("data")));
            boolean directory = file.getName().endsWith(".mzdir");
            if (!integer(record.opt("size"), FILE_LIMIT) || record.getLong("size") != size || !integer(record.opt("lastModified"), 9007199254740991L) || !file.getName().equals(hash(path) + (directory ? ".mzdir" : ".mzfile")) || directory && (size != 0 || !record.getString("data").isEmpty())) throw corrupt();
            return record;
        } catch (Exception error) { throw corrupt(); }
    }
    private static void atomicWrite(File directory, File target, byte[] bytes) throws Exception {
        // Migrated from MizarCoroutineModule.runDownload; never truncate the old destination.
        File partial = File.createTempFile("stage-", ".tmp", directory);
        boolean committed = false;
        try {
            regular(partial, RECORD_LIMIT);
            java.io.FileDescriptor fd = Os.open(partial.getPath(), OsConstants.O_WRONLY | OsConstants.O_NOFOLLOW, 0600);
            try (FileOutputStream output = new FileOutputStream(fd)) {
                for (int offset = 0; offset < bytes.length; offset += 8192) output.write(bytes, offset, Math.min(8192, bytes.length - offset));
                output.flush(); output.getFD().sync();
            }
            directory(directory);
            StructStat current = stat(target); if (current != null) regular(target, RECORD_LIMIT);
            // Same filesystem rename is the only commit. No fallible operation follows it.
            Os.rename(partial.getPath(), target.getPath());
            committed = true;
        } finally {
            if (!committed && stat(partial) != null) { regular(partial, RECORD_LIMIT); Os.remove(partial.getPath()); }
        }
    }
    private static void directory(File file) throws Exception {
        StructStat stat = stat(file);
        if (stat == null) { Os.mkdir(file.getPath(), 0700); stat = Os.lstat(file.getPath()); }
        if (!OsConstants.S_ISDIR(stat.st_mode)) throw corrupt();
    }
    private static StructStat stat(File file) throws Exception {
        try { return Os.lstat(file.getPath()); } catch (ErrnoException error) { if (error.errno == OsConstants.ENOENT) return null; throw error; }
    }
    private static StructStat regular(File file, int maximum) throws Exception {
        StructStat stat = Os.lstat(file.getPath());
        if (!OsConstants.S_ISREG(stat.st_mode) || stat.st_nlink != 1 || stat.st_size < 0 || stat.st_size > maximum) throw corrupt(); return stat;
    }
    static String logicalPath(Object raw) throws Failure {
        String path = text(raw);
        if (path.isEmpty() || path.indexOf('\\') >= 0 || path.matches("^[A-Za-z][A-Za-z0-9+.-]*:.*")) throw invalid();
        for (int i = 0; i < path.length(); i++) {
            char c = path.charAt(i); if (c <= 31 || (c >= 127 && c <= 159)) throw invalid();
            if (Character.isHighSurrogate(c)) { if (++i >= path.length() || !Character.isLowSurrogate(path.charAt(i))) throw invalid(); }
            else if (Character.isLowSurrogate(c)) throw invalid();
        }
        if (path.getBytes(StandardCharsets.UTF_8).length > 240) throw invalid();
        for (String part : path.split("/", -1)) if (part.isEmpty() || part.equals(".") || part.equals("..") || space(part.charAt(0)) || space(part.charAt(part.length() - 1)) || part.getBytes(StandardCharsets.UTF_8).length > 80) throw invalid();
        return path;
    }
    private static boolean space(char c) { return c == 32 || c == 160 || c == 0x1680 || (c >= 0x2000 && c <= 0x200A) || c == 0x2028 || c == 0x2029 || c == 0x202F || c == 0x205F || c == 0x3000 || c == 0xFEFF; }
    private static int base64Size(String value) throws Failure {
        if (value.length() > 4 * ((FILE_LIMIT + 2) / 3)) throw new Failure("RESOURCE_EXHAUSTED", "Sandbox file exceeds 2 MiB.");
        int length = value.length(); if (length % 4 != 0) throw invalid(); if (length == 0) return 0;
        int padding = value.endsWith("==") ? 2 : value.endsWith("=") ? 1 : 0;
        String alphabet = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/";
        for (int index = 0; index < length - padding; index++) if (alphabet.indexOf(value.charAt(index)) < 0) throw invalid();
        int last = alphabet.indexOf(value.charAt(length - padding - 1));
        if ((padding == 2 && (last & 15) != 0) || (padding == 1 && (last & 3) != 0)) throw invalid();
        int size = length / 4 * 3 - padding;
        if (size > FILE_LIMIT) throw new Failure("RESOURCE_EXHAUSTED", "Sandbox file exceeds 2 MiB."); return size;
    }
    static byte[] mergeBase64(String before, String appended) throws Failure {
        int oldSize = base64Size(before), addSize = base64Size(appended);
        if (addSize > FILE_LIMIT - oldSize) throw new Failure("RESOURCE_EXHAUSTED", "Sandbox file exceeds 2 MiB.");
        try {
            byte[] first = org.mizar.tasks.TaskPolicy.decodeBase64(before, FILE_LIMIT);
            byte[] second = org.mizar.tasks.TaskPolicy.decodeBase64(appended, FILE_LIMIT);
            byte[] result = Arrays.copyOf(first, oldSize + addSize); System.arraycopy(second, 0, result, oldSize, addSize); return result;
        } catch (org.mizar.tasks.TaskFailure error) { throw new Failure(error.code, "Invalid sandbox file arguments."); }
    }
    private static String text(Object value) throws Failure { if (!(value instanceof String)) throw invalid(); return (String)value; }
    private static boolean integer(Object value, long maximum) { if (!(value instanceof Number)) return false; double n = ((Number)value).doubleValue(); return n >= 0 && n <= maximum && n == Math.floor(n); }
    private static void keys(JSONObject object, List<String> allowed) throws Failure { for (Iterator<String> keys = object.keys(); keys.hasNext();) if (!allowed.contains(keys.next())) throw invalid(); }
    private static String hash(String value) throws Exception {
        byte[] bytes = MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8)); StringBuilder result = new StringBuilder();
        for (byte b : bytes) result.append(String.format(Locale.ROOT, "%02x", b & 255)); return result.toString();
    }
    private static Map<String, Object> info(String path, int size, long modified) { Map<String, Object> result = new LinkedHashMap<>(); result.put("path", path); result.put("size", size); result.put("lastModified", modified); return result; }
    private static Map<String,Object> listDirectory(Map<String,Map<String,Object>> files, Map<String,Map<String,Object>> directories, String path) throws Failure {
        String prefix = path == null ? "" : path + "/";
        Map<String,Map<String,Object>> entries = new LinkedHashMap<>();
        addDirectoryEntries(entries, files, prefix, "file"); addDirectoryEntries(entries, directories, prefix, "directory");
        if (path != null && !directories.containsKey(path) && entries.isEmpty()) throw new Failure("STORAGE_ERROR", "Sandbox directory does not exist.");
        List<Map<String,Object>> values = new ArrayList<>(entries.values()); values.sort((left,right)-> {int compared=((String)left.get("path")).compareTo((String)right.get("path"));return compared != 0 ? compared : ((String)left.get("kind")).compareTo((String)right.get("kind"));});
        Map<String,Object> result = new LinkedHashMap<>(); result.put("entries",values);return result;
    }
    private static void addDirectoryEntries(Map<String,Map<String,Object>> result, Map<String,Map<String,Object>> records, String prefix, String kind) {
        for(Map<String,Object> record : records.values()) {
            String path=(String)record.get("path"); if(!path.startsWith(prefix))continue;
            String suffix=path.substring(prefix.length()); if(suffix.isEmpty())continue;
            int slash=suffix.indexOf('/');boolean nested=slash>=0;String entryPath=prefix+(nested?suffix.substring(0,slash):suffix), entryKind=nested?"directory":kind, key=entryKind+":"+entryPath;
            if(result.containsKey(key)&&nested)continue;
            Map<String,Object> entry=new LinkedHashMap<>();entry.put("path",entryPath);entry.put("kind",entryKind);entry.put("size","file".equals(entryKind)?record.get("size"):null);entry.put("lastModified",nested?null:record.get("lastModified"));entry.put("explicit",!nested);result.put(key,entry);
        }
    }
    private static Failure invalid() { return new Failure("INVALID_ARGUMENT", "Invalid sandbox file arguments."); }
    private static Failure corrupt() { return new Failure("STORAGE_ERROR", "Sandbox directory or record is invalid."); }
}
