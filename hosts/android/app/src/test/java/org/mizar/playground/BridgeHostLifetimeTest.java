package org.mizar.playground;

import static org.junit.Assert.*;
import java.util.ArrayList;
import java.util.List;
import java.util.Map;
import java.util.concurrent.CountDownLatch;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.Future;
import java.util.concurrent.TimeUnit;
import java.util.concurrent.TimeoutException;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicInteger;
import org.junit.Test;

/** Executes the production bridge policy, not an emulated SDK native pointer. */
public class BridgeHostLifetimeTest {
    private static String code(Map<String, Object> reply) {
        return (String)((Map<?, ?>)reply.get("error")).get("code");
    }
    private static void await(CountDownLatch latch) {
        try { assertTrue(latch.await(2, TimeUnit.SECONDS)); }
        catch (InterruptedException error) { Thread.currentThread().interrupt(); throw new AssertionError(error); }
    }

    @Test public void liveDeliveryWorksAndRetiredHostCannotEmitOrReply() {
        BridgeResult.Delivery delivery = new BridgeResult.Delivery();
        AtomicInteger calls = new AtomicInteger();
        assertTrue(delivery.alive());
        assertTrue(delivery.run(calls::incrementAndGet));
        delivery.retire(); delivery.retire();
        assertFalse(delivery.alive());
        assertFalse(delivery.run(calls::incrementAndGet));
        assertEquals(1, calls.get());
    }

    @Test public void oldHostRetirementCannotRetireAnEqualButDistinctNewContext() {
        final class Context {
            @Override public boolean equals(Object other) { return other instanceof Context; }
            @Override public int hashCode() { return 1; }
        }
        Context oldContext = new Context(), newContext = new Context();
        Object oldOwner = new Object(), newOwner = new Object();
        BridgeResult.Hosts<Context, Object> hosts = new BridgeResult.Hosts<>();
        assertTrue(hosts.attach(oldContext, oldOwner)); assertTrue(hosts.attach(newContext, newOwner));
        assertNotSame(hosts.delivery(oldContext), hosts.delivery(newContext));
        assertEquals(java.util.Collections.singletonList(oldOwner), hosts.retire(oldContext));
        assertFalse(hosts.delivery(oldContext).alive());
        assertTrue(hosts.delivery(newContext).alive());
        assertTrue(hosts.retire(oldContext).isEmpty());
        assertEquals(java.util.Collections.singletonList(newOwner), hosts.retire(newContext));
    }

    @Test public void lazyModuleCreatedAfterRetirementCannotResurrectDelivery() {
        BridgeResult.Hosts<Object, Object> hosts = new BridgeResult.Hosts<>();
        Object context = new Object();
        assertTrue(hosts.retire(context).isEmpty());
        assertFalse(hosts.attach(context, new Object()));
        assertFalse(hosts.delivery(context).alive());
        assertFalse(hosts.delivery(context).run(() -> fail("dead SDK call")));
    }

    @Test public void retirementWaitsForAnAcceptedSdkCallBeforeDestroyCanProceed() throws Exception {
        BridgeResult.Delivery delivery = new BridgeResult.Delivery();
        CountDownLatch entered = new CountDownLatch(1), release = new CountDownLatch(1), attempted = new CountDownLatch(1);
        AtomicBoolean invocationFinished = new AtomicBoolean();
        ExecutorService workers = Executors.newFixedThreadPool(2);
        try {
            Future<?> invocation = workers.submit(() -> delivery.run(() -> {
                entered.countDown(); await(release); invocationFinished.set(true);
            }));
            await(entered);
            Future<?> retired = workers.submit(() -> { attempted.countDown(); delivery.retire(); assertTrue(invocationFinished.get()); });
            await(attempted);
            try { retired.get(50, TimeUnit.MILLISECONDS); fail("retirement crossed an active SDK call"); }
            catch (TimeoutException expected) { }
            release.countDown(); invocation.get(2, TimeUnit.SECONDS); retired.get(2, TimeUnit.SECONDS);
            assertFalse(delivery.alive());
        } finally { release.countDown(); workers.shutdownNow(); assertTrue(workers.awaitTermination(2, TimeUnit.SECONDS)); }
    }

    @Test public void retiringContextDoesNotHoldRegistryWhileAwaitingItsDelivery() throws Exception {
        BridgeResult.Hosts<Object, Object> hosts = new BridgeResult.Hosts<>();
        Object oldContext = new Object(), newContext = new Object();
        BridgeResult.Delivery delivery = hosts.delivery(oldContext);
        CountDownLatch entered = new CountDownLatch(1), release = new CountDownLatch(1), attempted = new CountDownLatch(1);
        ExecutorService workers = Executors.newFixedThreadPool(3);
        try {
            Future<?> invocation = workers.submit(() -> delivery.run(() -> { entered.countDown(); await(release); }));
            await(entered);
            Future<?> retired = workers.submit(() -> { attempted.countDown(); hosts.retire(oldContext); });
            await(attempted);
            try { retired.get(50, TimeUnit.MILLISECONDS); fail("host retired before delivery finished"); }
            catch (TimeoutException expected) { }
            assertTrue(workers.submit(() -> hosts.delivery(newContext).alive()).get(2, TimeUnit.SECONDS));
            release.countDown(); invocation.get(2, TimeUnit.SECONDS); retired.get(2, TimeUnit.SECONDS);
        } finally { release.countDown(); workers.shutdownNow(); assertTrue(workers.awaitTermination(2, TimeUnit.SECONDS)); }
    }

    @Test public void aliveExplicitDisposeAcknowledgesSuccessAndCancelsOtherCallsOnce() {
        BridgeResult.Delivery delivery = new BridgeResult.Delivery();
        BridgeResult.Pending pending = new BridgeResult.Pending();
        List<Map<String, Object>> cancelled = new ArrayList<>(), acknowledgements = new ArrayList<>();
        BridgeResult.Once work = pending.track(reply -> delivery.run(() -> cancelled.add(reply)));
        // The dispose ACK is deliberately not a member of Pending.close().
        BridgeResult.Once dispose = new BridgeResult.Once(reply -> delivery.run(() -> acknowledgements.add(reply)));
        pending.close(); dispose.complete(BridgeResult.success(null));
        work.complete(BridgeResult.success("late")); dispose.complete(BridgeResult.success("duplicate"));
        assertEquals(1, cancelled.size()); assertEquals("CANCELLED", code(cancelled.get(0)));
        assertEquals(1, acknowledgements.size()); assertFalse(acknowledgements.get(0).containsKey("error"));
        assertTrue(delivery.alive()); // Logical dispose is not SDK host destruction.
    }

    @Test public void deadDeliveryStillSettlesLocalPendingAndCannotFakeNativeWorkCompletion() {
        BridgeResult.Delivery delivery = new BridgeResult.Delivery();
        BridgeResult.Pending pending = new BridgeResult.Pending();
        AtomicInteger localSettlements = new AtomicInteger(), sdkCalls = new AtomicInteger();
        AtomicBoolean physicalPending = new AtomicBoolean(true);
        BridgeResult.Once request = pending.track(reply -> {
            localSettlements.incrementAndGet(); assertEquals("CANCELLED", code(reply)); delivery.run(sdkCalls::incrementAndGet);
        });
        delivery.retire(); pending.close(); pending.close();
        assertEquals(1, localSettlements.get()); assertEquals(0, sdkCalls.get());
        assertTrue(physicalPending.get()); // Only the real OS/I/O finally owns this transition.
        physicalPending.set(false); request.complete(BridgeResult.success("late actual native completion"));
        assertEquals(1, localSettlements.get()); assertEquals(0, sdkCalls.get());
        pending.track(reply -> delivery.run(sdkCalls::incrementAndGet)).complete(BridgeResult.success(null));
        assertEquals(0, sdkCalls.get());
    }

    @Test public void reentrantRegistryAndDeliveryUseTheSameExactHostWithoutDeadlock() {
        BridgeResult.Hosts<Object, Object> hosts = new BridgeResult.Hosts<>();
        Object context = new Object(), owner = new Object();
        assertTrue(hosts.attach(context, owner));
        BridgeResult.Delivery delivery = hosts.delivery(context);
        assertTrue(delivery.run(() -> {
            assertSame(delivery, hosts.delivery(context));
            assertEquals(java.util.Collections.singletonList(owner), hosts.retire(context));
        }));
        assertFalse(delivery.alive());
    }

    @Test public void callbackFailureDoesNotReopenDeliveryOrCauseRetry() {
        BridgeResult.Delivery delivery = new BridgeResult.Delivery();
        AtomicInteger attempts = new AtomicInteger();
        BridgeResult.Once once = new BridgeResult.Once(reply -> delivery.run(() -> { attempts.incrementAndGet(); throw new IllegalStateException("SDK consumer"); }));
        try { once.complete(BridgeResult.success(null)); fail("expected consumer exception"); } catch (IllegalStateException expected) { }
        once.complete(BridgeResult.success("late"));
        delivery.retire();
        assertFalse(delivery.run(attempts::incrementAndGet)); assertEquals(1, attempts.get());
    }
}
