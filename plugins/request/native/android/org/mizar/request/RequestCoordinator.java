package org.mizar.request;

import java.io.ByteArrayOutputStream;
import java.net.URI;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.Executors;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

/** Runtime-owned cancellation, byte budget and deadline around the reused native transport. */
public final class RequestCoordinator implements AutoCloseable {
    public static final int MAX_ACTIVE = 32;
    public static final int MAX_RESPONSE_BYTES = 16 * 1024 * 1024;

    public interface Call { void cancel(); }
    public interface Listener {
        void response(int statusCode, Map<String, String> headers, String protocol);
        void bytes(byte[] data);
        void succeeded();
        void failed(String code);
    }
    public interface Transport { Call start(Options options, Listener listener) throws Exception; }

    public static final class Options {
        public final String requestId, url, method, body;
        public final Map<String, String> headers;
        public final long timeout;
        public final boolean replaySafe, stream;
        public final boolean binaryResponse, managedCookies, conservativeTransport;
        public final byte[] binaryBody;
        public final long cookieGeneration;
        public final int maximumBytes;
        private final URI uri;
        private final boolean plainHttpsRead;

        public Options(String requestId, String url, String method, Map<String, String> headers, String body, long timeout) {
            this(requestId, url, method, headers, body, timeout, false);
        }
        public Options(String requestId, String url, String method, Map<String, String> headers, String body, long timeout, boolean replaySafe) {
            this(requestId, url, method, headers, body, timeout, replaySafe, false, MAX_RESPONSE_BYTES);
        }
        public Options(String requestId, String url, String method, Map<String, String> headers, String body, long timeout, boolean replaySafe, boolean stream, int maximumBytes) {
            this(requestId, url, method, headers, body, timeout, replaySafe, stream, maximumBytes, null, false, false, 0);
        }
        public Options(String requestId, String url, String method, Map<String, String> headers, String body, long timeout, boolean replaySafe, boolean stream, int maximumBytes, byte[] binaryBody, boolean binaryResponse, boolean managedCookies, long cookieGeneration) {
            this(requestId, url, method, headers, body, timeout, replaySafe, stream, maximumBytes, binaryBody, binaryResponse, managedCookies, cookieGeneration, false);
        }
        public Options(String requestId, String url, String method, Map<String, String> headers, String body, long timeout, boolean replaySafe, boolean stream, int maximumBytes, byte[] binaryBody, boolean binaryResponse, boolean managedCookies, long cookieGeneration, boolean conservativeTransport) {
            if (requestId == null || requestId.isEmpty() || requestId.length() > 128 || timeout < 0 || timeout > Integer.MAX_VALUE) {
                throw new IllegalArgumentException("Invalid request identity or timeout.");
            }
            this.uri = httpUri(url);
            String normalized = method == null ? "GET" : method.trim().toUpperCase(Locale.ROOT);
            if (!normalized.matches("GET|HEAD|POST|PUT|PATCH|DELETE|OPTIONS")) {
                throw new IllegalArgumentException("Unsupported request method.");
            }
            Map<String, String> snapshot = new LinkedHashMap<>();
            if (headers != null && headers.size() > 128) throw new IllegalArgumentException("Too many request headers.");
            if (headers != null) for (Map.Entry<String, String> header : headers.entrySet()) {
                if (header.getKey() == null || !header.getKey().matches("[!#$%&'*+.^_`|~0-9A-Za-z-]+") ||
                        header.getKey().matches("(?i)Host|Content-Length|Connection|Transfer-Encoding") ||
                        header.getValue() == null || header.getValue().length() > 8192 || header.getValue().matches("(?s).*[\\x00-\\x1f\\x7f].*")) {
                    throw new IllegalArgumentException("Invalid request header.");
                }
                snapshot.put(header.getKey(), header.getValue());
            }
            this.requestId = requestId; this.url = url; this.method = normalized;
            this.headers = Collections.unmodifiableMap(snapshot);
            if (body != null && ("GET".equals(normalized) || "HEAD".equals(normalized))) throw new IllegalArgumentException("GET and HEAD must not include a body.");
            this.body = body;
            if (binaryBody != null && (binaryBody.length > 2 * 1024 * 1024 || body != null || "GET".equals(normalized) || "HEAD".equals(normalized))) throw new IllegalArgumentException("Invalid bounded binary body.");
            this.binaryBody = binaryBody == null ? null : binaryBody.clone(); this.binaryResponse = binaryResponse; this.managedCookies = managedCookies; this.cookieGeneration = cookieGeneration;
            this.timeout = timeout;
            if (maximumBytes < 1 || maximumBytes > MAX_RESPONSE_BYTES) throw new IllegalArgumentException("Invalid response byte limit.");
            this.replaySafe = replaySafe; this.stream = stream; this.maximumBytes = maximumBytes;
            // 只从已校验的不可变参数判定一次，供保守提示、连接池和 Cronet 幂等标记共用。
            this.plainHttpsRead = replaySafe && !stream && !managedCookies && !binaryResponse
                    && body == null && binaryBody == null && "https".equalsIgnoreCase(uri.getScheme())
                    && ("GET".equals(normalized) || "HEAD".equals(normalized));
            this.conservativeTransport = conservativeTransport && plainHttpsRead;
        }

        /** Never forward credentials to another origin or replay writes after a redirect. */
        public boolean allowsRedirect(String target, int redirectCount) {
            if (stream || managedCookies || !replaySafe || redirectCount > 5 || !method.matches("GET|HEAD") || body != null || binaryBody != null) return false;
            try {
                URI redirected = httpUri(uri.resolve(target).toString());
                return uri.getScheme().equalsIgnoreCase(redirected.getScheme()) &&
                        uri.getHost().equalsIgnoreCase(redirected.getHost()) && effectivePort(uri) == effectivePort(redirected);
            } catch (RuntimeException error) { return false; }
        }
        boolean isPlainHttpsRead() {
            return plainHttpsRead;
        }
        boolean isShortRead() {
            return !conservativeTransport && isPlainHttpsRead() && timeout > 0 && timeout <= 10_000;
        }
        private static int effectivePort(URI value) {
            return value.getPort() >= 0 ? value.getPort() : ("https".equalsIgnoreCase(value.getScheme()) ? 443 : 80);
        }
        private static URI httpUri(String value) {
            try {
                URI uri = URI.create(value);
                if (!("http".equalsIgnoreCase(uri.getScheme()) || "https".equalsIgnoreCase(uri.getScheme())) ||
                        uri.getHost() == null || uri.getRawUserInfo() != null || uri.getPort() == 0 || uri.getPort() > 65535) throw new IllegalArgumentException();
                return uri;
            } catch (RuntimeException error) { throw new IllegalArgumentException("An absolute HTTP(S) request URL is required."); }
        }
    }

    private final Transport transport;
    private final ScheduledExecutorService deadlines;
    private final Map<String, Entry> active = new LinkedHashMap<>();
    private boolean disposed;

    public RequestCoordinator(Transport transport) {
        this(transport, Executors.newSingleThreadScheduledExecutor(runnable -> {
            Thread thread = new Thread(runnable, "MizarRequestDeadline"); thread.setDaemon(true); return thread;
        }));
    }
    public RequestCoordinator(Transport transport, ScheduledExecutorService deadlines) {
        this.transport = transport; this.deadlines = deadlines;
    }

    public void request(Options options, Consumer<Map<String, Object>> callback) {
        request(options, callback, null);
    }
    public void request(Options options, Consumer<Map<String, Object>> callback, Consumer<Map<String, Object>> events) {
        if (options.stream && events == null) { deliver(callback, failure("UNSUPPORTED", "Stream event owner is unavailable.")); return; }
        Entry entry = new Entry(options, callback, events);
        Map<String, Object> rejection = null;
        synchronized (this) {
            if (disposed) rejection = failure("CANCELLED", "Runtime disposed.");
            else if (active.containsKey(options.requestId)) rejection = failure("INVALID_ARGUMENT", "Request identity is already active.");
            else if (active.size() >= MAX_ACTIVE) rejection = failure("RESOURCE_EXHAUSTED", "Too many active requests.");
            else active.put(options.requestId, entry);
        }
        if (rejection != null) { deliver(callback, rejection); return; }
        try {
            if (options.timeout > 0) {
                ScheduledFuture<?> deadline = deadlines.schedule(() -> entry.failed("TIMEOUT"), options.timeout, TimeUnit.MILLISECONDS);
                synchronized (this) {
                    if (active.get(options.requestId) == entry) entry.deadline = deadline;
                    else deadline.cancel(false);
                }
            }
            synchronized (this) { if (active.get(options.requestId) != entry) return; }
            Call call = transport.start(options, entry);
            boolean cancel;
            synchronized (this) {
                cancel = active.get(options.requestId) != entry;
                if (!cancel) entry.call = call;
            }
            if (cancel && call != null) safeCancel(call);
        } catch (IllegalArgumentException error) { entry.failed("INVALID_ARGUMENT"); }
        catch (Exception | LinkageError error) { entry.failed("NETWORK_ERROR"); }
    }

    public void cancel(String requestId) {
        Entry entry;
        synchronized (this) { entry = active.get(requestId); }
        if (entry != null) entry.failed("CANCELLED");
    }
    @Override public void close() {
        ArrayList<Entry> entries;
        synchronized (this) { disposed = true; entries = new ArrayList<>(active.values()); }
        for (Entry entry : entries) entry.failed("CANCELLED");
        deadlines.shutdownNow();
    }
    public synchronized int activeCount() { return active.size(); }

    // 仅在协调器锁内读写。直接解码有效区间，避免文本响应再复制一份完整字节数组。
    private static final class ResponseBuffer extends ByteArrayOutputStream {
        String utf8() { return new String(buf, 0, count, StandardCharsets.UTF_8); }
    }

    private final class Entry implements Listener {
        private final Options options;
        private final Consumer<Map<String, Object>> callback;
        private final Consumer<Map<String, Object>> events;
        private ResponseBuffer body;
        private int received, sequence;
        private Call call;
        private ScheduledFuture<?> deadline;
        private int status;
        private Map<String, String> headers = Collections.emptyMap();
        private String protocol;
        Entry(Options options, Consumer<Map<String, Object>> callback, Consumer<Map<String, Object>> events) { this.options = options; this.callback = callback; this.events = events; }
        @Override public void response(int statusCode, Map<String, String> responseHeaders, String negotiatedProtocol) {
            synchronized (RequestCoordinator.this) {
                if (active.get(options.requestId) != this) return;
                status = statusCode; headers = new LinkedHashMap<>(responseHeaders);
                protocol = negotiatedProtocol == null || negotiatedProtocol.isEmpty() ? null : negotiatedProtocol;
                if (options.stream) { Map<String, Object> event = metadata(); event.put("requestId", options.requestId); event.put("kind", "headers"); deliver(events, event); }
            }
        }
        @Override public void bytes(byte[] data) {
            boolean exceeded;
            synchronized (RequestCoordinator.this) {
                if (active.get(options.requestId) != this) return;
                exceeded = data.length > options.maximumBytes - received || (options.stream && (status < 100 || status > 599));
                if (!exceeded) {
                    if (!options.stream) {
                        if (data.length == 0) return;
                        if (body == null) body = new ResponseBuffer();
                        body.write(data, 0, data.length);
                        received += data.length;
                    } else for (int offset = 0; offset < data.length; offset += 32768) {
                        int length = Math.min(32768, data.length - offset); received += length;
                        Map<String, Object> event = new LinkedHashMap<>(); event.put("requestId", options.requestId); event.put("kind", "chunk");
                        event.put("sequence", ++sequence); event.put("receivedBytes", received); event.put("bytes", java.util.Arrays.copyOfRange(data, offset, offset + length)); deliver(events, event);
                        if (active.get(options.requestId) != this) break;
                    }
                }
            }
            if (exceeded) failed("RESOURCE_EXHAUSTED");
        }
        @Override public void succeeded() {
            Map<String, Object> reply;
            synchronized (RequestCoordinator.this) {
                if (active.get(options.requestId) != this) return;
                if (status <= 0) reply = failure("NETWORK_ERROR", "Native response is unavailable.");
                else {
                    Map<String, Object> data = metadata();
                    if (options.stream) data.put("receivedBytes", received);
                    else if (options.binaryResponse) {
                        // 二进制结果由调用方持有，仍交付独立且长度精确的快照。
                        data.put("bodyBytes", body == null ? new byte[0] : body.toByteArray());
                        data.put("receivedBytes", received);
                    } else data.put("body", body == null ? "" : body.utf8());
                    reply = success(data);
                }
            }
            finish(reply, false);
        }
        private Map<String, Object> metadata() {
            Map<String, Object> data = new LinkedHashMap<>(); data.put("statusCode", status); data.put("headers", new LinkedHashMap<>(headers));
            Map<String, Object> metadata = new LinkedHashMap<>(); metadata.put("backend", "cronet"); metadata.put("protocol", protocol);
            if (options.conservativeTransport) metadata.put("conservative", true);
            data.put("transport", metadata); return data;
        }
        @Override public void failed(String code) {
            String normalized = code != null && code.matches("INVALID_ARGUMENT|NETWORK_ERROR|TIMEOUT|CANCELLED|RESOURCE_EXHAUSTED|UNSUPPORTED") ? code : "NETWORK_ERROR";
            finish(failure(normalized, "Native request " + ("TIMEOUT".equals(normalized) ? "timed out." : "CANCELLED".equals(normalized) ? "cancelled." : "RESOURCE_EXHAUSTED".equals(normalized) ? "exceeded its resource limit." : "failed.")), true);
        }
        private void finish(Map<String, Object> reply, boolean cancelTransport) {
            Call cancelling;
            synchronized (RequestCoordinator.this) {
                if (active.get(options.requestId) != this) return;
                active.remove(options.requestId); cancelling = cancelTransport ? call : null;
                if (deadline != null) deadline.cancel(false);
                // SDK 可能仍持有监听器；reset 只会清空长度，不能释放大响应占用的容量。
                body = null;
            }
            if (cancelling != null) safeCancel(cancelling);
            deliver(callback, reply);
        }
    }

    private static void safeCancel(Call call) { try { call.cancel(); } catch (RuntimeException ignored) { /* Completion is already terminal. */ } }
    private static void deliver(Consumer<Map<String, Object>> callback, Map<String, Object> result) {
        try { callback.accept(result); } catch (RuntimeException ignored) { /* A dead consumer cannot prevent native cleanup. */ }
    }
    public static Map<String, Object> success(Object value) { Map<String, Object> reply = new LinkedHashMap<>(); reply.put("data", value); return reply; }
    public static Map<String, Object> failure(String code, String message) {
        Map<String, Object> error = new LinkedHashMap<>(); error.put("code", code); error.put("message", message);
        Map<String, Object> reply = success(null); reply.put("error", error); return reply;
    }
}
