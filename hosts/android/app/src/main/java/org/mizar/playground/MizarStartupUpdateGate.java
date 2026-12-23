// Adapted from the original Mizar updater; generalized configuration and host ownership.
// Copyright 2026 Mizar. All rights reserved.
package org.mizar.playground;

/** One monotonic deadline for the whole launch check, not a timeout per HTTP request. */
public final class MizarStartupUpdateGate {
  public static final long TIMEOUT_MS = 5_000L;

  public enum Decision { USE_READY_BUNDLE, USE_STARTUP_FALLBACK, IGNORE }

  private long mDeadline;
  private boolean mStarted;
  private boolean mFinished;
  // 首次本地进入与 5 秒超时是不同的保护期。后者不能因导航而提前解除。
  private enum PendingGate { OPEN, FIRST_SCREEN, NAVIGATION, FOREGROUND }
  private PendingGate mPendingGate = PendingGate.OPEN;

  public MizarStartupUpdateGate() {}

  public MizarStartupUpdateGate(long startedAt) {
    begin(startedAt);
  }

  /** Process-owned: attaching a recreated Activity must not start a new five-second window. */
  public boolean begin(long startedAt) {
    if (mStarted) return false;
    mStarted = true;
    mDeadline = startedAt + TIMEOUT_MS;
    return true;
  }

  public boolean isWaiting() {
    return mStarted && !mFinished;
  }

  /** 首次进入已经选定本地包；解除首次保护后重建 Activity 也不能再走一次冷启。 */
  void selectLocal() {
    if (mStarted) return;
    mStarted = true;
    mFinished = true;
    mPendingGate = PendingGate.FIRST_SCREEN;
  }

  boolean needsLaunchCheck() { return !mFinished; }
  boolean awaitingPresentation() { return mPendingGate == PendingGate.FIRST_SCREEN; }

  /** 只有本地首屏真正可见后才领一次检查；Activity 重建及换包不能重领。 */
  boolean claimFirstScreenCheck() {
    if (!awaitingPresentation()) return false;
    mPendingGate = PendingGate.NAVIGATION;
    return true;
  }

  boolean allowsPending() { return !isWaiting() && mPendingGate == PendingGate.OPEN; }
  boolean navigationOnly() { return mPendingGate == PendingGate.NAVIGATION; }

  void returnedToForeground() {
    if (!awaitingPresentation()) mPendingGate = PendingGate.OPEN;
  }

  void promotedAfterNavigation() {
    if (navigationOnly()) mPendingGate = PendingGate.OPEN;
  }

  public long remainingMillis(long now) {
    return Math.max(0L, mDeadline - now);
  }

  /** Also checks the clock when a completion beats an overdue timer in the main queue. */
  public Decision finish(long now) {
    if (!isWaiting()) return Decision.IGNORE;
    mFinished = true;
    if (now < mDeadline) return Decision.USE_READY_BUNDLE;
    mPendingGate = PendingGate.FOREGROUND;
    return Decision.USE_STARTUP_FALLBACK;
  }

}
