// Adapted from the original Mizar updater; generalized configuration and host ownership.
// Copyright 2026 Mizar. All rights reserved.
package org.mizar.playground;

import java.util.HashSet;
import java.util.Set;

/** Process-owned crash-loop accounting: waiting or Activity recreation is not another boot. */
final class MizarBundleBootAttempts {
  private final Set<String> mStarted = new HashSet<>();

  boolean claim(String sha, boolean awaitingBoot) {
    return awaitingBoot && sha != null && !sha.isEmpty() && mStarted.add(sha);
  }
}
