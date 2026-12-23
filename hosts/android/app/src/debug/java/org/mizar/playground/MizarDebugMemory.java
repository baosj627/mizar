package org.mizar.playground;

import android.app.Application;
import android.os.FileObserver;
import android.os.SystemClock;

import com.lynx.tasm.LynxGlobalMemoryUsageCallback;
import com.lynx.tasm.LynxGlobalMemoryUsageResult;
import com.lynx.tasm.LynxInstanceMemoryUsage;
import com.lynx.tasm.LynxMemoryCollectionStatus;
import com.lynx.tasm.LynxMemoryUsageQuery;

import org.json.JSONArray;
import org.json.JSONObject;

import java.io.File;
import java.io.FileInputStream;
import java.io.FileOutputStream;
import java.nio.charset.StandardCharsets;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.TimeUnit;

/** 仅 Debug 编译；没有广播、网络或 JS 入口，不向日志写业务数据。 */
final class MizarDebugMemory {
    private static final String REQUEST = "lynx-memory.request", RESPONSE = "lynx-memory.json";
    private static final long MIN_INTERVAL_MS = 1000;
    private static MizarDebugMemory owner;
    private final File directory;
    private final FileObserver observer;
    private final ScheduledThreadPoolExecutor worker = new ScheduledThreadPoolExecutor(1, r -> {
        Thread t = new Thread(r, "MizarDebugMemory"); t.setDaemon(true); return t;
    });
    private boolean scheduled;
    private String active = "", last = "";
    private ScheduledFuture<?> watchdog;
    private long lastStart;

    static synchronized void start(Application app) {
        if (owner != null) return;
        File dir = new File(app.getFilesDir(), "mizar-debug");
        if (!dir.isDirectory() && !dir.mkdir()) return;
        owner = new MizarDebugMemory(dir);
        // 先记住上次会话留下的请求；注册后复查，补上读取与开始监听间的原子重命名。
        owner.last = owner.requestId();
        owner.observer.startWatching();
        if (new File(dir, REQUEST).isFile()) owner.schedule(0);
    }

    @SuppressWarnings("deprecation")
    private MizarDebugMemory(File dir) {
        directory = dir;
        worker.setKeepAliveTime(5, TimeUnit.SECONDS);
        worker.setRemoveOnCancelPolicy(true);
        worker.allowCoreThreadTimeOut(true);
        // 观察器与应用进程同寿命，不持有 Activity、LynxView 或页面回调。
        observer = new FileObserver(dir.getPath(), FileObserver.CLOSE_WRITE | FileObserver.MOVED_TO) {
            @Override public void onEvent(int event, String path) {
                if (REQUEST.equals(path)) schedule(0);
            }
        };
    }
    private synchronized void schedule(long delay) {
        if (scheduled) return;
        scheduled = true;
        worker.schedule(() -> {
            synchronized (this) { scheduled = false; }
            consume();
        }, delay, TimeUnit.MILLISECONDS);
    }
    private void consume() {
        if (!active.isEmpty()) return;
        long delay = lastStart + MIN_INTERVAL_MS - SystemClock.elapsedRealtime();
        if (delay > 0) { schedule(delay); return; }
        String id = requestId();
        if (id.isEmpty() || id.equals(last)) return;
        active = id; last = id; lastStart = SystemClock.elapsedRealtime();
        try {
            LynxMemoryUsageQuery.inst().queryLynxGlobalMemoryUsageAsync(new LynxGlobalMemoryUsageCallback() {
                @Override public void onResult(LynxGlobalMemoryUsageResult r) {
                    worker.execute(() -> finish(id, r));
                }
            }, 2500);
            watchdog = worker.schedule(() -> finish(id, null), 5, TimeUnit.SECONDS);
        } catch (RuntimeException | LinkageError e) { finish(id, null); }
    }
    private String requestId() {
        File f = new File(directory, REQUEST);
        if (!f.isFile() || f.length() > 66) return "";
        try (FileInputStream in = new FileInputStream(f)) {
            byte[] bytes = new byte[67]; int used = 0, n;
            while (used < bytes.length && (n = in.read(bytes, used, bytes.length - used)) > 0) used += n;
            String id = new String(bytes, 0, used, StandardCharsets.US_ASCII).replaceFirst("\\r?\\n$", "");
            return id.matches("[a-zA-Z0-9_-]{1,64}") ? id : "";
        } catch (Exception ignored) { return ""; }
    }
    private void finish(String id, LynxGlobalMemoryUsageResult r) {
        if (!active.equals(id)) return;
        if (watchdog != null) { watchdog.cancel(false); watchdog = null; }
        try {
            JSONObject out = new JSONObject().put("schema", 1).put("requestId", id)
                .put("collectionStatus", r == null ? "error" :
                    r.getCollectionStatus() == LynxMemoryCollectionStatus.COMPLETED ? "completed" : "timeout");
            if (r != null) {
                out.put("collectionDurationMs", r.getCollectionDurationMs())
                    .put("expectedInstanceCount", r.getExpectedInstanceCount()).put("completedInstanceCount", r.getCompletedInstanceCount())
                    // SDK 读取进程 PSS 失败时返回 0；只对此字段标成未知，不吞掉真实的零节点或零 runtime。
                    .put("totalBytes",r.getTotalBytes()).put("appBytes",r.getAppBytes() > 0 ? r.getAppBytes() : JSONObject.NULL)
                    .put("elementBytes",r.getElementBytes()).put("elementNodeCount",r.getElementNodeCount())
                    .put("viewBytes",r.getViewBytes()).put("mainThreadRuntimeBytes",r.getMainThreadRuntimeBytes())
                    .put("backgroundThreadRuntimeBytes",r.getBackgroundThreadRuntimeBytes());
                JSONArray instances = new JSONArray();
                for (LynxInstanceMemoryUsage i : r.getInstances()) {
                    instances.put(new JSONObject().put("instanceId", i.getInstanceId()).put("totalBytes",i.getTotalBytes())
                        .put("elementBytes",i.getElementBytes()).put("elementNodeCount",i.getElementNodeCount())
                        .put("viewBytes",i.getViewBytes()).put("mainThreadRuntimeBytes",i.getMainThreadRuntimeBytes())
                        .put("backgroundThreadRuntimeBytes",i.getBackgroundThreadRuntimeBytes()));
                }
                out.put("instances", instances);
            }
            File tmp = new File(directory, RESPONSE + ".tmp");
            try (FileOutputStream stream = new FileOutputStream(tmp)) {
                stream.write(out.toString().getBytes(StandardCharsets.UTF_8));
            }
            android.system.Os.rename(tmp.getPath(), new File(directory, RESPONSE).getPath());
        } catch (Exception ignored) { /* 调试文件不可写时不影响应用，客户端有独立超时。 */ }
        finally { active = ""; schedule(0); }
    }
}
