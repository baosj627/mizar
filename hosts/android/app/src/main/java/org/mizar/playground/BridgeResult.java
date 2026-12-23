package org.mizar.playground;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.concurrent.atomic.AtomicReference;
import java.util.function.Consumer;

/** Transport envelope shared by every exported method. No legacy callback signatures. */
final class BridgeResult {
    private BridgeResult() {}

    static Map<String, Object> success(Object data) {
        Map<String, Object> result = new LinkedHashMap<>();
        result.put("data", data);
        return result;
    }

    static Map<String, Object> failure(String code, String message) {
        Map<String, Object> error = new LinkedHashMap<>();
        error.put("code", code);
        error.put("message", message);
        Map<String, Object> result = success(null);
        result.put("error", error);
        return result;
    }

    static final class Once {
        private final AtomicBoolean completed = new AtomicBoolean();
        private final AtomicReference<Consumer<Map<String, Object>>> callback;

        Once(Consumer<Map<String, Object>> callback) {
            this.callback = new AtomicReference<>(callback);
        }

        void complete(Map<String, Object> result) {
            // Mark before calling out: even a throwing consumer must never be called again.
            if (completed.compareAndSet(false, true)) {
                // Native work may correctly retain this Once through late OS/I/O
                // completion. It must not retain a dead SDK callback/JS owner.
                Consumer<Map<String, Object>> consumer = callback.getAndSet(null);
                if (consumer != null) consumer.accept(result);
            }
        }
    }

    /** Atomic delivery/retirement boundary. No SDK private pointer inspection. */
    static final class Delivery {
        private boolean retired;
        synchronized boolean run(Runnable work) {
            if (retired) return false;
            work.run();
            return true;
        }
        synchronized void retire() { retired = true; }
        synchronized boolean alive() { return !retired; }
    }

    /** Weak exact-host identity; values never hold the weak key or strong owner. */
    static final class Hosts<K, O> {
        private static final class Key<K> extends java.lang.ref.WeakReference<K> {
            private final int identity;
            Key(K key, java.lang.ref.ReferenceQueue<K> queue) { super(key, queue); identity = System.identityHashCode(key); }
            @Override public int hashCode() { return identity; }
            @Override public boolean equals(Object other) {
                if (this == other) return true;
                Object key = get();
                return key != null && other instanceof Key && key == ((Key<?>)other).get();
            }
        }
        private static final class Host<O> {
            final Delivery delivery = new Delivery();
            final java.util.List<java.lang.ref.WeakReference<O>> owners = new java.util.ArrayList<>();
            boolean retired;
        }
        private final java.lang.ref.ReferenceQueue<K> collected = new java.lang.ref.ReferenceQueue<>();
        private final java.util.HashMap<Key<K>, Host<O>> hosts = new java.util.HashMap<>();
        private Host<O> get(K key) {
            if (key == null) throw new IllegalArgumentException("Host identity is required");
            java.lang.ref.Reference<? extends K> expired;
            while ((expired = collected.poll()) != null) hosts.remove(expired);
            Host<O> host = hosts.get(new Key<>(key, null));
            if (host == null) { host = new Host<>(); hosts.put(new Key<>(key, collected), host); }
            return host;
        }
        synchronized Delivery delivery(K key) { return get(key).delivery; }
        synchronized boolean attach(K key, O owner) {
            Host<O> host = get(key);
            if (host.retired) return false;
            host.owners.removeIf(reference -> reference.get() == null);
            host.owners.add(new java.lang.ref.WeakReference<>(owner));
            return true;
        }
        synchronized java.util.List<O> snapshot(K key) {
            java.util.List<O> owners = new java.util.ArrayList<>();
            Host<O> host = hosts.get(new Key<>(key, null));
            if (host == null || host.retired) return owners;
            host.owners.removeIf(reference -> reference.get() == null);
            for (java.lang.ref.WeakReference<O> reference : host.owners) {
                O owner = reference.get(); if (owner != null) owners.add(owner);
            }
            return owners;
        }
        java.util.List<O> retire(K key) {
            final Host<O> host;
            java.util.List<O> owners = new java.util.ArrayList<>();
            synchronized (this) {
                host = get(key); host.retired = true;
                for (java.lang.ref.WeakReference<O> reference : host.owners) {
                    O owner = reference.get(); if (owner != null) owners.add(owner);
                }
                host.owners.clear();
            }
            // Do not hold the registry lock while waiting for an already-live
            // delivery to finish. Every SDK call finishes before host destroy.
            host.delivery.retire();
            return owners;
        }
    }

    /** Tracks every in-flight bridge call, including work queued behind native I/O. */
    static final class Pending {
        private final java.util.concurrent.ConcurrentHashMap<Long, Once> calls = new java.util.concurrent.ConcurrentHashMap<>();
        private final java.util.concurrent.atomic.AtomicLong sequence = new java.util.concurrent.atomic.AtomicLong();
        private volatile boolean closed;

        Once track(Consumer<Map<String, Object>> callback) {
            long id = sequence.incrementAndGet();
            Once result = new Once(value -> {
                calls.remove(id);
                callback.accept(closed ? failure("CANCELLED", "Runtime disposed.") : value);
            });
            calls.put(id, result);
            if (closed) result.complete(failure("CANCELLED", "Runtime disposed."));
            return result;
        }

        void close() {
            closed = true;
            for (Once result : calls.values()) {
                try { result.complete(failure("CANCELLED", "Runtime disposed.")); }
                catch (RuntimeException ignored) { /* A dead callback cannot prevent cleanup of later calls. */ }
            }
            calls.clear();
        }
    }
}
