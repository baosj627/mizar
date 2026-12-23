package org.mizar.playground;

import java.util.*;

/** Context identity and exact runtime ownership, never an Activity-wide/global string lookup. */
final class ScopedCameraRegistry<K, R, V> {
    private static final class Scope<R, V> {
        R runtime; boolean closed;
        final Map<String, V> views = new HashMap<>();
    }
    private final Map<K, Scope<R, V>> scopes = new IdentityHashMap<>();
    boolean claim(K key, R runtime) {
        Scope<R, V> scope = scopes.get(key);
        if (scope == null) { scope = new Scope<>(); scopes.put(key, scope); }
        if (scope.closed || (scope.runtime != null && scope.runtime != runtime)) return false;
        scope.runtime = runtime; return true;
    }
    boolean register(K key, String token, V view) {
        Scope<R, V> scope = scopes.get(key);
        if (scope == null) { scope = new Scope<>(); scopes.put(key, scope); }
        if (scope.closed || scope.views.containsKey(token)) return false;
        scope.views.put(token, view); return true;
    }
    V resolve(K key, R runtime, String token) {
        Scope<R, V> scope = scopes.get(key);
        return scope == null || scope.closed || scope.runtime != runtime ? null : scope.views.get(token);
    }
    V resolveForStop(K key, R runtime, String token) {
        // Closing hides start/photo access, not unfinished physical ownership.
        // Only the exact original runtime may await its retained stopping view.
        Scope<R, V> scope = scopes.get(key);
        return scope == null || scope.runtime != runtime ? null : scope.views.get(token);
    }
    void remove(K key, String token, V view) {
        Scope<R, V> scope = scopes.get(key);
        if (scope == null || scope.views.get(token) != view) return;
        scope.views.remove(token);
        if (scope.views.isEmpty() && (scope.runtime == null || scope.closed)) scopes.remove(key);
    }
    List<V> close(K key, R runtime) {
        Scope<R, V> scope = scopes.get(key);
        if (scope == null || scope.runtime != runtime) return Collections.emptyList();
        scope.closed = true;
        if (scope.views.isEmpty()) scopes.remove(key);
        return new ArrayList<>(scope.views.values());
    }
    List<V> all() {
        List<V> result = new ArrayList<>();
        for (Scope<R, V> scope : scopes.values()) result.addAll(scope.views.values());
        return result;
    }
}
