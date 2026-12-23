// Derived from mizar MizarPermissionEventBus / MizarPermissionDialogPolicy (Copyright 2026 Mizar).
package org.mizar.playground;

import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.LinkedHashMap;
import java.util.List;
import java.util.Map;
import java.util.concurrent.atomic.AtomicLong;

/** Actual request lifecycle, not a fake system-dialog visibility or authorization result. */
final class PermissionRequestEvents {
    static final Hub HUB = new Hub();
    static final class Failure extends RuntimeException {
        final String code;
        Failure(String code, String message) { super(message); this.code = code; }
    }
    interface Listener { void event(String subscriptionId, long generation, String requestId, String phase, String[] permissions); }
    static boolean shouldConfirm(boolean granted, boolean dangerous, boolean rationale, boolean requestedBefore) {
        return !granted && dangerous && (rationale || !requestedBefore);
    }
    static boolean validId(String id) { return id != null && id.matches("permission-[A-Za-z0-9_.:-]{1,117}"); }
    static final class Entry {
        final Owner owner; final String id; final long generation;
        Entry(Owner owner, String id, long generation) { this.owner = owner; this.id = id; this.generation = generation; }
    }
    static final class Owner {
        private final Hub hub; private final Listener listener;
        private final Map<String, Entry> subscriptions = new LinkedHashMap<>();
        private boolean closed; private long generation;
        Owner(Hub hub, Listener listener) { this.hub = hub; this.listener = listener; }
        void start(String id) {
            synchronized (hub) {
                if (closed) throw new Failure("CANCELLED", "Permission event owner was disposed.");
                if (!validId(id)) throw new Failure("INVALID_ARGUMENT", "Invalid permission subscription id.");
                if (subscriptions.containsKey(id)) throw new Failure("INVALID_ARGUMENT", "Permission subscription is already active.");
                if (subscriptions.size() >= 16 || hub.size() >= 64 || generation == Long.MAX_VALUE) throw new Failure("RESOURCE_EXHAUSTED", "Permission event subscriptions exceed their budget.");
                subscriptions.put(id, new Entry(this, id, ++generation)); hub.owners.put(this, Boolean.TRUE);
            }
        }
        void stop(String id) {
            synchronized (hub) {
                if (!validId(id)) throw new Failure("INVALID_ARGUMENT", "Invalid permission subscription id.");
                subscriptions.remove(id); if (subscriptions.isEmpty()) hub.owners.remove(this);
            }
        }
        boolean active(String id, long value) {
            synchronized (hub) { Entry entry = subscriptions.get(id); return !closed && entry != null && entry.generation == value; }
        }
        void close() { synchronized (hub) { closed = true; subscriptions.clear(); hub.owners.remove(this); } }
    }
    static final class Hub {
        private final Map<Owner, Boolean> owners = new IdentityHashMap<>();
        private final AtomicLong sequence = new AtomicLong();
        Owner owner(Listener listener) { if (listener == null) throw new IllegalArgumentException(); return new Owner(this, listener); }
        private synchronized int size() { int total = 0; for (Owner owner : owners.keySet()) total += owner.subscriptions.size(); return total; }
        Request begin(String[] permissions, boolean confirmExpected) {
            List<String> names = new ArrayList<>();
            if (permissions != null) for (String name : permissions) {
                if (name == null || !name.matches("[A-Za-z][A-Za-z0-9_.]{0,159}")) throw new IllegalArgumentException("Invalid permission name");
                if (!names.contains(name)) names.add(name);
            }
            if (names.isEmpty() || names.size() > 32) throw new IllegalArgumentException("Invalid permission count");
            Request request = new Request(this, "permission-request-" + sequence.incrementAndGet(), names.toArray(new String[0]), confirmExpected);
            publish(request, "request"); return request;
        }
        void publish(Request request, String phase) {
            List<Entry> snapshot = new ArrayList<>();
            synchronized (this) { for (Owner owner : owners.keySet()) snapshot.addAll(owner.subscriptions.values()); }
            for (Entry entry : snapshot) if (entry.owner.active(entry.id, entry.generation)) {
                try { entry.owner.listener.event(entry.id, entry.generation, request.id, phase, request.permissions.clone()); }
                catch (RuntimeException ignored) { /* A consumer cannot prevent actual OS completion or peer delivery. */ }
            }
        }
    }
    static final class Request {
        private final Hub hub; final String id; private final String[] permissions; private final boolean confirmExpected;
        private boolean dispatched, confirmed, completed;
        Request(Hub hub, String id, String[] permissions, boolean confirmExpected) { this.hub = hub; this.id = id; this.permissions = permissions; this.confirmExpected = confirmExpected; }
        synchronized void dispatched() { if (!completed) dispatched = true; }
        void confirm() {
            synchronized (this) { if (completed || confirmed || !dispatched || !confirmExpected) return; confirmed = true; }
            hub.publish(this, "confirm");
        }
        void complete() {
            synchronized (this) { if (completed) return; completed = true; }
            hub.publish(this, "complete");
        }
    }
}
