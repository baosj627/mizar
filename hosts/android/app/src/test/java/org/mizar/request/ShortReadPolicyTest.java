package org.mizar.request;

import static org.junit.Assert.*;
import org.junit.Test;

public class ShortReadPolicyTest {
    private RequestCoordinator.Options request(String method, long timeout, boolean read, boolean stream, boolean binary, boolean cookies) {
        return new RequestCoordinator.Options("short", "https://fixture.invalid/item", method,
                null, null, timeout, read, stream, 1024, null, binary, cookies, 0);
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
