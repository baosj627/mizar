import type { WindowInfo } from '../../core/src/types.ts';
import { copyWindowInfo as copy } from '../../core/src/window-geometry.ts';
export interface WindowController {
  update(info: WindowInfo): void;
  getSnapshot(): WindowInfo | null;
  subscribe(listener: (info: WindowInfo) => void): () => void;
}
export function sameTopBarRegion(a: WindowInfo['topBarRegion'], b: WindowInfo['topBarRegion']) {
  return a === b || !!a && !!b && a.top === b.top && a.left === b.left && a.right === b.right && a.extent === b.extent;
}
export function sameWindowOcclusions(a: WindowInfo['safeAreaOcclusions'], b: WindowInfo['safeAreaOcclusions']) {
  return a === b || Array.isArray(a) && Array.isArray(b) && a.length === b.length && a.every((r, i) => {
    const s = b[i]; return r === s || !!r && !!s && r.left === s.left && r.top === s.top && r.right === s.right && r.bottom === s.bottom;
  });
}
export function sameTrailingBarRegion(a: WindowInfo['trailingBarRegion'], b: WindowInfo['trailingBarRegion']) {
  return a === b || !!a && !!b && a.top === b.top && a.bottom === b.bottom && a.right === b.right && a.extent === b.extent;
}
/** Preserve host extension fields when deciding whether an actual measurement changed. */
export function sameWindowInfo(left: WindowInfo | null, right: WindowInfo | null): boolean {
  if (left === right) return true;
  if (!left || !right) return false;
  const first = left as unknown as Record<string, unknown>, second = right as unknown as Record<string, unknown>;
  const keys = Object.keys(first);
  if (keys.length !== Object.keys(second).length) return false;
  return keys.every(key => {
    if (!Object.prototype.hasOwnProperty.call(second, key)) return false;
    if (key === 'topBarRegion') return sameTopBarRegion(left.topBarRegion, right.topBarRegion);
    if (key === 'safeAreaOcclusions') return sameWindowOcclusions(left.safeAreaOcclusions, right.safeAreaOcclusions);
    if (key === 'trailingBarRegion') {
      return sameTrailingBarRegion(left.trailingBarRegion, right.trailingBarRegion);
    }
    if (key !== 'safeAreaInsets') return Object.is(first[key], second[key]);
    const a = left.safeAreaInsets, b = right.safeAreaInsets;
    return a === b || !!a && !!b && a.top === b.top && a.right === b.right && a.bottom === b.bottom && a.left === b.left;
  });
}
/** Target runtimes call update only with an actual, normalized host measurement. */
export function createWindowController(): WindowController {
  let current: WindowInfo | null = null;
  const listeners = new Set<(info: WindowInfo) => void>();
  return {
    update(info) { const next = copy(info); if (sameWindowInfo(current, next)) return; current = next; for (const listener of [...listeners]) listener(copy(current)); },
    getSnapshot() { return current ? copy(current) : null; },
    subscribe(listener) { listeners.add(listener); if (current) listener(copy(current)); return () => listeners.delete(listener); },
  };
}
