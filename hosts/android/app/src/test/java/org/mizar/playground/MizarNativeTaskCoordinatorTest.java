package org.mizar.playground;

import org.junit.Test;
import org.mizar.tasks.NativeTaskCoordinator;
import java.util.Collections;
import java.util.List;
import java.util.ArrayList;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.atomic.AtomicInteger;
import java.util.concurrent.atomic.AtomicReference;
import static org.junit.Assert.*;

/** Real production worker/deadline/cancellation code, with no external side effects. */
public class MizarNativeTaskCoordinatorTest {
    private static String error(Map<String, Object> reply) { return (String)((Map<?, ?>)reply.get("error")).get("code"); }
    private static void await(CountDownLatch latch) throws Exception { assertTrue("native worker did not settle", latch.await(3, TimeUnit.SECONDS)); }
    private static void ignoreInterruptUntil(CountDownLatch latch) { boolean done = false; while (!done) { try { latch.await(); done = true; } catch (InterruptedException ignored) {} } }
    @Test public void cancellationRetainsRunningSlotAndIdentityUntilActualFinally() throws Exception {
        NativeTaskCoordinator pool = new NativeTaskCoordinator(1, 1); CountDownLatch started = new CountDownLatch(1), release = new CountDownLatch(1), cancelled = new CountDownLatch(1), queuedDone = new CountDownLatch(1);
        AtomicReference<Map<String, Object>> first = new AtomicReference<>(), duplicate = new AtomicReference<>(), overflow = new AtomicReference<>(); AtomicInteger effects = new AtomicInteger();
        try {
            pool.submit("first", 0, control -> { started.countDown(); ignoreInterruptUntil(release); control.check(); effects.incrementAndGet(); return null; }, reply -> { first.set(reply); cancelled.countDown(); });
            await(started); pool.cancel("first"); await(cancelled); assertEquals("CANCELLED", error(first.get()));
            assertEquals(1, pool.stats().get("running"));
            pool.submit("first", 0, control -> null, duplicate::set); assertEquals("INVALID_ARGUMENT", error(duplicate.get()));
            pool.submit("queued", 0, control -> { effects.incrementAndGet(); return null; }, reply -> queuedDone.countDown());
            pool.submit("overflow", 0, control -> null, overflow::set); assertEquals("RESOURCE_EXHAUSTED", error(overflow.get()));
            assertEquals(0, effects.get()); release.countDown(); await(queuedDone); assertEquals(1, effects.get());
        } finally { release.countDown(); pool.close(); }
    }
    @Test public void queuedCancellationNeverStartsAndPreservesFifo() throws Exception {
        NativeTaskCoordinator pool = new NativeTaskCoordinator(1, 3); CountDownLatch started = new CountDownLatch(1), release = new CountDownLatch(1), done = new CountDownLatch(2); List<String> order = Collections.synchronizedList(new ArrayList<>());
        try {
            pool.submit("running", 0, control -> { started.countDown(); release.await(); return null; }, reply -> {}); await(started);
            pool.submit("cancelled", 0, control -> { order.add("never"); return null; }, reply -> assertEquals("CANCELLED", error(reply)));
            pool.submit("second", 0, control -> { order.add("second"); return null; }, reply -> done.countDown());
            pool.cancel("cancelled"); pool.submit("third", 0, control -> { order.add("third"); return null; }, reply -> done.countDown());
            release.countDown(); await(done); assertEquals(java.util.Arrays.asList("second", "third"), order);
        } finally { release.countDown(); pool.close(); }
    }
    @Test public void totalDeadlineIncludesQueueWait() throws Exception {
        NativeTaskCoordinator pool = new NativeTaskCoordinator(1, 2); CountDownLatch started = new CountDownLatch(1), release = new CountDownLatch(1), expired = new CountDownLatch(1); AtomicInteger effects = new AtomicInteger(); AtomicReference<Map<String, Object>> result = new AtomicReference<>();
        try {
            pool.submit("hold", 0, control -> { started.countDown(); release.await(); return null; }, reply -> {}); await(started);
            pool.submit("timed", 20, control -> { effects.incrementAndGet(); return null; }, reply -> { result.set(reply); expired.countDown(); });
            await(expired); assertEquals("TIMEOUT", error(result.get())); assertEquals(0, effects.get());
        } finally { release.countDown(); pool.close(); }
    }
    @Test public void cancellationCannotClaimRollbackAfterCommitBoundary() throws Exception {
        NativeTaskCoordinator pool = new NativeTaskCoordinator(1, 1); CountDownLatch committing = new CountDownLatch(1), release = new CountDownLatch(1), done = new CountDownLatch(1), cancelStarted = new CountDownLatch(1); AtomicReference<Map<String, Object>> reply = new AtomicReference<>();
        try {
            pool.submit("commit", 0, control -> { control.commit(() -> { committing.countDown(); release.await(); }); return "committed"; }, result -> { reply.set(result); done.countDown(); });
            await(committing); Thread cancellation = new Thread(() -> { cancelStarted.countDown(); pool.cancel("commit"); }); cancellation.start(); await(cancelStarted); release.countDown(); await(done); cancellation.join(3000);
            assertFalse(cancellation.isAlive()); assertFalse(reply.get().containsKey("error")); assertEquals("committed", reply.get().get("data"));
        } finally { release.countDown(); pool.close(); }
    }
    @Test public void workerInterruptedBeforeCancelReturnsKeepsOriginalReason() throws Exception {
        NativeTaskCoordinator pool = new NativeTaskCoordinator(1, 1);
        CountDownLatch started = new CountDownLatch(1), replied = new CountDownLatch(1);
        AtomicReference<Map<String, Object>> result = new AtomicReference<>();
        AtomicInteger deliveries = new AtomicInteger();
        try {
            pool.submit("interrupted", 0, control -> {
                // 阻止取消方先结算，稳定覆盖工作线程从 await 中断后先回调的顺序。
                control.bindCancellation(() -> {
                    try { assertTrue(replied.await(3, TimeUnit.SECONDS)); }
                    catch (InterruptedException e) { throw new AssertionError(e); }
                });
                started.countDown();
                new CountDownLatch(1).await();
                return null;
            }, reply -> { result.set(reply); deliveries.incrementAndGet(); replied.countDown(); });
            await(started);
            pool.cancel("interrupted");
            assertEquals("CANCELLED", error(result.get()));
            assertEquals(1, deliveries.get());
            assertEquals(1L, pool.stats().get("cancelled"));
            assertEquals(0L, pool.stats().get("failed"));
        } finally { pool.close(); }
    }
    @Test public void teardownOnlyCancelsItsOwnRuntimeAndRejectsNewWork() throws Exception {
        NativeTaskCoordinator first = new NativeTaskCoordinator(1, 1), second = new NativeTaskCoordinator(1, 1); CountDownLatch started = new CountDownLatch(1), stopped = new CountDownLatch(1), secondDone = new CountDownLatch(1); AtomicReference<Map<String, Object>> rejected = new AtomicReference<>();
        try {
            first.submit("shared-id", 0, control -> { started.countDown(); new CountDownLatch(1).await(); return null; }, reply -> { assertEquals("CANCELLED", error(reply)); stopped.countDown(); }); await(started); first.close(); await(stopped);
            first.submit("later", 0, control -> null, rejected::set); assertEquals("CANCELLED", error(rejected.get()));
            second.submit("shared-id", 0, control -> "other owner", reply -> { assertEquals("other owner", reply.get("data")); secondDone.countDown(); }); await(secondDone);
            assertEquals(true, first.stats().get("disposed"));
        } finally { first.close(); second.close(); }
    }
    @Test public void throwingConsumerDoesNotPreventLaterWorker() throws Exception {
        NativeTaskCoordinator pool = new NativeTaskCoordinator(1, 2); CountDownLatch done = new CountDownLatch(1);
        try { pool.submit("dead", 0, control -> null, reply -> { throw new IllegalStateException("consumer closed"); }); pool.submit("next", 0, control -> null, reply -> done.countDown()); await(done); }
        finally { pool.close(); }
    }
    @Test public void assignedStartupWorkersAreNotMisreportedAsExtraQueueEntries() throws Exception {
        NativeTaskCoordinator pool = new NativeTaskCoordinator(); CountDownLatch release = new CountDownLatch(1);
        try {
            // ThreadPoolExecutor assigns four firstTask slots immediately. Its
            // threads cannot enter production Entry.run while this monitor is
            // held, making the former pending=36 defect deterministic.
            synchronized (pool) {
                for (int index = 0; index < 36; index++) pool.submit("startup-" + index, 0, control -> { release.await(); return null; }, reply -> {});
                assertEquals(32, pool.stats().get("pending")); assertEquals(4, pool.stats().get("running"));
                pool.cancel("startup-4");
                assertEquals(31, pool.stats().get("pending")); assertEquals(4, pool.stats().get("running"));
                pool.submit("replacement", 0, control -> { release.await(); return null; }, reply -> {});
                assertEquals(32, pool.stats().get("pending")); assertEquals(4, pool.stats().get("running"));
            }
        } finally { release.countDown(); pool.close(); }
    }
}
