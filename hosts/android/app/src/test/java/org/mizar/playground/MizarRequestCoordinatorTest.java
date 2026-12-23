package org.mizar.playground;

import static org.junit.Assert.*;
import java.nio.charset.StandardCharsets;
import java.util.ArrayList;
import java.util.Collections;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import org.junit.Test;
import org.mizar.request.RequestCoordinator;

/** Runs the actual production coordinator with deterministic fake SDK callbacks, not business URLs. */
public class MizarRequestCoordinatorTest {
    private static final class FakeTransport implements RequestCoordinator.Transport {
        final List<RequestCoordinator.Listener> listeners = new ArrayList<>();
        final List<RequestCoordinator.Options> inputs = new ArrayList<>();
        int cancelled;
        @Override public RequestCoordinator.Call start(RequestCoordinator.Options options, RequestCoordinator.Listener listener) {
            inputs.add(options); listeners.add(listener); return () -> cancelled++;
        }
    }
    private static RequestCoordinator.Options options(String id, long timeout) {
        return new RequestCoordinator.Options(id, "https://fixture.invalid/item", "GET", Collections.emptyMap(), null, timeout);
    }
    private static String code(Map<String, Object> reply) { return (String) ((Map<?, ?>) reply.get("error")).get("code"); }
    // 保留 SDK 监听器，直接观察其缓冲区是否已解绑，不依赖 JVM 的回收时机。
    private static Object responseBuffer(RequestCoordinator.Listener listener) throws ReflectiveOperationException {
        java.lang.reflect.Field field = listener.getClass().getDeclaredField("body");
        field.setAccessible(true);
        return field.get(listener);
    }

    @Test public void completedTextReleasesBufferAndIgnoresReusedIdCallbacks() throws Exception {
        FakeTransport sdk = new FakeTransport(); List<Map<String,Object>> replies = new ArrayList<>();
        try (RequestCoordinator requests = new RequestCoordinator(sdk)) {
            requests.request(options("reuse", 0), replies::add);
            RequestCoordinator.Listener first = sdk.listeners.get(0);
            first.response(200, Collections.emptyMap(), "h2");
            assertNull(responseBuffer(first));
            byte[] bytes = "{\"商品\":\"🧧\"}".getBytes(StandardCharsets.UTF_8);
            for (byte octet : bytes) first.bytes(new byte[] {octet});
            assertNotNull(responseBuffer(first));
            first.succeeded();
            assertNull(responseBuffer(first));
            assertEquals("{\"商品\":\"🧧\"}", ((Map<?,?>) replies.get(0).get("data")).get("body"));

            requests.request(options("reuse", 0), replies::add);
            first.bytes(bytes); first.failed("NETWORK_ERROR"); first.succeeded();
            assertNull(responseBuffer(first));
            RequestCoordinator.Listener next = sdk.listeners.get(1);
            next.response(204, Collections.emptyMap(), "h2");
            next.bytes(new byte[0]); next.succeeded();
            assertEquals("", ((Map<?,?>) replies.get(1).get("data")).get("body"));
            assertEquals(2, replies.size());
        }
    }

    @Test public void binarySnapshotSurvivesReleaseAndCancellationDropsPartialBuffer() throws Exception {
        FakeTransport sdk = new FakeTransport(); List<Map<String,Object>> replies = new ArrayList<>();
        try (RequestCoordinator requests = new RequestCoordinator(sdk)) {
            RequestCoordinator.Options input = new RequestCoordinator.Options("bin", "https://fixture.invalid", "GET",
                    Collections.emptyMap(), null, 0, true, false, 65536, null, true, false, 0);
            requests.request(input, replies::add);
            RequestCoordinator.Listener first = sdk.listeners.get(0);
            first.response(200, Collections.emptyMap(), "h2");
            byte[] source = {0, -1, 42};
            first.bytes(source); source[0] = 1; first.succeeded();
            assertNull(responseBuffer(first));
            Map<?,?> data = (Map<?,?>) replies.get(0).get("data");
            assertArrayEquals(new byte[] {0, -1, 42}, (byte[]) data.get("bodyBytes"));
            assertEquals(3, data.get("receivedBytes"));
            requests.request(input, replies::add);
            RequestCoordinator.Listener second = sdk.listeners.get(1);
            second.response(200, Collections.emptyMap(), "h2");
            second.bytes(new byte[65536]); assertNotNull(responseBuffer(second));
            requests.cancel("bin");
            second.bytes(source); second.succeeded();
            assertNull(responseBuffer(second));
            assertEquals("CANCELLED", code(replies.get(1)));
            assertEquals(2, replies.size());
            requests.request(input, replies::add);
            RequestCoordinator.Listener empty = sdk.listeners.get(2);
            empty.response(204, Collections.emptyMap(), "h2"); empty.succeeded();
            Map<?,?> emptyData = (Map<?,?>) replies.get(2).get("data");
            assertArrayEquals(new byte[0], (byte[]) emptyData.get("bodyBytes"));
            assertEquals(0, emptyData.get("receivedBytes"));
        }
    }

    @Test public void actualStreamPublishesMeasuredChunksBeforeCompletionWithoutBufferedBody() throws Exception {
        FakeTransport sdk = new FakeTransport(); List<Map<String,Object>> events = new ArrayList<>(), replies = new ArrayList<>();
        try(RequestCoordinator requests = new RequestCoordinator(sdk)) {
            RequestCoordinator.Options input = new RequestCoordinator.Options("stream", "https://fixture.invalid", "GET", Collections.emptyMap(), null, 0, true, true, 100000);
            assertFalse(input.allowsRedirect("/other", 1)); requests.request(input, replies::add, events::add);
            sdk.listeners.get(0).response(503, Map.of("x-fixture","actual"), "h2"); sdk.listeners.get(0).bytes(new byte[70000]);
            assertNull(responseBuffer(sdk.listeners.get(0)));
            assertTrue(replies.isEmpty()); assertEquals(4, events.size()); assertEquals("headers", events.get(0).get("kind"));
            for(int i=1;i<events.size();i++){assertEquals(i,events.get(i).get("sequence"));assertTrue(((byte[])events.get(i).get("bytes")).length<=32768);}
            assertEquals(70000, events.get(3).get("receivedBytes")); sdk.listeners.get(0).succeeded();
            Map<?,?> result=(Map<?,?>)replies.get(0).get("data"); assertEquals(70000,result.get("receivedBytes"));assertFalse(result.containsKey("body"));assertEquals(503,result.get("statusCode"));
            sdk.listeners.get(0).bytes(new byte[]{1}); assertEquals(4,events.size());
        }
    }
    @Test public void streamCancellationQuotasAndMissingEventsNeverInventSuccessfulChunks() {
        FakeTransport sdk = new FakeTransport(); List<Map<String,Object>> events = new ArrayList<>(), replies = new ArrayList<>();
        try(RequestCoordinator requests = new RequestCoordinator(sdk)) {
            RequestCoordinator.Options input = new RequestCoordinator.Options("stream", "https://fixture.invalid", "GET", Collections.emptyMap(), null, 0, false, true, 3);
            requests.request(input,replies::add);assertEquals("UNSUPPORTED",code(replies.get(0)));assertEquals(0,sdk.inputs.size());replies.clear();
            requests.request(input,replies::add,events::add);sdk.listeners.get(0).response(200,Collections.emptyMap(),null);sdk.listeners.get(0).bytes(new byte[]{1,2,3});sdk.listeners.get(0).bytes(new byte[]{4});
            assertEquals("RESOURCE_EXHAUSTED",code(replies.get(0)));assertEquals(1,sdk.cancelled);assertEquals(2,events.size());sdk.listeners.get(0).succeeded();assertEquals(1,replies.size());
        }
    }

    @Test public void preservesAllMethodsAndSnapshotHeadersWithoutBodyForGetOrHead() {
        java.util.LinkedHashMap<String, String> headers = new java.util.LinkedHashMap<>(); headers.put("Authorization", "test-only");
        for (String method : new String[] {"GET", "HEAD", "POST", "PUT", "PATCH", "DELETE", "OPTIONS"}) {
            RequestCoordinator.Options input = new RequestCoordinator.Options(method, "https://fixture.invalid", method.toLowerCase(), headers,
                    method.equals("GET") || method.equals("HEAD") ? null : "body", 0);
            assertEquals(method, input.method);
            assertEquals(method.equals("GET") || method.equals("HEAD") ? null : "body", input.body);
            assertEquals("test-only", input.headers.get("Authorization"));
        }
        RequestCoordinator.Options input = options("copy", 0);
        assertThrows(UnsupportedOperationException.class, () -> input.headers.put("x", "y"));
    }

    @Test public void non2xxHeadersBodyAndRealProtocolAreResponsesNotErrors() {
        FakeTransport sdk = new FakeTransport(); List<Map<String, Object>> replies = new ArrayList<>();
        try (RequestCoordinator requests = new RequestCoordinator(sdk)) {
            requests.request(options("one", 0), replies::add);
            sdk.listeners.get(0).response(403, Map.of("content-type", "text/plain"), "h3");
            byte[] bytes = "拒绝".getBytes(StandardCharsets.UTF_8);
            sdk.listeners.get(0).bytes(new byte[] {bytes[0], bytes[1]});
            sdk.listeners.get(0).bytes(java.util.Arrays.copyOfRange(bytes, 2, bytes.length));
            sdk.listeners.get(0).succeeded(); sdk.listeners.get(0).failed("NETWORK_ERROR");
            assertEquals(1, replies.size()); assertEquals(0, requests.activeCount());
            Map<?, ?> data = (Map<?, ?>) replies.get(0).get("data");
            assertEquals(403, data.get("statusCode")); assertEquals("拒绝", data.get("body"));
            assertEquals(Map.of("content-type", "text/plain"), data.get("headers"));
            assertEquals(Map.of("backend", "cronet", "protocol", "h3"), data.get("transport"));
        }
    }

    @Test public void unknownNegotiatedProtocolRemainsNull() {
        FakeTransport sdk = new FakeTransport(); List<Map<String, Object>> replies = new ArrayList<>();
        try (RequestCoordinator requests = new RequestCoordinator(sdk)) {
            requests.request(options("one", 0), replies::add);
            sdk.listeners.get(0).response(204, Collections.emptyMap(), ""); sdk.listeners.get(0).succeeded();
            assertNull(((Map<?, ?>) ((Map<?, ?>) replies.get(0).get("data")).get("transport")).get("protocol"));
        }
    }

    @Test public void cancelIsIdempotentCancelsActualTaskAndIgnoresLateCallbacks() {
        FakeTransport sdk = new FakeTransport(); List<Map<String, Object>> replies = new ArrayList<>();
        try (RequestCoordinator requests = new RequestCoordinator(sdk)) {
            requests.request(options("one", 0), replies::add); requests.cancel("one"); requests.cancel("one"); requests.cancel("unknown");
            sdk.listeners.get(0).response(200, Collections.emptyMap(), "h2"); sdk.listeners.get(0).bytes(new byte[] {1}); sdk.listeners.get(0).succeeded();
            assertEquals(1, replies.size()); assertEquals("CANCELLED", code(replies.get(0))); assertEquals(1, sdk.cancelled);
        }
    }

    @Test public void totalDeadlineAlsoCoversBodyStreaming() throws Exception {
        FakeTransport sdk = new FakeTransport(); CountDownLatch settled = new CountDownLatch(1); List<Map<String, Object>> replies = Collections.synchronizedList(new ArrayList<>());
        try (RequestCoordinator requests = new RequestCoordinator(sdk)) {
            requests.request(options("one", 80), reply -> { replies.add(reply); settled.countDown(); });
            sdk.listeners.get(0).response(200, Collections.emptyMap(), "h2"); sdk.listeners.get(0).bytes(new byte[] {1});
            assertTrue(settled.await(2, TimeUnit.SECONDS)); assertEquals("TIMEOUT", code(replies.get(0)));
            assertNull(responseBuffer(sdk.listeners.get(0)));
            sdk.listeners.get(0).succeeded(); assertEquals(1, replies.size()); assertEquals(1, sdk.cancelled);
        }
    }

    @Test public void timeoutZeroDoesNotScheduleFrameworkDeadline() {
        FakeTransport sdk = new FakeTransport();
        java.util.concurrent.ScheduledThreadPoolExecutor noDeadline = new java.util.concurrent.ScheduledThreadPoolExecutor(1) {
            @Override public java.util.concurrent.ScheduledFuture<?> schedule(Runnable command, long delay, TimeUnit unit) { throw new AssertionError("must not set a deadline"); }
        };
        try (RequestCoordinator requests = new RequestCoordinator(sdk, noDeadline)) {
            requests.request(options("one", 0), ignored -> {}); assertEquals(1, requests.activeCount());
        }
    }

    @Test public void activeIdentityAndConcurrencyLimitRejectBeforeStartingSdk() {
        FakeTransport sdk = new FakeTransport(); List<Map<String, Object>> errors = new ArrayList<>();
        try (RequestCoordinator requests = new RequestCoordinator(sdk)) {
            for (int index = 0; index < RequestCoordinator.MAX_ACTIVE; index++) requests.request(options("r" + index, 0), ignored -> {});
            requests.request(options("r0", 0), errors::add); requests.request(options("overflow", 0), errors::add);
            assertEquals("INVALID_ARGUMENT", code(errors.get(0))); assertEquals("RESOURCE_EXHAUSTED", code(errors.get(1)));
            assertEquals(32, sdk.inputs.size()); requests.cancel("r0"); requests.request(options("next", 0), ignored -> {});
            assertEquals(33, sdk.inputs.size());
        }
        assertEquals(33, sdk.cancelled);
    }

    @Test public void byteLimitCancelsStreamAndDoesNotReturnTruncatedSuccess() throws Exception {
        FakeTransport sdk = new FakeTransport(); List<Map<String, Object>> replies = new ArrayList<>();
        try (RequestCoordinator requests = new RequestCoordinator(sdk)) {
            requests.request(options("large", 0), replies::add);
            sdk.listeners.get(0).response(200, Collections.emptyMap(), "h2");
            sdk.listeners.get(0).bytes(new byte[RequestCoordinator.MAX_RESPONSE_BYTES]); assertTrue(replies.isEmpty());
            sdk.listeners.get(0).bytes(new byte[] {1}); sdk.listeners.get(0).succeeded();
            assertNull(responseBuffer(sdk.listeners.get(0)));
            assertEquals(1, replies.size()); assertEquals("RESOURCE_EXHAUSTED", code(replies.get(0))); assertEquals(1, sdk.cancelled);
        }
    }

    @Test public void disposalCancelsAllAndNoNewSdkTasksStart() {
        FakeTransport sdk = new FakeTransport(); List<Map<String, Object>> replies = new ArrayList<>();
        RequestCoordinator requests = new RequestCoordinator(sdk);
        requests.request(options("one", 0), replies::add); requests.request(options("two", 0), replies::add);
        requests.close(); requests.close(); requests.request(options("three", 0), replies::add);
        assertEquals(3, replies.size()); for (Map<String, Object> reply : replies) assertEquals("CANCELLED", code(reply));
        assertEquals(2, sdk.inputs.size()); assertEquals(2, sdk.cancelled); assertEquals(0, requests.activeCount());
    }

    @Test public void cancellationBeforeSdkHandleIsReturnedStillCancelsHandle() {
        RequestCoordinator[] owner = new RequestCoordinator[1]; int[] cancellations = {0}; List<Map<String, Object>> replies = new ArrayList<>();
        owner[0] = new RequestCoordinator((options, listener) -> {
            owner[0].cancel(options.requestId); return () -> cancellations[0]++;
        });
        try (RequestCoordinator requests = owner[0]) {
            requests.request(options("race", 0), replies::add);
            assertEquals("CANCELLED", code(replies.get(0))); assertEquals(1, cancellations[0]);
        }
    }

    @Test public void sdkExceptionDoesNotLeakSensitiveUrlAndNeverReplaysRequest() {
        int[] starts = {0}; List<Map<String, Object>> replies = new ArrayList<>();
        try (RequestCoordinator requests = new RequestCoordinator((options, listener) -> { starts[0]++; throw new Exception("secret URL token and body"); })) {
            requests.request(options("failure", 0), replies::add);
            assertEquals("NETWORK_ERROR", code(replies.get(0))); assertFalse(replies.toString().contains("secret")); assertEquals(1, starts[0]);
        }
    }

    @Test public void deadConsumerCannotPreventOtherTaskCleanup() {
        FakeTransport sdk = new FakeTransport(); List<Map<String, Object>> replies = new ArrayList<>();
        RequestCoordinator requests = new RequestCoordinator(sdk);
        requests.request(options("dead", 0), ignored -> { throw new IllegalStateException("consumer"); }); requests.request(options("live", 0), replies::add);
        requests.close(); assertEquals(2, sdk.cancelled); assertEquals("CANCELLED", code(replies.get(0)));
    }

    @Test public void redirectsAreBoundedSameOriginReadOnlyAndDefaultPortEquivalent() {
        RequestCoordinator.Options input = new RequestCoordinator.Options("one", "https://fixture.invalid/item", "GET", Collections.emptyMap(), null, 0, true);
        assertTrue(input.allowsRedirect("/next", 1)); assertTrue(input.allowsRedirect("https://fixture.invalid:443/next", 5));
        assertFalse(input.allowsRedirect("https://fixture.invalid/next", 6));
        assertFalse(input.allowsRedirect("https://other.invalid/next", 1)); assertFalse(input.allowsRedirect("http://fixture.invalid/next", 1));
        assertFalse(input.allowsRedirect("https://fixture.invalid:444/next", 1)); assertFalse(input.allowsRedirect("https://a:b@fixture.invalid/next", 1));
        assertFalse(options("unmarked-get", 0).allowsRedirect("/next", 1));
        assertFalse(new RequestCoordinator.Options("options", input.url, "OPTIONS", Collections.emptyMap(), null, 0, true).allowsRedirect("/next", 1));
        for (String method : new String[] {"POST", "PUT", "PATCH", "DELETE"}) assertFalse(new RequestCoordinator.Options(method, input.url, method, Collections.emptyMap(), "write", 0).allowsRedirect("/next", 1));
    }

    @Test public void rejectsInvalidIdentitySchemeUserInfoTimeoutAndHeaderInjection() {
        assertThrows(IllegalArgumentException.class, () -> options("", 0)); assertThrows(IllegalArgumentException.class, () -> options("one", -1));
        assertThrows(IllegalArgumentException.class, () -> new RequestCoordinator.Options("one", "file:///tmp/x", "GET", Collections.emptyMap(), null, 0));
        assertThrows(IllegalArgumentException.class, () -> new RequestCoordinator.Options("one", "https://user:pass@fixture.invalid", "GET", Collections.emptyMap(), null, 0));
        assertThrows(IllegalArgumentException.class, () -> new RequestCoordinator.Options("one", "https://fixture.invalid", "GET", Map.of("x", "value\r\nAuthorization: bad"), null, 0));
        assertThrows(IllegalArgumentException.class, () -> new RequestCoordinator.Options("one", "https://fixture.invalid", "TRACE", Collections.emptyMap(), null, 0));
        assertThrows(IllegalArgumentException.class, () -> options("one", (long) Integer.MAX_VALUE + 1));
        assertThrows(IllegalArgumentException.class, () -> new RequestCoordinator.Options("one", "https://fixture.invalid:0", "GET", Collections.emptyMap(), null, 0));
        assertThrows(IllegalArgumentException.class, () -> new RequestCoordinator.Options("one", "https://fixture.invalid", "HEAD", Collections.emptyMap(), "", 0));
        for (String header : new String[] {"Host", "content-length", "Connection", "Transfer-Encoding"})
            assertThrows(IllegalArgumentException.class, () -> new RequestCoordinator.Options("one", "https://fixture.invalid", "GET", Map.of(header, "bad"), null, 0));
        assertThrows(IllegalArgumentException.class, () -> new RequestCoordinator.Options("one", "https://fixture.invalid", "GET", Map.of("x", "bad\u0000value"), null, 0));
    }
}
