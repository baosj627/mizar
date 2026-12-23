package org.mizar.playground;

import java.util.LinkedHashMap;
import java.util.Map;
import java.util.WeakHashMap;

/** Main-thread window-local leases. Never writes persistent system settings.
 * Equal-value outside writes are not observable; observable changes retire the
 * old stack instead of allowing a stale owner to overwrite someone else's state. */
final class MizarBrightnessLeases {
    interface Port { float read(); void write(float value); }
    private static final class State {
        final float baseline;
        float last;
        final LinkedHashMap<String, Float> owners = new LinkedHashMap<>();
        State(float baseline) { this.baseline = baseline; this.last = baseline; }
    }
    private static final Map<Object, State> states = new WeakHashMap<>();
    static boolean valid(float value) { return !Float.isNaN(value) && !Float.isInfinite(value) && (value == -1 || value >= 0 && value <= 1); }
    static boolean equal(float first, float second) { return Math.abs(first - second) <= 0.00001f; }
    static synchronized void set(Object scope, String owner, float value, Port port) {
        if (scope == null || owner == null || owner.isEmpty() || Float.isNaN(value) || Float.isInfinite(value) || value < 0 || value > 1) throw new IllegalArgumentException();
        float current = port.read();
        if (!valid(current)) throw new UnsupportedOperationException("Window brightness cannot be read reliably");
        State state = states.get(scope);
        if (state != null && !equal(current, state.last)) { states.remove(scope); state = null; }
        if (state == null) state = new State(current);
        port.write(value); // Failed writes never acquire a lease or replace its baseline.
        state.owners.remove(owner); state.owners.put(owner, value); state.last = value; states.put(scope, state);
    }
    static synchronized void restore(Object scope, String owner, Port port) {
        State state = states.get(scope);
        if (state == null || !state.owners.containsKey(owner)) return;
        float current = port.read();
        if (!valid(current) || !equal(current, state.last)) { states.remove(scope); return; }
        String top = null;
        for (String key : state.owners.keySet()) top = key;
        if (!owner.equals(top)) { state.owners.remove(owner); return; }
        float next = state.baseline;
        for (Map.Entry<String, Float> entry : state.owners.entrySet()) if (!entry.getKey().equals(owner)) next = entry.getValue();
        port.write(next); // Retain this exact owner on OS failure, so its cleanup can retry.
        state.owners.remove(owner); state.last = next;
        if (state.owners.isEmpty()) states.remove(scope);
    }
    static synchronized void retire(Object scope, String owner) {
        State state = states.get(scope);
        // A failed lifecycle restore must not leave a dead owner in the stack.
        // Retain its baseline/last-write journal for a future confirmed lease;
        // unknown explicit owners still cannot trigger a restoration themselves.
        if (state != null) state.owners.remove(owner);
    }
}
