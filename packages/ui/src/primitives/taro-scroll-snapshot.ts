import { hooks } from '@tarojs/shared';
import { bindTaroScrollFlush } from './taro-scroll-flush.ts';

type ScrollSnapshot = { read(): number | undefined; readLeft?(): number | undefined; stopFlush?(): void };
export interface TaroScrollSnapshotOptions {
  /** 兼容内部旧参数名：只保祖先重序列化/显式清除，不是逐帧缓存回写。 */
  syncNativeCache?: boolean;
}
const owners = new WeakMap<object, ScrollSnapshot>();
let installed = false;
function isNativeScroll(value: unknown): value is object {
  return !!value && typeof value === 'object'
    && (value as { nodeType?: unknown }).nodeType === 1
    && (value as { nodeName?: unknown }).nodeName === 'scroll-view';
}

/** Private serializer snapshot, not a new native scroll command. */
function hydrate(data: Record<string, unknown>, node: unknown) {
  if (!isNativeScroll(node)) return;
  const owner = owners.get(node);
  if (!owner) return;
  const top = owner.read();
  // Until a real observation/command exists, keep Taro's original omission.
  if (top !== undefined && Number.isFinite(top) && top >= 0) data.scrollTop = top;
  const left = owner.readLeft?.();
  if (left !== undefined && Number.isFinite(left) && left >= 0) data.scrollLeft = left;
}

/**
 * Preserve the actual native offset when an ancestor is reserialized. Recording
 * an observation does not patch props or enqueue setData, so ordinary scrolling
 * cannot feed back into the native scroll-top command.
 */
export function bindTaroScrollSnapshot(value: unknown, snapshot: () => number | undefined, readLeft?: () => number | undefined, options: TaroScrollSnapshotOptions = {}): () => void {
  let node = value;
  if (!isNativeScroll(node)) {
    try { node = hooks.call('getDOMNode', value); } catch { return () => {}; }
  }
  if (!isNativeScroll(node) || typeof snapshot !== 'function') return () => {};
  if (!installed) {
    // SINGLE tap replaces other extensions; the public event API appends ours.
    hooks.on('modifyHydrateData', hydrate);
    installed = true;
  }
  const owner: ScrollSnapshot = { read: snapshot, readLeft };
  owners.get(node)?.stopFlush?.();
  owners.set(node, owner);
  if (options.syncNativeCache) owner.stopFlush = bindTaroScrollFlush(node, owner);
  return () => { if (owners.get(node) === owner) { owners.delete(node); owner.stopFlush?.(); } };
}
