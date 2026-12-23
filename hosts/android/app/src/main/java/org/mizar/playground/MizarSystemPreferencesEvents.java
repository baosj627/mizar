package org.mizar.playground;

import java.util.*;

/** Actual configuration snapshots with runtime-owned, bounded observers; no page event or polling. */
final class MizarSystemPreferencesEvents implements AutoCloseable {
    static final Set<String> OPERATIONS = Collections.unmodifiableSet(new LinkedHashSet<>(Arrays.asList(
            "getSystemPreferences", "startSystemPreferencesListener", "stopSystemPreferencesListener")));
    interface Source {
        Map<String, Object> read(long timestamp);
        void start(Runnable refresh);
        void stop();
    }
    interface Clock { long now(); }
    interface Sink { void emit(Owner owner, String id, long generation, Map<String, Object> snapshot); }
    static final class Failure extends Exception {
        final String code;
        Failure(String code, String message) { super(message); this.code = code; }
    }
    private final Source source;
    private final Clock clock;
    private final Set<Owner> owners = new LinkedHashSet<>();
    private boolean observing, closed;
    private Map<String, Object> previous;
    MizarSystemPreferencesEvents(Source source, Clock clock) { this.source = source; this.clock = clock; }
    static String arguments(String action, Map<String, Object> args) throws Failure {
        if (args == null || !OPERATIONS.contains(action)) throw invalid();
        if ("getSystemPreferences".equals(action)) { if (!args.isEmpty()) throw invalid(); return null; }
        if (args.size() != 1 || !(args.get("subscriptionId") instanceof String)) throw invalid();
        String id = (String)args.get("subscriptionId"); if (!validId(id)) throw invalid(); return id;
    }
    private static boolean validId(String id) { return id != null && id.matches("[A-Za-z0-9_.:-]{1,128}"); }
    private static Failure invalid() { return new Failure("INVALID_ARGUMENT", "Invalid system preference arguments."); }
    synchronized Map<String, Object> snapshot() throws Failure {
        if (closed) throw new Failure("CANCELLED", "System preference host disposed.");
        try { return new LinkedHashMap<>(source.read(clock.now())); }
        catch (RuntimeException failure) { throw new Failure("SYSTEM_ERROR", "System preferences could not be read."); }
    }
    synchronized Owner owner(Sink sink) throws Failure {
        if (closed) throw new Failure("CANCELLED", "System preference host disposed.");
        Owner owner = new Owner(sink); owners.add(owner); return owner;
    }
    private int activeCount() { int count = 0; for (Owner owner : owners) count += owner.ids.size(); return count; }
    private static Map<String, Object> values(Map<String, Object> snapshot) {
        Map<String, Object> values = new LinkedHashMap<>(snapshot); values.remove("timestamp"); return values;
    }
    void refresh() {
        List<Emission> pending = new ArrayList<>();
        synchronized (this) {
            if (closed || !observing) return;
            final Map<String, Object> next;
            try { next = snapshot(); } catch (Failure failure) { return; }
            Map<String, Object> comparable = values(next);
            if (comparable.equals(previous)) return;
            previous = comparable;
            for (Owner owner : owners) for (Map.Entry<String, Long> entry : owner.ids.entrySet())
                pending.add(new Emission(owner, entry.getKey(), entry.getValue(), next));
        }
        for (Emission event : pending) event.deliver();
    }
    private void detachIfIdle() {
        if (!observing || activeCount() != 0) return;
        observing = false; previous = null;
        try { source.stop(); } catch (RuntimeException ignored) { /* Source is fenced before attempting physical cleanup. */ }
    }
    @Override public synchronized void close() {
        if (closed) return; closed = true;
        for (Owner owner : new ArrayList<>(owners)) owner.close();
        owners.clear(); detachIfIdle();
    }
    private final class Emission {
        final Owner owner; final String id; final long generation; final Map<String, Object> snapshot;
        Emission(Owner owner, String id, long generation, Map<String, Object> snapshot) {
            this.owner = owner; this.id = id; this.generation = generation; this.snapshot = snapshot;
        }
        void deliver() {
            if (!owner.active(id, generation)) return;
            try { owner.sink.emit(owner, id, generation, new LinkedHashMap<>(snapshot)); }
            catch (RuntimeException ignored) { /* A consumer cannot alter the actual OS configuration or other owners. */ }
        }
    }
    final class Owner implements AutoCloseable {
        private final Sink sink;
        private final Map<String, Long> ids = new LinkedHashMap<>();
        private long generation;
        private boolean retired;
        Owner(Sink sink) { this.sink = sink; }
        void start(String id) throws Failure {
            if (!validId(id)) throw invalid();
            final Emission initial;
            synchronized (MizarSystemPreferencesEvents.this) {
                if (closed || retired) throw new Failure("CANCELLED", "System preference owner disposed.");
                if (ids.containsKey(id)) throw invalid();
                if (ids.size() >= 32) throw new Failure("RESOURCE_EXHAUSTED", "System preferences exceed the listener budget.");
                Map<String, Object> current = snapshot();
                if (!observing) {
                    previous = values(current); observing = true;
                    try { source.start(MizarSystemPreferencesEvents.this::refresh); }
                    catch (RuntimeException failure) {
                        observing = false; previous = null;
                        try { source.stop(); } catch (RuntimeException ignored) {}
                        throw new Failure("SYSTEM_ERROR", "System preference observer could not start.");
                    }
                    if (closed || retired) { detachIfIdle(); throw new Failure("CANCELLED", "System preference owner disposed."); }
                    try { current = snapshot(); previous = values(current); }
                    catch (Failure failure) { detachIfIdle(); throw failure; }
                }
                long token = ++generation; ids.put(id, token);
                initial = new Emission(this, id, token, current);
            }
            initial.deliver();
        }
        void stop(String id) { synchronized (MizarSystemPreferencesEvents.this) { ids.remove(id); detachIfIdle(); } }
        boolean active(String id, long token) {
            synchronized (MizarSystemPreferencesEvents.this) { return !closed && !retired && Objects.equals(ids.get(id), token); }
        }
        @Override public void close() {
            synchronized (MizarSystemPreferencesEvents.this) {
                if (retired) return; retired = true; ids.clear(); owners.remove(this); detachIfIdle();
            }
        }
    }
}
