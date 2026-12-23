// Copyright 2026 Mizar. All rights reserved.
package org.mizar.sdk;

import androidx.annotation.Nullable;
import java.util.ArrayList;
import java.util.IdentityHashMap;
import java.util.List;
import java.util.Map;

/** Process-local, reference-counted permission-dialog lifecycle bus. */
public final class MizarPermissionEventBus {
  public static final String PHASE_REQUEST = "request";
  public static final String PHASE_CONFIRM = "confirm";
  public static final String PHASE_COMPLETE = "complete";

  public interface Listener {
    void onPermissionEvent(String phase, String[] permissions);
  }

  private static final Map<Listener, Integer> LISTENERS = new IdentityHashMap<>();

  private MizarPermissionEventBus() {}

  /** Adds one subscription reference for this listener. */
  public static int start(@Nullable Listener listener) {
    if (listener == null) return 0;
    synchronized (LISTENERS) {
      int next = LISTENERS.containsKey(listener) ? LISTENERS.get(listener) + 1 : 1;
      LISTENERS.put(listener, next);
      return next;
    }
  }

  /** Removes one subscription reference for this listener. */
  public static int stop(@Nullable Listener listener) {
    if (listener == null) return 0;
    synchronized (LISTENERS) {
      Integer current = LISTENERS.get(listener);
      if (current == null || current <= 1) {
        LISTENERS.remove(listener);
        return 0;
      }
      int next = current - 1;
      LISTENERS.put(listener, next);
      return next;
    }
  }

  /** Removes every subscription reference owned by a destroyed Lynx runtime. */
  public static void remove(@Nullable Listener listener) {
    if (listener == null) return;
    synchronized (LISTENERS) {
      LISTENERS.remove(listener);
    }
  }

  static void dispatch(String phase, String[] permissions) {
    final List<Listener> snapshot;
    synchronized (LISTENERS) {
      snapshot = new ArrayList<>(LISTENERS.keySet());
    }
    String[] safePermissions = permissions != null ? permissions.clone() : new String[0];
    for (Listener listener : snapshot) {
      try {
        listener.onPermissionEvent(phase, safePermissions.clone());
      } catch (Throwable ignored) {
        // One stale consumer must not prevent permission delivery to the remaining runtimes.
      }
    }
  }
}

