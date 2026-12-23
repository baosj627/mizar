// Copyright 2026 Mizar. All rights reserved.
// Reused MizarDevPageReloadFrameCallback. State writes belong to the next real
// display-frame idle, not a microtask or guessed timeout.
import { FrameCallback } from '@ohos.arkui.UIContext';
export class MizarBundleFrameCallback extends FrameCallback {
  private commit: (() => void) | undefined;
  constructor(commit: () => void) { super(); this.commit = commit; }
  override onFrame(_time: number): void {}
  override onIdle(_remaining: number): void { const commit = this.commit; this.commit = undefined; commit?.(); }
}
