export interface KeyboardInfo {
  /** Actual overlap with the root viewport, in logical pixels. */
  height: number;
  duration: number;
  /** True when the host already shrinks the viewport; never avoid twice. */
  viewportResized: boolean;
}
export interface KeyboardController {
  update(info: KeyboardInfo): boolean;
  getSnapshot(): KeyboardInfo | null;
  subscribe(listener: (info: KeyboardInfo) => void): () => void;
}
export function createKeyboardController(): KeyboardController {
  let current: KeyboardInfo | null = null;
  const listeners = new Set<(info: KeyboardInfo) => void>();
  return {
    update(info) {
      if (!info || !Number.isFinite(info.height) || info.height < 0 || !Number.isFinite(info.duration) || info.duration < 0 || typeof info.viewportResized !== 'boolean') return false;
      current = { height: info.height, duration: info.duration, viewportResized: info.viewportResized };
      for (const listener of [...listeners]) listener({ ...current });
      return true;
    },
    getSnapshot() { return current ? { ...current } : null; },
    subscribe(listener) { listeners.add(listener); if (current) listener({ ...current }); return () => listeners.delete(listener); },
  };
}
export function keyboardInset(info: KeyboardInfo | null, safeBottom: number, active: boolean, focused: boolean) {
  return info && active && focused && !info.viewportResized ? Math.max(0, info.height - Math.max(0, safeBottom)) : 0;
}
