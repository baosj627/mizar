// Adapted from Mizar's QuicRequestModule.java (Copyright 2026 Mizar).
// Reuses its embedded Cronet transport and HTTP/2, QUIC and Brotli configuration.
// Prebuilt SDK updated to 143.7445.0 for native 16KiB LOAD alignment.
// Mizar changes: cancellable UrlRequest, runtime ownership, headers/protocol metadata,
// bounded streaming, total deadlines and same-origin redirects; no commerce policies/logging.
package org.mizar.request;

import android.content.Context;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
import java.util.EnumMap;
import java.util.Iterator;
import java.util.LinkedHashMap;
import java.util.Locale;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;
import org.chromium.net.CronetEngine;
import org.chromium.net.CronetProvider;
import org.chromium.net.CronetException;
import org.chromium.net.ExperimentalUrlRequest;
import org.chromium.net.QuicOptions;
import org.chromium.net.UploadDataProviders;
import org.chromium.net.UrlRequest;
import org.chromium.net.UrlResponseInfo;
import org.json.JSONObject;
import org.mizar.playground.MizarPolicy;

/** Shared by App and Explorer; all business requests use the real embedded Cronet SDK. */
public final class CronetRequestEngine implements AutoCloseable {
    // Cronet 按引擎而非按请求配置握手、空闲和重试。每种策略进程内最多按需创建一个池。
    enum Pool { REGULAR, SHORT_READ, LONG_READ, TCP_READ }
    private static final Map<Pool, CronetEngine> ENGINES = new EnumMap<>(Pool.class);
    private static final ExecutorService CALLBACKS = Executors.newFixedThreadPool(4);
    private final RequestCoordinator requests;
    private final RequestCookieStore cookies = new RequestCookieStore();
    private static boolean base64(String input) { if ((input.length() & 3) != 0) return false; int end = input.length(); while (end > 0 && input.charAt(end - 1) == '=') end--; if (input.length() - end > 2) return false; for (int index = 0; index < end; index++) { char value = input.charAt(index); if (!(value >= 'A' && value <= 'Z' || value >= 'a' && value <= 'z' || value >= '0' && value <= '9' || value == '+' || value == '/')) return false; } return true; }

    public CronetRequestEngine(Context context) {
        Context application = context.getApplicationContext();
        requests = new RequestCoordinator((options, listener) -> start(application, options, listener, cookies));
    }
    static Pool poolFor(RequestCoordinator.Options options) {
        // 先在宿主确认重放权限。订单、支付、历史写 GET 都不会进入可重试的只读池。
        if (!options.isPlainHttpsRead()) return Pool.REGULAR;
        // network::plan 低两位为池类型；Cronet 的握手期限仍按池配置。
        int plan = MizarPolicy.network(options.conservativeTransport ? 3 : 1, (int) options.timeout);
        if (plan >= 0) {
            switch (plan & 3) {
                case 1: return Pool.LONG_READ;
                case 2: return Pool.SHORT_READ;
                case 3: return Pool.TCP_READ;
            }
        }
        if (options.conservativeTransport) return Pool.TCP_READ;
        return options.isShortRead() ? Pool.SHORT_READ : Pool.LONG_READ;
    }

    static QuicOptions quicOptions(Pool pool) {
        // 已有可用 HTTP/2 会话时不等待 QUIC。限制的是只读查询的握手，而非首字节或响应体耗时。
        QuicOptions.Builder quic = QuicOptions.builder().delayJobsWithAvailableSpdySession(false);
        if (pool == Pool.SHORT_READ || pool == Pool.LONG_READ) {
            quic.setPreCryptoHandshakeIdleTimeoutSeconds(2).setCryptoHandshakeTimeoutSeconds(3)
                    .retryWithoutAltSvcOnQuicErrors(true)
                    // 仅影响 Cronet 判定失效的 Alt-Svc；首次 5 秒后可再次协商，连续失效指数退避。
                    .setInitialBrokenServicePeriodSeconds(5).increaseBrokenServicePeriodExponentially(true);
            if (pool == Pool.SHORT_READ) quic.setIdleConnectionTimeoutSeconds(8);
        } else {
            // 常规池包含下单、支付和未声明只读的 GET，禁用主动绕过 Alt-Svc 的重试选项。
            quic.retryWithoutAltSvcOnQuicErrors(false);
        }
        return quic.build();
    }

    private static CronetEngine engine(Context context, RequestCoordinator.Options options) {
        Pool pool = poolFor(options);
        boolean conservative = pool == Pool.TCP_READ;
        synchronized (ENGINES) {
            CronetEngine existing = ENGINES.get(pool);
            if (existing != null) return existing;
            CronetEngine.Builder builder = EmbeddedCronetProviderPolicy.select(CronetProvider.getAllProviders(context), CronetProvider.PROVIDER_NAME_APP_PACKAGED,
                    new EmbeddedCronetProviderPolicy.Identity<CronetProvider>() {
                        @Override public String name(CronetProvider provider){return provider.getName();}
                        @Override public boolean enabled(CronetProvider provider){return provider.isEnabled();}
                    })
                    .createBuilder().enableHttp2(true).enableQuic(!conservative).enableBrotli(true);
            // 按需共用一个 TCP 池，避免复用原池已失效的 QUIC 通道；不并发补发同一请求。
            if (!conservative) builder.setQuicOptions(quicOptions(pool));
            CronetEngine created = builder.build();
            ENGINES.put(pool, created);
            return created;
        }
    }

    public void invoke(String action, String json, Consumer<Map<String, Object>> callback) {
        invoke(action, json, callback, null);
    }
    public void invoke(String action, String json, Consumer<Map<String, Object>> callback, Consumer<Map<String, Object>> events) {
        try {
            JSONObject args = new JSONObject(json);
            if (RequestCookieStore.handles(action)) { callback.accept(RequestCoordinator.success(cookies.invoke(action, args))); return; }
            Object identity = args.opt("requestId");
            if (!(identity instanceof String) || ((String) identity).isEmpty() || ((String) identity).length() > 128) throw new IllegalArgumentException();
            String requestId = (String) identity;
            if ("cancelRequest".equals(action)) { requests.cancel(requestId); callback.accept(RequestCoordinator.success(null)); return; }
            boolean stream = "requestStream".equals(action);
            boolean binary = "requestBinary".equals(action);
            if (!stream && !binary && !"request".equals(action)) throw new IllegalArgumentException();
            if (stream && events == null) { callback.accept(RequestCoordinator.failure("UNSUPPORTED", "Stream event owner is unavailable.")); return; }
            Object url = args.opt("url"), method = args.opt("method"), rawBody = args.opt("body"), rawTimeout = args.opt("timeout"), rawReplaySafe = args.opt("replaySafe");
            Object conservative = args.opt("conservativeTransport");
            if (conservative != null && !(conservative instanceof Boolean)) throw new IllegalArgumentException();
            if (!(url instanceof String) || !(method instanceof String) || !(rawTimeout instanceof Number) ||
                    Double.isNaN(((Number) rawTimeout).doubleValue()) || Double.isInfinite(((Number) rawTimeout).doubleValue()) || ((Number) rawTimeout).doubleValue() != ((Number) rawTimeout).longValue() ||
                    (rawBody != null && rawBody != JSONObject.NULL && !(rawBody instanceof String)) ||
                    (rawReplaySafe != null && !(rawReplaySafe instanceof Boolean))) throw new IllegalArgumentException();
            JSONObject rawHeaders = args.optJSONObject("headers");
            if (rawHeaders == null) throw new IllegalArgumentException();
            Map<String, String> headers = new LinkedHashMap<>();
            Iterator<String> names = rawHeaders.keys();
            while (names.hasNext()) { String name = names.next(); Object value = rawHeaders.opt(name); if (!(value instanceof String)) throw new IllegalArgumentException(); headers.put(name, (String) value); }
            Object maximum = args.opt("maxBytes");
            if ((stream || binary) && (!(maximum instanceof Number) || ((Number) maximum).doubleValue() != ((Number) maximum).intValue())) throw new IllegalArgumentException();
            Object mode = args.opt("cookies"); if (mode != null && !("include".equals(mode) || "omit".equals(mode))) throw new IllegalArgumentException();
            boolean managedCookies = "include".equals(mode); long cookieGeneration = cookies.generation();
            if (managedCookies) { for (String name : headers.keySet()) if ("cookie".equalsIgnoreCase(name)) throw new IllegalArgumentException(); String value = cookies.header((String)url); if (!value.isEmpty()) headers.put("Cookie", value); }
            byte[] binaryBody = null;
            if (binary) { if (!"base64".equals(args.opt("bodyEncoding"))) throw new IllegalArgumentException(); if (rawBody instanceof String) { String encoded = (String)rawBody; if (encoded.length() > 2796204 || !base64(encoded)) throw new IllegalArgumentException(); binaryBody = android.util.Base64.decode(encoded, android.util.Base64.NO_WRAP); if (binaryBody.length > 2 * 1024 * 1024 || !android.util.Base64.encodeToString(binaryBody, android.util.Base64.NO_WRAP).equals(encoded)) throw new IllegalArgumentException(); } }
            else if (args.has("bodyEncoding")) throw new IllegalArgumentException();
            RequestCoordinator.Options options = new RequestCoordinator.Options(requestId, (String) url, (String) method, headers,
                    binary || rawBody == null || rawBody == JSONObject.NULL ? null : (String) rawBody, ((Number) rawTimeout).longValue(), Boolean.TRUE.equals(rawReplaySafe), stream, stream || binary ? ((Number) maximum).intValue() : RequestCoordinator.MAX_RESPONSE_BYTES, binaryBody, binary, managedCookies, cookieGeneration,
                    Boolean.TRUE.equals(conservative));
            requests.request(options, result -> {
                Object payload = result.get("data"); if (payload instanceof Map) { @SuppressWarnings("unchecked") Map<String,Object> data = (Map<String,Object>)payload; Object bytes = data.remove("bodyBytes"); if (bytes instanceof byte[]) data.put("body", android.util.Base64.encodeToString((byte[])bytes, android.util.Base64.NO_WRAP)); }
                callback.accept(result);
            }, event -> {
                Map<String, Object> packet = new LinkedHashMap<>(event); Object bytes = packet.remove("bytes");
                if (bytes instanceof byte[]) packet.put("base64", android.util.Base64.encodeToString((byte[]) bytes, android.util.Base64.NO_WRAP));
                if (events != null) events.accept(packet);
            });
        } catch (RequestCookieStore.Failure error) { callback.accept(RequestCoordinator.failure(error.code, "Application Cookie scope rejected.")); }
        catch (Exception error) { callback.accept(RequestCoordinator.failure("INVALID_ARGUMENT", "Native request arguments are invalid.")); }
    }
    @Override public void close() { requests.close(); cookies.close(); }

    private static RequestCoordinator.Call start(Context context, RequestCoordinator.Options options, RequestCoordinator.Listener listener, RequestCookieStore cookies) {
        AtomicBoolean cancelled = new AtomicBoolean();
        AtomicReference<UrlRequest> handle = new AtomicReference<>();
        // Cronet requires UrlRequest methods to run on its callback executor,
        // including start/cancel. The coordinator deadline covers this queue wait.
        CALLBACKS.execute(() -> {
            if (cancelled.get()) { listener.failed("CANCELLED"); return; }
            try { startOnExecutor(context, options, listener, handle, cancelled, cookies); }
            catch (IllegalArgumentException error) { listener.failed("INVALID_ARGUMENT"); }
            catch (RuntimeException | LinkageError error) { listener.failed("NETWORK_ERROR"); }
        });
        return () -> {
            cancelled.set(true);
            CALLBACKS.execute(() -> { UrlRequest request = handle.get(); if (request != null) request.cancel(); });
        };
    }
    private static void startOnExecutor(Context context, RequestCoordinator.Options options, RequestCoordinator.Listener listener,
            AtomicReference<UrlRequest> handle, AtomicBoolean cancelled, RequestCookieStore cookies) {
        UrlRequest.Callback callbacks = new UrlRequest.Callback() {
            private int redirects;
            private final ByteBuffer buffer = ByteBuffer.allocateDirect(32 * 1024);
            @Override public void onRedirectReceived(UrlRequest request, UrlResponseInfo info, String target) {
                if (!options.allowsRedirect(target, ++redirects)) { listener.failed("NETWORK_ERROR"); request.cancel(); return; }
                request.followRedirect();
            }
            @Override public void onResponseStarted(UrlRequest request, UrlResponseInfo info) {
                Map<String, String> headers = new LinkedHashMap<>();
                for (Map.Entry<String, String> header : info.getAllHeadersAsList()) {
                    String name = header.getKey().toLowerCase(Locale.ROOT);
                    if (options.managedCookies && "set-cookie".equals(name)) { cookies.accept(info.getUrl(), header.getValue(), options.cookieGeneration); continue; }
                    String previous = headers.get(name);
                    headers.put(name, previous == null ? header.getValue() : previous + ", " + header.getValue());
                }
                listener.response(info.getHttpStatusCode(), headers, info.getNegotiatedProtocol());
                request.read(buffer);
            }
            @Override public void onReadCompleted(UrlRequest request, UrlResponseInfo info, ByteBuffer incoming) {
                incoming.flip(); byte[] bytes = new byte[incoming.remaining()]; incoming.get(bytes); incoming.clear();
                listener.bytes(bytes);
                if (!request.isDone()) request.read(incoming);
            }
            @Override public void onSucceeded(UrlRequest request, UrlResponseInfo info) { listener.succeeded(); }
            @Override public void onFailed(UrlRequest request, UrlResponseInfo info, CronetException error) { listener.failed("NETWORK_ERROR"); }
            @Override public void onCanceled(UrlRequest request, UrlResponseInfo info) { listener.failed("CANCELLED"); }
        };
        UrlRequest.Builder builder = engine(context, options).newUrlRequestBuilder(options.url, callbacks, CALLBACKS).setHttpMethod(options.method);
        // 未明确只读的 GET 也禁止按 HTTP 方法推断可发送早期数据。
        if (!options.isPlainHttpsRead() && builder instanceof ExperimentalUrlRequest.Builder) {
            ((ExperimentalUrlRequest.Builder) builder).setIdempotency(ExperimentalUrlRequest.Builder.NOT_IDEMPOTENT);
        }
        boolean hasContentType = false;
        for (Map.Entry<String, String> header : options.headers.entrySet()) {
            builder.addHeader(header.getKey(), header.getValue());
            if ("Content-Type".equalsIgnoreCase(header.getKey())) hasContentType = true;
        }
        if (options.body != null || options.binaryBody != null) {
            if (!hasContentType) builder.addHeader("Content-Type", "application/octet-stream");
            builder.setUploadDataProvider(UploadDataProviders.create(options.binaryBody == null ? options.body.getBytes(StandardCharsets.UTF_8) : options.binaryBody), CALLBACKS);
        }
        UrlRequest request = builder.build(); handle.set(request);
        if (cancelled.get()) { request.cancel(); listener.failed("CANCELLED"); }
        else request.start();
    }
}
