// Adapted from Mizar's MizarCoroutineModule/MizarCoroutineTaskControl.
// Copyright 2026 Mizar. Retains bounded native workers, task-local
// cancellation and owner teardown; Mizar changes runtime isolation, typed results,
// total deadlines and commit-aware completion. No business paths/tasks are copied.
package org.mizar.tasks;

import java.util.ArrayList;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ArrayBlockingQueue;
import java.util.concurrent.RejectedExecutionException;
import java.util.concurrent.ScheduledExecutorService;
import java.util.concurrent.ScheduledFuture;
import java.util.concurrent.ScheduledThreadPoolExecutor;
import java.util.concurrent.ThreadPoolExecutor;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;

public final class NativeTaskCoordinator implements AutoCloseable {
    public interface Work { Object run(Control control) throws Exception; }
    public interface Commit { void run() throws Exception; }
    public static final class Control {
        // 先发布取消原因，再中断线程。被中断的工作可能比 cancel() 更早抵达 finish()。
        private volatile String cancelled;
        private boolean committed;
        private Thread worker;
        private Runnable interrupt;
        synchronized void begin() throws TaskFailure { check(); worker = Thread.currentThread(); }
        synchronized void end() { worker = null; interrupt = null; }
        public synchronized void check() throws TaskFailure { if (cancelled != null) throw new TaskFailure(cancelled, "Native task cancelled before completion."); }
        public synchronized void bindCancellation(Runnable value) throws TaskFailure { check(); interrupt = value; }
        public synchronized void unbindCancellation() { interrupt = null; }
        /** No cancellation may report rollback once the actual COMMIT has succeeded. */
        public synchronized void commit(Commit action) throws Exception { check(); action.run(); committed = true; }
        private synchronized boolean cancel(String code) {
            if (committed) return false;
            if (cancelled == null) cancelled = code;
            if (worker != null && worker != Thread.currentThread()) worker.interrupt();
            if (interrupt != null) { try { interrupt.run(); } catch (RuntimeException ignored) {} interrupt = null; }
            return true;
        }
        private synchronized void resolve(Commit completion) throws Exception { check(); completion.run(); }
    }
    private final ThreadPoolExecutor executor;
    private final ScheduledExecutorService deadlines;
    private final Map<String, Entry> tasks = new LinkedHashMap<>();
    private long succeeded, failed, cancelled;
    private boolean disposed;
    public NativeTaskCoordinator() { this(4, 32); }
    public NativeTaskCoordinator(int workers, int pending) {
        executor = new ThreadPoolExecutor(workers, workers, 30, TimeUnit.SECONDS, new ArrayBlockingQueue<>(pending), runnable -> {
            Thread thread = new Thread(runnable, "MizarNativeTask"); thread.setDaemon(true); return thread;
        }, new ThreadPoolExecutor.AbortPolicy());
        ScheduledThreadPoolExecutor timer = new ScheduledThreadPoolExecutor(1, runnable -> { Thread thread = new Thread(runnable, "MizarNativeTaskDeadline"); thread.setDaemon(true); return thread; });
        // A completed 24-day deadline must not retain the old task's payload.
        timer.setRemoveOnCancelPolicy(true); deadlines = timer;
    }
    public void submit(String id, long timeout, Work work, Consumer<Map<String, Object>> callback) {
        Entry entry = new Entry(id, work, callback);
        Map<String, Object> rejected = null;
        synchronized (this) {
            if (disposed) rejected = failure("CANCELLED", "Runtime disposed.");
            else if (tasks.containsKey(id)) rejected = failure("INVALID_ARGUMENT", "Task identity is already active.");
            else {
                tasks.put(id, entry);
                try {
                    if (timeout > 0) entry.deadline = deadlines.schedule(() -> cancel(entry, "TIMEOUT"), timeout, TimeUnit.MILLISECONDS);
                    executor.execute(entry);
                } catch (RejectedExecutionException error) {
                    tasks.remove(id); if (entry.deadline != null) entry.deadline.cancel(false);
                    rejected = failure("RESOURCE_EXHAUSTED", "Native task queue is full.");
                }
            }
        }
        if (rejected != null) deliver(callback, rejected);
    }
    public void cancel(String id) { Entry entry; synchronized (this) { entry = tasks.get(id); } if (entry != null) cancel(entry, "CANCELLED"); }
    private void cancel(Entry entry, String code) {
        if (!entry.control.cancel(code)) return;
        synchronized (this) {
            if (tasks.get(entry.id) != entry || entry.delivered) return;
            if (!entry.started && executor.remove(entry)) tasks.remove(entry.id);
        }
        finish(entry, failure(code, "Native task " + ("TIMEOUT".equals(code) ? "timed out." : "cancelled.")), code);
    }
    public synchronized Map<String, Object> stats() {
        // A firstTask/dequeued task already owns a worker slot even when its
        // thread is still waiting to enter Entry.run under this monitor. Do not
        // count those assigned jobs as queue entries (which could report 36
        // pending against the real 32-entry queue). Accepted map membership is
        // retained until finally; queued cancellation removes both under this
        // monitor. A worker may dequeue between reads, which only makes this
        // snapshot briefly undercount assignments, never exceed real capacity.
        int pending = executor.getQueue().size();
        int running = tasks.size() - pending;
        Map<String, Object> data = new LinkedHashMap<>(); data.put("pending", pending); data.put("running", running); data.put("succeeded", succeeded); data.put("failed", failed); data.put("cancelled", cancelled); data.put("disposed", disposed); data.put("backend", "android-threadpool"); return data;
    }
    @Override public void close() {
        ArrayList<Entry> owned; synchronized (this) { if (disposed) return; disposed = true; owned = new ArrayList<>(tasks.values()); }
        for (Entry entry : owned) cancel(entry, "CANCELLED");
        // Cooperative jobs retain their slots and cleanup; shutdownNow would drop queued jobs without finally.
        executor.shutdown(); deadlines.shutdown();
    }
    private void finish(Entry entry, Map<String, Object> reply, String error) {
        synchronized (this) {
            if (entry.delivered) return;
            // 已提交的任务不会写入取消原因。其余任务即使从 await/IO 抛出异常，
            // 也按首个取消原因结算一次，不把中断误报为存储故障。
            String reason = entry.control.cancelled;
            if (reason != null && !reason.equals(error)) {
                error = reason;
                reply = failure(reason, "Native task cancelled before completion.");
            }
            entry.delivered = true; if (entry.deadline != null) entry.deadline.cancel(false);
            if (error == null) succeeded++; else if ("CANCELLED".equals(error)) cancelled++; else failed++;
        }
        deliver(entry.callback, reply);
    }
    private final class Entry implements Runnable {
        final String id; final Work work; final Consumer<Map<String, Object>> callback; final Control control = new Control();
        boolean started, delivered; ScheduledFuture<?> deadline;
        Entry(String id, Work work, Consumer<Map<String, Object>> callback) { this.id = id; this.work = work; this.callback = callback; }
        @Override public void run() {
            synchronized (NativeTaskCoordinator.this) { if (tasks.get(id) != this) return; started = true; }
            try {
                control.begin(); Object result = work.run(control);
                control.resolve(() -> finish(this, success(result), null));
            } catch (TaskFailure error) { finish(this, failure(error.code, error.getMessage()), error.code); }
            catch (OutOfMemoryError error) { finish(this, failure("RESOURCE_EXHAUSTED", "Native task memory budget exhausted."), "RESOURCE_EXHAUSTED"); }
            catch (Exception | LinkageError error) { finish(this, failure("STORAGE_ERROR", "Native task failed."), "STORAGE_ERROR"); }
            finally {
                control.end(); Thread.interrupted();
                synchronized (NativeTaskCoordinator.this) { if (tasks.get(id) == this) tasks.remove(id); }
            }
        }
    }
    public static Map<String, Object> success(Object value) { Map<String, Object> reply = new LinkedHashMap<>(); reply.put("data", value); return reply; }
    public static Map<String, Object> failure(String code, String message) { Map<String, Object> error = new LinkedHashMap<>(); error.put("code", code); error.put("message", message); Map<String, Object> reply = success(null); reply.put("error", error); return reply; }
    private static void deliver(Consumer<Map<String, Object>> callback, Map<String, Object> reply) { try { callback.accept(reply); } catch (RuntimeException ignored) { /* A dead consumer cannot prevent task cleanup. */ } }
}
