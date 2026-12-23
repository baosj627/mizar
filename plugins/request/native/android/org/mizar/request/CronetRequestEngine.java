// Adapted from Mizar's QuicRequestModule.java (Copyright 2026 Mizar).
// Reuses its embedded Cronet transport and HTTP/2, QUIC and Brotli configuration.
// Prebuilt SDK updated to 143.7445.0 for native 16KiB LOAD alignment.
// Mizar changes: cancellable UrlRequest, runtime ownership, headers/protocol metadata,
// bounded streaming, total deadlines and same-origin redirects; no commerce policies/logging.
package org.mizar.request;

import android.content.Context;
import java.nio.ByteBuffer;
import java.nio.charset.StandardCharsets;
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
import org.chromium.net.QuicOptions;
import org.chromium.net.UploadDataProviders;
import org.chromium.net.UrlRequest;
import org.chromium.net.UrlResponseInfo;
import org.json.JSONObject;

/** Shared by App and Explorer; all business requests use the real embedded Cronet SDK. */
public final class CronetRequestEngine implements AutoCloseable {
    private static final Object ENGINE_LOCK = new Object();
    private static CronetEngine engine;
    private static CronetEngine shortReadEngine;
    private static final ExecutorService CALLBACKS = Executors.newFixedThreadPool(4);
    private final RequestCoordinator requests;
    private final RequestCookieStore cookies = new RequestCookieStore();
    private static boolean base64(String input) { if ((input.length() & 3) != 0) return false; int end = input.length(); while (end > 0 && input.charAt(end - 1) == '=') end--; if (input.length() - end > 2) return false; for (int index = 0; index < end; index++) { char value = input.charAt(index); if (!(value >= 'A' && value <= 'Z' || value >= 'a' && value <= 'z' || value >= '0' && value <= '9' || value == '+' || value == '/')) return false; } return true; }

    public CronetRequestEngine(Context context) {
        Context application = context.getApplicationContext();
        requests = new RequestCoordinator((options, listener) -> start(application, options, listener, cookies));
    }
    private static CronetEngine engine(Context context, RequestCoordinator.Options options) {
        boolean shortRead = options.isShortRead();
        synchronized (ENGINE_LOCK) {
            CronetEngine existing = shortRead ? shortReadEngine : engine;
            if (existing != null) return existing;
            CronetEngine.Builder builder = EmbeddedCronetProviderPolicy.select(CronetProvider.getAllProviders(context), CronetProvider.PROVIDER_NAME_APP_PACKAGED,
                    new EmbeddedCronetProviderPolicy.Identity<CronetProvider>() {
                        @Override public String name(CronetProvider provider){return provider.getName();}
                        @Override public boolean enabled(CronetProvider provider){return provider.isEnabled();}
                    })
                    .createBuilder().enableHttp2(true).enableQuic(true).enableBrotli(true);
            // 短查询避免复用闲置后可能已失效的 QUIC 通道。按需共享，不按页面创建引擎，
            // 不重放请求，也不缩短流式、长等待和写操作的连接空闲期。
            if (shortRead) builder.setQuicOptions(QuicOptions.builder().setIdleConnectionTimeoutSeconds(8));
            CronetEngine created = builder.build();
            if (shortRead) shortReadEngine = created;
            else engine = created;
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
                    binary || rawBody == null || rawBody == JSONObject.NULL ? null : (String) rawBody, ((Number) rawTimeout).longValue(), Boolean.TRUE.equals(rawReplaySafe), stream, stream || binary ? ((Number) maximum).intValue() : RequestCoordinator.MAX_RESPONSE_BYTES, binaryBody, binary, managedCookies, cookieGeneration);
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
