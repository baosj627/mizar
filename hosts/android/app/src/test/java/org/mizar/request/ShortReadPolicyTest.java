package org.mizar.request;

import static org.junit.Assert.*;
import java.util.ArrayList;
import java.util.Map;
import org.chromium.net.QuicOptions;
import org.junit.Test;
import org.mizar.request.CronetRequestEngine.Pool;

public class ShortReadPolicyTest {
    private RequestCoordinator.Options request(String method, long timeout, boolean read, boolean stream, boolean binary, boolean cookies) {
        return new RequestCoordinator.Options("short", "https://fixture.invalid/item", method,
                null, null, timeout, read, stream, 1024, null, binary, cookies, 0);
    }

    private RequestCoordinator.Options conservative(String method, boolean read, boolean stream, boolean binary, boolean cookies) {
        return new RequestCoordinator.Options("slow", "https://fixture.invalid/item", method,
                null, null, 6000, read, stream, 1024, null, binary, cookies, 0, true);
    }

    @Test public void conservativePoolRequiresAnExplicitOrdinaryHttpsRead() {
        assertTrue(conservative("GET", true, false, false, false).conservativeTransport);
        assertTrue(conservative("head", true, false, false, false).conservativeTransport);
        assertFalse(conservative("GET", true, false, false, false).isShortRead());
        assertFalse(conservative("GET", false, false, false, false).conservativeTransport);
        for (String method : new String[] {"OPTIONS", "POST", "PUT", "DELETE", "PATCH"})
            assertFalse(conservative(method, true, false, false, false).conservativeTransport);
        assertFalse(conservative("GET", true, true, false, false).conservativeTransport);
        assertFalse(conservative("GET", true, false, true, false).conservativeTransport);
        assertFalse(conservative("GET", true, false, false, true).conservativeTransport);
        assertFalse(new RequestCoordinator.Options("plain", "http://fixture.invalid/", "GET",
                null, null, 6000, true, false, 1024, null, false, false, 0, true).conservativeTransport);
    }

    @Test public void cronetDoesNotDelayAvailableHttp2OrCapRegularHandshakes() {
        QuicOptions regular = CronetRequestEngine.quicOptions(Pool.REGULAR);
        assertEquals(Boolean.FALSE, regular.getDelayJobsWithAvailableSpdySession());
        assertEquals(Boolean.FALSE, regular.getRetryWithoutAltSvcOnQuicErrors());
        assertNull(regular.getCryptoHandshakeTimeoutSeconds());
        assertNull(regular.getPreCryptoHandshakeIdleTimeoutSeconds());
        assertNull(regular.getIdleConnectionTimeoutSeconds());
        assertNull(regular.getInitialBrokenServicePeriodSeconds());
        assertNull(regular.getIncreaseBrokenServicePeriodExponentially());
    }

    @Test public void onlyExplicitHttpsReadsUseBoundedHandshakeAndQuicRecovery() {
        for (long timeout : new long[] { 0, 10000, 10001, 15000, 60000 }) {
            var read = request("GET", timeout, true, false, false, false);
            Pool pool = CronetRequestEngine.poolFor(read);
            assertEquals(timeout == 10000 ? Pool.SHORT_READ : Pool.LONG_READ, pool);
            QuicOptions quic = CronetRequestEngine.quicOptions(pool);
            assertEquals(Boolean.FALSE, quic.getDelayJobsWithAvailableSpdySession());
            assertEquals(Boolean.TRUE, quic.getRetryWithoutAltSvcOnQuicErrors());
            assertEquals(Long.valueOf(2), quic.getPreCryptoHandshakeIdleTimeoutSeconds());
            assertEquals(Long.valueOf(3), quic.getCryptoHandshakeTimeoutSeconds());
            assertEquals(Long.valueOf(5), quic.getInitialBrokenServicePeriodSeconds());
            assertEquals(Boolean.TRUE, quic.getIncreaseBrokenServicePeriodExponentially());
            assertEquals(pool == Pool.SHORT_READ ? Long.valueOf(8) : null, quic.getIdleConnectionTimeoutSeconds());
            assertEquals(timeout, read.timeout);
        }
        assertEquals(Pool.LONG_READ, CronetRequestEngine.poolFor(request("head", 15000, true, false, false, false)));
        assertEquals(Pool.TCP_READ, CronetRequestEngine.poolFor(conservative("GET", true, false, false, false)));
        for (var excluded : new RequestCoordinator.Options[] {
                request("POST", 15000, true, false, false, false),
                request("GET", 15000, false, false, false, false),
                request("GET", 15000, true, true, false, false),
                request("GET", 15000, true, false, true, false),
                request("GET", 15000, true, false, false, true),
                new RequestCoordinator.Options("plain", "http://fixture.invalid/", "GET", null, null, 6000, true)
        }) assertEquals(Pool.REGULAR, CronetRequestEngine.poolFor(excluded));
    }

    @Test public void weakNetworkHintAppliesOnlyToTheCurrentReadAndNeverResendsWrites() {
        var calls = new ArrayList<RequestCoordinator.Options>();
        var replies = new ArrayList<Map<String, Object>>();
        try (var coordinator = new RequestCoordinator((options, listener) -> {
            calls.add(options);
            if (!options.replaySafe) listener.failed("NETWORK_ERROR");
            else {
                listener.response(200, Map.of(), options.conservativeTransport ? "h2" : "h3");
                listener.succeeded();
            }
            return () -> {};
        })) {
            coordinator.request(conservative("GET", true, false, false, false), replies::add);
            coordinator.request(request("GET", 6000, true, false, false, false), replies::add);
            coordinator.request(conservative("POST", false, false, false, false), replies::add);
            coordinator.request(conservative("GET", false, false, false, false), replies::add);
            assertEquals(4, calls.size());
            assertEquals(4, replies.size());
            assertEquals(Map.of("backend", "cronet", "protocol", "h2", "conservative", true),
                    ((Map<?, ?>) replies.get(0).get("data")).get("transport"));
            assertEquals(Map.of("backend", "cronet", "protocol", "h3"),
                    ((Map<?, ?>) replies.get(1).get("data")).get("transport"));
            for (int i = 2; i < 4; i++) {
                assertFalse(calls.get(i).conservativeTransport);
                assertEquals("NETWORK_ERROR", ((Map<?, ?>) replies.get(i).get("error")).get("code"));
            }
        }
    }

    @Test public void restrictShortIdlePoolToBoundedReads() {
        assertTrue(request("GET", 6000, true, false, false, false).isShortRead());
        assertTrue(request("head", 10000, true, false, false, false).isShortRead());
        assertFalse(request("GET", 0, true, false, false, false).isShortRead());
        assertFalse(request("GET", 10001, true, false, false, false).isShortRead());
        assertFalse(request("GET", 6000, false, false, false, false).isShortRead());
        assertFalse(request("POST", 6000, true, false, false, false).isShortRead());
        assertFalse(request("GET", 6000, true, true, false, false).isShortRead());
        assertFalse(request("GET", 6000, true, false, true, false).isShortRead());
        assertFalse(request("GET", 6000, true, false, false, true).isShortRead());
    }
}
