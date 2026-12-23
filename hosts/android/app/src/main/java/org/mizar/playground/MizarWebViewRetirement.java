package org.mizar.playground;

/** Actual renderer retirement, not a logical close/timeout. The caller must keep
 * its exact renderer and physical lease until this returns true. */
final class MizarWebViewRetirement {
  interface Steps {
    void removeListener();
    void stopLoading();
    void removeViews();
    void destroy();
  }
  private boolean listenerRemoved, loadingStopped, viewsRemoved;
  private boolean destroyAttempted, destroyed, running;

  boolean retire(Steps steps) {
    if (destroyed) return true;
    // destroy may have applied before throwing. Never call any renderer method
    // or blindly repeat destroy after that outcome became unknown.
    if (destroyAttempted || running) return false;
    running = true;
    try {
      // These exact-object operations are idempotent. Only explicit close or a
      // real dismissal callback retries a failed step; no automatic loop.
      if (!listenerRemoved) { steps.removeListener(); listenerRemoved = true; }
      if (!loadingStopped) { steps.stopLoading(); loadingStopped = true; }
      if (!viewsRemoved) { steps.removeViews(); viewsRemoved = true; }
      destroyAttempted = true;
      steps.destroy();
      destroyed = true;
      return true;
    } catch (RuntimeException failure) {
      return false;
    } finally {
      running = false;
    }
  }
}
