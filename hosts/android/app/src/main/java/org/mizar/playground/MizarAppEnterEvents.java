package org.mizar.playground;

import java.nio.charset.StandardCharsets;
import java.util.*;

/** Actual Activity entry receipts survive replacement of its JavaScript runtimes. */
final class MizarAppEnterEvents {
    static final Set<String> OPERATIONS = Collections.unmodifiableSet(new LinkedHashSet<>(Arrays.asList(
            "getLaunchOptions", "getEnterOptions", "startAppEnterListener", "stopAppEnterListener")));
    interface Clock { long now(); }
    interface Sink { void emit(Owner owner, String id, long generation, Map<String, Object> receipt); }
    static final class Failure extends Exception {
        final String code; Failure(String code) { super("Application entry operation unavailable."); this.code = code; }
    }
    private final Clock clock;
    private final Set<Owner> owners = new LinkedHashSet<>();
    private final ArrayDeque<Emission> deliveries = new ArrayDeque<>();
    private boolean draining;
    private Map<String, Object> initial, latest;
    private long sequence;
    private boolean retired;
    MizarAppEnterEvents(Clock clock) { this.clock = clock; }
    static String arguments(String action, Map<String, Object> args) throws Failure {
        if (args == null || !OPERATIONS.contains(action)) throw new Failure("INVALID_ARGUMENT");
        if (action.equals("getLaunchOptions") || action.equals("getEnterOptions")) { if (!args.isEmpty()) throw new Failure("INVALID_ARGUMENT"); return null; }
        if (args.size() != 1 || !(args.get("subscriptionId") instanceof String) || !((String)args.get("subscriptionId")).matches("[A-Za-z0-9_.:-]{1,128}")) throw new Failure("INVALID_ARGUMENT");
        return (String)args.get("subscriptionId");
    }
    static boolean text(String value, int characters, int bytes) {
        if (value == null || value.length() > characters) return false;
        for (int index = 0; index < value.length(); index++) {
            char c = value.charAt(index);
            if (Character.isHighSurrogate(c)) { if (++index >= value.length() || !Character.isLowSurrogate(value.charAt(index))) return false; }
            else if (Character.isLowSurrogate(c)) return false;
        }
        return value.getBytes(StandardCharsets.UTF_8).length <= bytes;
    }
    private static boolean number(Object value) {
        if (!(value instanceof Byte || value instanceof Short || value instanceof Integer || value instanceof Long || value instanceof Float || value instanceof Double)) return false;
        double number = ((Number)value).doubleValue();
        return !Double.isNaN(number) && !Double.isInfinite(number) && (number % 1 != 0 || Math.abs(number) <= 9007199254740991d);
    }
    private static int jsonBytes(String value) {
        int bytes = 2;
        for (int index = 0; index < value.length(); index++) {
            char c = value.charAt(index);
            if (c == '"' || c == '\\') bytes += 2;
            else if (c < 32) bytes += c == '\b' || c == '\f' || c == '\n' || c == '\r' || c == '\t' ? 2 : 6;
            else if (c < 128) bytes++;
            else if (c < 2048) bytes += 2;
            else if (Character.isHighSurrogate(c)) { bytes += 4; index++; }
            else bytes += 3;
        }
        return bytes;
    }
    private static Map<String, Object> copy(Map<String, Object> receipt) {
        Map<String, Object> result = new LinkedHashMap<>(receipt);
        Object parameters = receipt.get("parameters");
        if (parameters instanceof Map) result.put("parameters", new LinkedHashMap<>((Map<?, ?>)parameters));
        return result;
    }
    synchronized boolean ready() { return !retired && initial != null; }
    synchronized Map<String, Object> snapshot(boolean launch) throws Failure {
        if (retired) throw new Failure("CANCELLED");
        if (initial == null) throw new Failure("NOT_INITIALIZED");
        return copy(launch ? initial : latest);
    }
    void capture(boolean launch, String url, String action, String path, Object scene, Map<String, Object> parameters, boolean complete) {
        Map<String, Object> result = new LinkedHashMap<>();
        if (url != null && (!text(url, 8192, 8192) || url.matches("(?s).*[\\x00-\\x20\\x7f].*"))) { url = null; path = null; complete = false; }
        if (action != null && !text(action, 1024, 4096)) { action = null; complete = false; }
        if (path != null && !text(path, 8192, 8192)) { path = null; complete = false; }
        if (scene != null && !(scene instanceof String && text((String)scene, 1024, 4096)) && !number(scene)) { scene = null; complete = false; }
        Map<String, Object> projected = null;
        if (parameters != null && parameters.size() <= 64) {
            projected = new LinkedHashMap<>(); int bytes = 2;
            for (Map.Entry<String, Object> entry : parameters.entrySet()) {
                String key = entry.getKey(); Object value = entry.getValue();
                if (!text(key, 64, 256) || !(value == null || value instanceof Boolean || number(value) || value instanceof String && text((String)value, 1024, 4096))) { complete = false; continue; }
                int cost = jsonBytes(key) + 1 + (value == null ? 4 : value instanceof Boolean ? 5 : value instanceof String ? jsonBytes((String)value) : 32) + (projected.isEmpty() ? 0 : 1);
                if (cost > 16384 - bytes) { complete = false; continue; }
                bytes += cost; projected.put(key, value);
            }
        } else if (parameters != null) complete = false;
        result.put("kind", launch ? "launch" : "reenter"); result.put("source", "android-activity");
        result.put("url", url); result.put("action", action); result.put("path", path); result.put("scene", scene);
        result.put("parameters", projected); result.put("parametersComplete", complete);
        List<Emission> pending = new ArrayList<>();
        synchronized (this) {
            if (retired || launch && initial != null || !launch && initial == null) return;
            long time = clock.now(); if (time < 0 || time > 9007199254740991L || sequence >= 9007199254740991L) return;
            result.put("sequence", launch ? 0L : ++sequence); result.put("timestamp", time);
            latest = copy(result); if (launch) initial = copy(result);
            for (Owner owner : owners) for (Map.Entry<String, Long> id : owner.ids.entrySet()) pending.add(new Emission(owner, id.getKey(), id.getValue(), result));
        }
        synchronized (this) { deliveries.addAll(pending); }
        drain();
    }
    void resume() { capture(false, null, null, null, null, null, false); }
    synchronized Owner owner(Sink sink) throws Failure {
        if (!ready()) throw new Failure(retired ? "CANCELLED" : "NOT_INITIALIZED");
        if (owners.size() >= 32) throw new Failure("RESOURCE_EXHAUSTED");
        Owner owner = new Owner(sink); owners.add(owner); return owner;
    }
    synchronized void retire() { if (retired) return; retired = true; for (Owner owner : new ArrayList<>(owners)) owner.close(); owners.clear(); deliveries.clear(); initial = null; latest = null; }
    private void drain() {
        synchronized (this) { if (draining) return; draining = true; }
        try { while (true) { Emission event; synchronized (this) { event = deliveries.poll(); } if (event == null) return; event.deliver(); } }
        finally { synchronized (this) { draining = false; } }
    }
    private final class Emission {
        final Owner owner; final String id; final long generation; final Map<String, Object> receipt;
        Emission(Owner owner, String id, long generation, Map<String, Object> receipt) { this.owner = owner; this.id = id; this.generation = generation; this.receipt = copy(receipt); }
        void deliver() { if (!owner.active(id, generation)) return; try { owner.sink.emit(owner, id, generation, copy(receipt)); } catch (RuntimeException ignored) { /* Isolate consumers without logging entry values. */ } }
    }
    final class Owner implements AutoCloseable {
        private final Sink sink; private final Map<String, Long> ids = new LinkedHashMap<>(); private long generation; private boolean closed;
        Owner(Sink sink) { this.sink = sink; }
        void start(String id) throws Failure {
            arguments("startAppEnterListener", Collections.singletonMap("subscriptionId", id)); Emission first;
            synchronized (MizarAppEnterEvents.this) {
                if (closed || !ready()) throw new Failure("CANCELLED");
                if (ids.containsKey(id)) throw new Failure("INVALID_ARGUMENT"); if (ids.size() >= 32) throw new Failure("RESOURCE_EXHAUSTED");
                long token = ++generation; ids.put(id, token); first = new Emission(this, id, token, latest);
            }
            synchronized (MizarAppEnterEvents.this) { deliveries.add(first); }
            drain();
        }
        void stop(String id) { synchronized (MizarAppEnterEvents.this) { ids.remove(id); } }
        boolean active(String id, long token) { synchronized (MizarAppEnterEvents.this) { return !closed && !retired && Objects.equals(ids.get(id), token); } }
        @Override public void close() { synchronized (MizarAppEnterEvents.this) { if (closed) return; closed = true; ids.clear(); owners.remove(this); } }
    }
}
