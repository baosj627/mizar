// Bounded SHA256 backend; database execution is an independent compilation leaf.
package org.mizar.tasks;
import java.security.MessageDigest;
import java.util.*;
import java.util.function.Consumer;
import org.json.JSONObject;
final class AndroidDigestBackend {
    static final List<String> OPERATIONS = Arrays.asList("runNativeTask", "getNativeTaskStats");
    private final NativeTaskCoordinator tasks;
    AndroidDigestBackend(NativeTaskCoordinator tasks) { this.tasks = tasks; }
    void invoke(JSONObject args, String id, long timeout, Consumer<Map<String,Object>> callback) throws Exception {
        Set<String> keys = new HashSet<>(Arrays.asList("taskId", "type", "data", "encoding", "timeout"));
        for (Iterator<String> it=args.keys(); it.hasNext();) if (!keys.contains(it.next())) throw TaskFailure.invalid();
        if (!"sha256".equals(args.opt("type")) || !"base64".equals(args.opt("encoding"))) throw TaskFailure.invalid();
        byte[] bytes = TaskPolicy.decodeBase64(string(args.opt("data")), TaskPolicy.DATA_LIMIT);
        tasks.submit(id, timeout, control -> hashTask(bytes, control), callback);
    }
    private static String string(Object value) throws TaskFailure { if (!(value instanceof String)) throw TaskFailure.invalid(); return (String)value; }
    private static Object hashTask(byte[] bytes, NativeTaskCoordinator.Control control) throws Exception {
        MessageDigest digest = MessageDigest.getInstance("SHA-256");
        for (int offset = 0; offset < bytes.length; offset += 8192) { control.check(); digest.update(bytes, offset, Math.min(8192, bytes.length - offset)); }
        control.check(); Map<String, Object> result = new LinkedHashMap<>(); result.put("type", "sha256"); result.put("hash", hex(digest.digest())); result.put("size", bytes.length); result.put("backend", "android-threadpool"); return result;
    }

    private static String hex(byte[] bytes) { StringBuilder value = new StringBuilder(bytes.length*2); for (byte item:bytes) value.append(String.format(java.util.Locale.ROOT,"%02x",item&255)); return value.toString(); }
}
