// Copyright 2026 Mizar. All rights reserved.
package org.mizar.sdk;

/** Pure decision policy for the best observable approximation of an Android permission dialog. */
final class MizarPermissionDialogPolicy {
  static final long PROMPT_READY_DELAY_MS = 120L;

  private MizarPermissionDialogPolicy() {}

  /** Android supports one host-owned runtime-permission flow per Activity at a time. */
  static boolean canStartRequest(int activeRequestCount) {
    return activeRequestCount == 0;
  }

  static boolean shouldEmitConfirm(
      boolean granted,
      boolean dangerous,
      boolean shouldShowRationale,
      boolean requestedBefore) {
    return !granted && dangerous && (shouldShowRationale || !requestedBefore);
  }
}

