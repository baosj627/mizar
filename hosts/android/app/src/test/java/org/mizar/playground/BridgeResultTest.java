package org.mizar.playground;

import static org.junit.Assert.*;
import java.util.Map;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

public class BridgeResultTest {
    @Test public void successAlwaysHasDataEvenWhenNull() {
        Map<String, Object> result = BridgeResult.success(null);
        assertTrue(result.containsKey("data"));
        assertNull(result.get("data"));
        assertFalse(result.containsKey("error"));
    }

    @Test public void errorHasTypedCodeAndNullData() {
        Map<String, Object> result = BridgeResult.failure("STORAGE_ERROR", "failed");
        assertNull(result.get("data"));
        assertEquals("STORAGE_ERROR", ((Map<?, ?>) result.get("error")).get("code"));
        assertEquals("failed", ((Map<?, ?>) result.get("error")).get("message"));
    }

    @Test public void consumerIsCalledExactlyOnce() {
        AtomicInteger calls = new AtomicInteger();
        BridgeResult.Once once = new BridgeResult.Once(result -> calls.incrementAndGet());
        once.complete(BridgeResult.success("first"));
        once.complete(BridgeResult.failure("STORAGE_ERROR", "late"));
        assertEquals(1, calls.get());
    }

    @Test public void throwingConsumerIsNeverRetried() {
        AtomicInteger calls = new AtomicInteger();
        BridgeResult.Once once = new BridgeResult.Once(result -> {
            calls.incrementAndGet();
            throw new IllegalStateException("consumer");
        });
        try { once.complete(BridgeResult.success(null)); } catch (IllegalStateException expected) { }
        once.complete(BridgeResult.failure("STORAGE_ERROR", "late"));
        assertEquals(1, calls.get());
    }

    @Test public void disposalCancelsQueuedAndActiveCallsExactlyOnce() {
        BridgeResult.Pending pending = new BridgeResult.Pending();
        java.util.List<Map<String, Object>> replies = new java.util.ArrayList<>();
        BridgeResult.Once first = pending.track(replies::add);
        BridgeResult.Once second = pending.track(replies::add);
        pending.close(); pending.close();
        first.complete(BridgeResult.success("late success")); second.complete(BridgeResult.success("late queued work"));
        assertEquals(2, replies.size());
        for (Map<String, Object> reply : replies) assertEquals("CANCELLED", ((Map<?, ?>) reply.get("error")).get("code"));
        pending.track(replies::add).complete(BridgeResult.success("after disposal"));
        assertEquals(3, replies.size());
        assertEquals("CANCELLED", ((Map<?, ?>) replies.get(2).get("error")).get("code"));
    }

    @Test public void completedCallsAreNotCancelledAndDeadConsumersDoNotBlockCleanup() {
        BridgeResult.Pending pending = new BridgeResult.Pending();
        AtomicInteger successes = new AtomicInteger(); AtomicInteger cancellations = new AtomicInteger();
        pending.track(reply -> successes.incrementAndGet()).complete(BridgeResult.success(null));
        pending.track(reply -> { throw new IllegalStateException("dead runtime"); });
        pending.track(reply -> cancellations.incrementAndGet());
        pending.close();
        assertEquals(1, successes.get()); assertEquals(1, cancellations.get());
    }
}
