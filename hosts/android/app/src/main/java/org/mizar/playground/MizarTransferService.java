package org.mizar.playground;

import android.content.Context;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.webkit.MimeTypeMap;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Consumer;
import okhttp3.*;
import okio.*;
import org.json.*;

/** Runtime-scoped transfers. Paths are resolved exclusively through the owned registry. */
final class MizarTransferService {
    private static final long FILE_LIMIT = 50L * 1024 * 1024, RESPONSE_LIMIT = 4L * 1024 * 1024;
    private final Context context;
    private final MizarDeviceFragment files;
    private final Consumer<Map<String, Object>> emit;
    private final MizarTransferBudget budget;
    private final Handler main = new Handler(Looper.getMainLooper());
    private final ConcurrentHashMap<String, Task> tasks = new ConcurrentHashMap<>();
    /** Shared factory, same original transport and security policy for both
     * runtime transfers and explicitly OS-owned GET jobs. */
    static OkHttpClient secureDownloadClient(){return new OkHttpClient.Builder().followRedirects(false).followSslRedirects(false)
        .retryOnConnectionFailure(false).cookieJar(CookieJar.NO_COOKIES).cache(null).build();}
    private final OkHttpClient client = secureDownloadClient();
    private volatile boolean disposed;
    private static final class Failure extends IOException {
        final String code;
        Failure(String code, String message) { super(message); this.code = code; }
    }
    private static final class Task {
        final String id; final BridgeResult.Once reply; final AtomicBoolean terminal = new AtomicBoolean();
        final AtomicBoolean budgetReleased = new AtomicBoolean(); boolean budgetAcquired;
        volatile boolean succeeded; volatile boolean cancelled;
        ProgressGate progress;
        Call call; Runnable timer; final List<String> sourceIds = new ArrayList<>(); String resourceId; File temporary; File destination;
        Task(String id, BridgeResult.Once reply) { this.id = id; this.reply = reply; }
    }
    /** 每个传输最多一个待派发任务；后台只替换最新计数，不按数据块挤占 UI 队列。 */
    static final class ProgressGate {
        interface Scheduler { long now(); void post(Runnable task, long delay); void remove(Runnable task); }
        interface Listener { void deliver(long loaded, long expected); }
        static final class Sample {
            final long loaded, expected;
            Sample(long loaded, long expected) { this.loaded = loaded; this.expected = expected; }
        }
        private final Scheduler scheduler; private final Listener listener;
        private final Runnable drain = this::drain;
        private long pendingLoaded, pendingExpected; private boolean pending, scheduled, closed; private long lastDispatch = -100;
        ProgressGate(Scheduler scheduler, Listener listener) { this.scheduler = scheduler; this.listener = listener; }
        synchronized void update(long loaded, long expected) {
            if (closed || loaded < 0) return;
            pendingLoaded = loaded; pendingExpected = expected; pending = true;
            if (scheduled) return;
            scheduled = true; scheduler.post(drain, Math.max(0, 100 - (scheduler.now() - lastDispatch)));
        }
        private void drain() {
            Sample sample;
            synchronized (this) {
                scheduled = false; if (closed) return;
                sample = pending ? new Sample(pendingLoaded, pendingExpected) : null; pending = false; lastDispatch = scheduler.now();
            }
            if (sample != null) listener.deliver(sample.loaded, sample.expected);
        }
        synchronized Sample close(boolean success) {
            if (closed) return null;
            closed = true; if (scheduled) scheduler.remove(drain); scheduled = false;
            Sample sample = success && pending ? new Sample(pendingLoaded, pendingExpected) : null; pending = false; return sample;
        }
    }
    MizarTransferService(Context context, MizarDeviceFragment files, Consumer<Map<String, Object>> emit) {
        this(context, files, emit, new MizarTransferBudget());
    }
    MizarTransferService(Context context, MizarDeviceFragment files, Consumer<Map<String, Object>> emit, MizarTransferBudget budget) {
        this.context = context.getApplicationContext(); this.files = files; this.emit = emit;
        this.budget = budget;
    }
    static boolean handles(String action) { return action.equals("downloadFile") || action.equals("uploadFile") || action.equals("cancelTransfer"); }
    OkHttpClient downloadClient() { return client; }
    // 只从已取得租约的宿主文件取名和类型，不让调用方覆盖 multipart 元数据。
    static void addOwnedUploadPart(MultipartBody.Builder multipart, String field, File source,
                                   java.util.function.Function<String, String> typeForExtension) {
        addOwnedUploadPart(multipart, field, source, typeForExtension, null);
    }
    static void addOwnedUploadPart(MultipartBody.Builder multipart, String field, File source,
                                   java.util.function.Function<String, String> typeForExtension, String multipartFileName) {
        addOwnedUploadPart(multipart, field, source, typeForExtension, multipartFileName, false);
    }
    static void addOwnedUploadPart(MultipartBody.Builder multipart, String field, File source,
                                   java.util.function.Function<String, String> typeForExtension, String multipartFileName,
                                   boolean classicFormat) {
        String name = source.getName();
        int dot = name.lastIndexOf('.');
        String mime = dot < 0 || dot == name.length() - 1 ? null :
            typeForExtension.apply(name.substring(dot + 1).toLowerCase(Locale.ROOT));
        // 只恢复受管相册或裁剪图片的常用栅格格式；其他上传保持二进制契约。
        boolean raster = "image/jpeg".equals(mime) || "image/png".equals(mime) || "image/webp".equals(mime)
            || "image/gif".equals(mime) || "image/heic".equals(mime) || "image/heif".equals(mime)
            || "image/avif".equals(mime) || "image/bmp".equals(mime);
        // 只改已受管 JPEG 的分片显示名，不按显示名读取文件或判定类型。
        if (multipartFileName != null && (!multipartFileName.matches("(?i)[a-z0-9_-]{1,64}\\.jpe?g")
            || !name.matches("(?is).+\\.jpe?g") || !"image/jpeg".equals(mime)))
            throw new IllegalArgumentException("Invalid JPEG upload filename");
        // 会议录像和票据也使用经典上传。只接受从宿主文件扩展名映射的已知媒体类型。
        boolean classicMedia = classicFormat && ("video/mp4".equals(mime) || "video/quicktime".equals(mime)
            || "video/x-m4v".equals(mime) || "video/3gpp".equals(mime) || "application/pdf".equals(mime));
        multipart.addFormDataPart(field, multipartFileName == null ? name : multipartFileName, RequestBody.create(
            MediaType.get(raster || classicMedia ? mime : "application/octet-stream"), source));
    }
    private static String string(JSONObject args, String name, int limit) throws Failure {
        Object value = args.opt(name);
        if (!(value instanceof String) || ((String) value).isEmpty() || ((String) value).length() > limit) throw new Failure("INVALID_ARGUMENT", "Invalid " + name + ".");
        return (String) value;
    }
    private static long integer(JSONObject args, String name, long fallback, long maximum) throws Failure {
        Object value = args.opt(name); if (value == null) return fallback;
        if (!(value instanceof Number) || ((Number) value).doubleValue() != ((Number) value).longValue() || ((Number) value).longValue() < 1 || ((Number) value).longValue() > maximum) throw new Failure("INVALID_ARGUMENT", "Invalid " + name + ".");
        return ((Number) value).longValue();
    }
    /** 0/省略表示不设文件上限；只接受 JS 可精确表示的非负整数字节数。 */
    static long downloadMaximum(Object value) throws IOException {
        if(value==null)return 0;
        if(!(value instanceof Number))throw new Failure("INVALID_ARGUMENT","Invalid maxBytes.");
        double number=((Number)value).doubleValue();
        if(!Double.isFinite(number)||number<0||number>9007199254740991d||number!=Math.floor(number))throw new Failure("INVALID_ARGUMENT","Invalid maxBytes.");
        return ((Number)value).longValue();
    }
    static long nextBytes(long loaded,int count,long maximum)throws IOException{
        if(count<0||loaded<0||maximum<0||maximum>9007199254740991L||loaded>9007199254740991L||count>9007199254740991L-loaded||maximum>0&&count>maximum-loaded)throw new Failure("RESOURCE_EXHAUSTED","Transfer response exceeds its byte limit.");
        return loaded+count;
    }
    void invoke(String action, JSONObject args, BridgeResult.Once reply) {
        Task task = null;
        try {
            String id = string(args, "taskId", 256);
            if (action.equals("cancelTransfer")) { Task current = tasks.get(id); if (current != null) cancel(current, "CANCELLED", "Transfer cancelled."); reply.complete(BridgeResult.success(null)); return; }
            if (disposed) throw new Failure("CANCELLED", "Runtime disposed.");
            if (tasks.containsKey(id)) throw new Failure("INVALID_ARGUMENT", "Transfer id is already active.");
            if (tasks.size() >= 4) throw new Failure("RESOURCE_EXHAUSTED", "At most four transfers may run concurrently.");
            boolean download = action.equals("downloadFile");
            boolean uniForm = "uni-app-android".equals(args.opt("multipartFormat"));
            if (args.has("multipartFormat") && (download || !uniForm)
                || !uniForm && (args.has("formFieldOrder") || args.has("multipartFileName")))
                throw new Failure("INVALID_ARGUMENT", "Invalid multipart format.");
            HttpUrl url = HttpUrl.parse(string(args, "url", 8192));
            boolean local = url != null && BuildConfig.DEBUG && Boolean.TRUE.equals(args.opt("allowInsecureLocalhost"))
                && url.scheme().equals("http") && Arrays.asList("localhost", "127.0.0.1", "::1").contains(url.host());
            if (url == null || (!url.isHttps() && !local) || !url.username().isEmpty() || !url.password().isEmpty() || url.fragment() != null) throw new Failure("INVALID_ARGUMENT", "Transfer requires HTTPS (or explicitly allowed debug localhost).");
            long timeout = integer(args, "timeout", 60000, 600000);
            long maximum = download ? downloadMaximum(args.opt("maxBytes")) : integer(args,"maxVideoBytes",FILE_LIMIT,100L*1024*1024);
            Request.Builder request = new Request.Builder().url(url);
            Object rawHeaders = args.opt("headers");
            if (rawHeaders != null && !(rawHeaders instanceof JSONObject)) throw new Failure("INVALID_ARGUMENT", "Invalid headers.");
            JSONObject headers = rawHeaders == null ? new JSONObject() : (JSONObject) rawHeaders;
            for (Iterator<String> keys = headers.keys(); keys.hasNext();) {
                String key = keys.next(), lower = key.toLowerCase(Locale.ROOT); Object value = headers.opt(key);
                if (!key.matches("[!#$%&'*+.^_`|~0-9A-Za-z-]+") || !(value instanceof String) || ((String) value).matches("(?s).*[\\r\\n\\x00].*")
                    || Arrays.asList("host", "content-length", "cookie", "referer", "origin", "connection", "transfer-encoding").contains(lower) || (!download && lower.equals("content-type"))) throw new Failure("INVALID_ARGUMENT", "Invalid or transport-owned header.");
                if (uniForm && lower.equals("charset")) throw new Failure("INVALID_ARGUMENT", "Charset is owned by this upload format.");
                request.header(key, (String) value);
            }
            task = new Task(id, reply); final Task current = task;
            current.progress = new ProgressGate(new ProgressGate.Scheduler() {
                public long now() { return SystemClock.uptimeMillis(); }
                public void post(Runnable run, long delay) { main.postDelayed(run, delay); }
                public void remove(Runnable run) { main.removeCallbacks(run); }
            }, (loaded, expected) -> emitProgress(current, loaded, expected));
            if (!budget.acquire("legacy:" + id)) throw new Failure("RESOURCE_EXHAUSTED", "At most four transfer attempts may run concurrently.");
            current.budgetAcquired = true;
            if (download) {
                current.resourceId = UUID.randomUUID().toString();
                if (!files.reserveStreamingDownload(current.resourceId, 0)) throw new Failure("RESOURCE_EXHAUSTED", "Owned download storage is unavailable.");
                current.temporary = new File(files.ownedDirectory(), "mizar-transfer-" + current.resourceId + ".part");
                current.destination = new File(files.ownedDirectory(), "mizar-transfer-" + current.resourceId + ".bin");
                request.get();
            } else {
                JSONArray extra = args.optJSONArray("additionalFiles");
                if (args.has("additionalFiles") && extra == null || extra != null && extra.length() > 8) throw new Failure("INVALID_ARGUMENT", "At most nine multipart files are supported.");
                String multipartFileName = args.has("multipartFileName") ? string(args, "multipartFileName", 70) : null;
                if (multipartFileName != null && extra != null && extra.length() != 0)
                    throw new Failure("INVALID_ARGUMENT", "An upload filename requires exactly one file.");
                List<File> sources = new ArrayList<>(); List<String> names = new ArrayList<>(); long totalBytes = 0;
                for (int index = -1; index < (extra == null ? 0 : extra.length()); index++) {
                    JSONObject part = index < 0 ? args : extra.optJSONObject(index);
                    if (part == null) throw new Failure("INVALID_ARGUMENT", "Invalid multipart file.");
                    String sourceId = string(part, "fileId", 256), name = part.has("name") ? string(part, "name", 100) : "file";
                    if (!name.matches("[a-zA-Z0-9_.-]{1,100}")) throw new Failure("INVALID_ARGUMENT", "Invalid multipart name.");
                    File source = files.acquireTransferFile(sourceId);
                    if (source == null) throw new Failure("INVALID_ARGUMENT", "Upload file is not owned or was released.");
                    current.sourceIds.add(sourceId); sources.add(source); names.add(name); totalBytes += source.length();
                    if (args.has("maxVideoBytes") && ((extra != null && extra.length() != 0) || multipartFileName != null || !source.getName().matches("(?i).+\\.(mp4|mov|m4v|webm|mkv|3gp|3gpp|avi|mpeg|mpg|wmv|asf|rmvb)"))) throw new Failure("INVALID_ARGUMENT","Video budget requires one owned video.");
                    if (totalBytes > maximum) throw new Failure("RESOURCE_EXHAUSTED", "Upload exceeds its byte budget.");
                }
                MultipartBody.Builder multipart = new MultipartBody.Builder().setType(MultipartBody.FORM);
                Object rawForm = args.opt("formData");
                if (rawForm != null && !(rawForm instanceof JSONObject)) throw new Failure("INVALID_ARGUMENT", "Invalid multipart fields.");
                JSONObject form = rawForm == null ? new JSONObject() : (JSONObject) rawForm; long fieldSize = 0;
                Iterator<String> fieldKeys = form.keys();
                if (uniForm) {
                    JSONArray order = args.optJSONArray("formFieldOrder");
                    if (order == null || order.length() != form.length()) throw new Failure("INVALID_ARGUMENT", "Invalid multipart field order.");
                    List<String> ordered = new ArrayList<>(); Set<String> keys = new HashSet<>();
                    while (fieldKeys.hasNext()) keys.add(fieldKeys.next());
                    for (int i = 0; i < order.length(); i++) {
                        if (!(order.opt(i) instanceof String)) throw new Failure("INVALID_ARGUMENT", "Invalid multipart field order.");
                        ordered.add((String) order.opt(i));
                    }
                    fieldKeys = MizarUniAppMultipartBody.orderedFields(keys, ordered).iterator();
                }
                for (Iterator<String> keys = fieldKeys; keys.hasNext();) {
                    String key = keys.next(); Object value = form.opt(key);
                    if (!key.matches("[a-zA-Z0-9_.-]{1,100}") || names.contains(key) || !(value instanceof String)) throw new Failure("INVALID_ARGUMENT", "Invalid multipart field.");
                    fieldSize += key.getBytes(StandardCharsets.UTF_8).length + ((String) value).getBytes(StandardCharsets.UTF_8).length;
                    if (fieldSize > 65536) throw new Failure("INVALID_ARGUMENT", "Multipart fields exceed 64 KiB.");
                    multipart.addFormDataPart(key, (String) value);
                }
                for (int index = 0; index < sources.size(); index++)
                    addOwnedUploadPart(multipart, names.get(index), sources.get(index), MimeTypeMap.getSingleton()::getMimeTypeFromExtension, multipartFileName, uniForm);
                RequestBody body = MizarUniAppMultipartBody.configure(request, multipart.build(), uniForm);
                request.post(new RequestBody() {
                    @Override public MediaType contentType() { return body.contentType(); }
                    @Override public long contentLength() throws IOException { return body.contentLength(); }
                    @Override public boolean isOneShot() { return true; }
                    @Override public void writeTo(BufferedSink sink) throws IOException {
                        long total = contentLength();
                        BufferedSink counted = Okio.buffer(new ForwardingSink(sink) {
                            long loaded;
                            @Override public void write(Buffer buffer, long count) throws IOException {
                                if (current.terminal.get() || disposed) throw new IOException("Cancelled");
                                super.write(buffer, count); loaded += count; progress(current, loaded, total);
                            }
                        });
                        body.writeTo(counted); counted.flush();
                    }
                });
            }
            current.call = client.newBuilder().callTimeout(timeout, TimeUnit.MILLISECONDS).build().newCall(request.build());
            tasks.put(id, current);
            current.timer = () -> cancel(current, "TIMEOUT", "Transfer timed out."); main.postDelayed(current.timer, timeout);
            current.call.enqueue(new Callback() {
                @Override public void onFailure(Call call, IOException error) { finish(current, BridgeResult.failure(error instanceof java.io.InterruptedIOException ? "TIMEOUT" : "NETWORK_ERROR", "Transfer failed.")); cleanup(current); }
                @Override public void onResponse(Call call, Response response) {
                    boolean registered = false;
                    try (Response received = response) {
                        ResponseBody body = received.body(); if (body == null) throw new IOException("Missing response body");
                        long limit = download ? maximum : RESPONSE_LIMIT, total = body.contentLength(), loaded = 0, reserved = 0;
                        if (limit > 0 && total > limit) throw new Failure("RESOURCE_EXHAUSTED", "Transfer response exceeds its byte limit.");
                        ByteArrayOutputStream text = download ? null : new ByteArrayOutputStream();
                        try (InputStream input = body.byteStream(); OutputStream output = download ? new FileOutputStream(current.temporary) : text) {
                            byte[] buffer = new byte[32768]; int length;
                            while ((length = input.read(buffer)) != -1) {
                                if (current.terminal.get() || disposed) throw new Failure("CANCELLED", "Transfer cancelled.");
                                long next=nextBytes(loaded,length,limit);
                                if(download&&next>reserved){
                                    // 按 4 MiB 增长，避免每个网络块同步写日志；不预留配置上限的整份空间。
                                    long chunk=4L*1024*1024;
                                    reserved=Math.min(9007199254740991L,((next-1)/chunk+1)*chunk);
                                    if(limit>0)reserved=Math.min(reserved,limit);
                                    if(!files.reserveStreamingDownload(current.resourceId,reserved))throw new Failure("RESOURCE_EXHAUSTED","Insufficient owned download storage.");
                                }
                                output.write(buffer, 0, length); loaded = next;
                                if (download) progress(current, loaded, total);
                            }
                        }
                        if (current.terminal.get() || disposed) throw new Failure("CANCELLED", "Transfer cancelled.");
                        Map<String, Object> result = MizarDeviceFragment.map("statusCode", received.code(), "headers", responseHeaders(received.headers()));
                        if (download) {
                            if (!current.temporary.renameTo(current.destination)) throw new IOException("Cache finalization failed");
                            registered = files.registerDownload(current.resourceId, current.destination);
                            if (!registered) throw new Failure("CANCELLED", "Runtime disposed.");
                            result.put("file", MizarDeviceFragment.map("id", current.resourceId, "path", Uri.fromFile(current.destination).toString(), "size", loaded,
                                "name", current.destination.getName(), "mimeType", received.header("Content-Type", "application/octet-stream")));
                        } else result.put("data", new String(text.toByteArray(), StandardCharsets.UTF_8));
                        if (!finish(current, BridgeResult.success(result)) && registered) { files.discardDownload(current.resourceId); registered = false; }
                    } catch (Exception error) {
                        finish(current, BridgeResult.failure(error instanceof Failure ? ((Failure) error).code : "NETWORK_ERROR", error instanceof Failure ? error.getMessage() : "Transfer failed."));
                    } finally {
                        if (!registered && current.destination != null) files.discardOwnedPartial(current.resourceId,current.destination);
                        cleanup(current);
                    }
                }
            });
        } catch (Exception error) {
            reply.complete(BridgeResult.failure(error instanceof Failure ? ((Failure) error).code : "INVALID_ARGUMENT", error instanceof Failure ? error.getMessage() : "Invalid transfer arguments."));
            if (task != null) cleanup(task);
        }
    }
    private Map<String, String> responseHeaders(Headers headers) {
        Map<String, String> result = new LinkedHashMap<>();
        for (String name : headers.names()) if (!name.equalsIgnoreCase("set-cookie")) result.put(name.toLowerCase(Locale.ROOT), android.text.TextUtils.join(", ", headers.values(name)));
        return result;
    }
    private void progress(Task task, long loaded, long expected) {
        if (disposed || task.terminal.get()) return;
        task.progress.update(loaded, expected);
    }
    private void emitProgress(Task task, long loaded, long expected) {
        synchronized (task) { if (disposed || task.cancelled || task.terminal.get() && !task.succeeded) return; }
        Long total = expected > 0 && expected >= loaded ? expected : null;
        Map<String, Object> event = MizarDeviceFragment.map("taskId", task.id, "loaded", loaded, "total", total, "progress", total == null ? null : Math.min(100d, loaded * 100d / total));
        try { emit.accept(event); } catch (Exception ignored) {}
    }
    private boolean finish(Task task, Map<String, Object> result) {
        synchronized (task) {
            if (!task.terminal.compareAndSet(false, true)) return false;
            task.succeeded = !result.containsKey("error");
        }
        if (task.timer != null) main.removeCallbacks(task.timer);
        ProgressGate.Sample finalProgress = task.progress == null ? null : task.progress.close(task.succeeded);
        // 最终实测进度与结果在同一主线程任务交付；错误/取消不再发送滞后的进度。
        main.post(() -> {
            if (finalProgress != null) emitProgress(task, finalProgress.loaded, finalProgress.expected);
            task.reply.complete(result);
        }); return true;
    }
    private void cancel(Task task, String code, String message) {
        synchronized (task) {
            if (task.terminal.get()) return;
            task.cancelled = true; finish(task, BridgeResult.failure(code, message));
        }
        if (task.call != null) task.call.cancel();
    }
    private void cleanup(Task task) {
        if (task.progress != null) task.progress.close(false);
        if (task.budgetAcquired && task.budgetReleased.compareAndSet(false, true)) budget.release("legacy:" + task.id);
        tasks.remove(task.id, task); if (task.timer != null) main.removeCallbacks(task.timer);
        if (task.temporary != null && !task.succeeded) files.discardOwnedPartial(task.resourceId,task.temporary);
        if (task.resourceId != null) { /* Removal of a reservation must not release a successful file. */ files.cancelDownloadReservation(task.resourceId); }
        for(String sourceId:task.sourceIds) files.releaseTransferFile(sourceId); task.sourceIds.clear();
    }
    void dispose() { disposed = true; for (Task task : tasks.values()) cancel(task, "CANCELLED", "Runtime disposed."); }
}
