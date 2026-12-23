// Shared protocol and bounded scheduler. SQL and SHA256 are independently compiled leaves.
package org.mizar.tasks;
import java.io.File;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.function.Consumer;
import org.json.JSONObject;
public final class AndroidNativeTasks implements AutoCloseable {
    public static final List<String> OPERATIONS;
    static { List<String> values = new ArrayList<>(AndroidDatabaseBackend.OPERATIONS); values.addAll(AndroidDigestBackend.OPERATIONS); if (!values.isEmpty()) values.add("cancelNativeTask"); OPERATIONS = Collections.unmodifiableList(values); }
    private final NativeTaskCoordinator tasks = new NativeTaskCoordinator();
    private final AndroidDatabaseBackend database;
    private final AndroidDigestBackend digest = new AndroidDigestBackend(tasks);
    public AndroidNativeTasks(File appFiles) { database = new AndroidDatabaseBackend(appFiles,tasks); }
    public static boolean handles(String action) { return OPERATIONS.contains(action); }
    public void invoke(String action, String json, Consumer<Map<String,Object>> callback) {
        try {
            if (!handles(action)) throw new TaskFailure("UNSUPPORTED","Native operation was excluded from this build.");
            if (json == null || json.getBytes(StandardCharsets.UTF_8).length > 4*1024*1024) throw TaskFailure.quota();
            JSONObject args = new JSONObject(json);
            if ("getNativeTaskStats".equals(action)) { if (args.length()!=0) throw TaskFailure.invalid(); callback.accept(NativeTaskCoordinator.success(tasks.stats())); return; }
            Object raw=args.opt("taskId"); if (!(raw instanceof String)) throw TaskFailure.invalid(); String id=(String)raw; TaskPolicy.identity(id);
            if ("cancelNativeTask".equals(action)) { if (args.length()!=1) throw TaskFailure.invalid(); tasks.cancel(id); callback.accept(NativeTaskCoordinator.success(null)); return; }
            Object value=args.opt("timeout"); if (!(value instanceof Number)) throw TaskFailure.invalid(); double number=((Number)value).doubleValue(); if (Double.isNaN(number)||Double.isInfinite(number)||number!=Math.floor(number)||number<0||number>Integer.MAX_VALUE) throw TaskFailure.invalid(); long timeout=(long)number;
            if (AndroidDatabaseBackend.OPERATIONS.contains(action)) database.invoke(action,args,id,timeout,json,callback);
            else digest.invoke(args,id,timeout,callback);
        } catch (TaskFailure error) { callback.accept(NativeTaskCoordinator.failure(error.code,error.getMessage())); }
        catch (OutOfMemoryError error) { callback.accept(NativeTaskCoordinator.failure("RESOURCE_EXHAUSTED","Native memory budget exhausted.")); }
        catch (Exception error) { callback.accept(NativeTaskCoordinator.failure("INVALID_ARGUMENT","Native arguments are invalid.")); }
    }
    @Override public void close() { tasks.close(); }
}
