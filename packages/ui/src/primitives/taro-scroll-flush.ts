import { getComponentsAlias, internalComponents } from '@tarojs/shared';

type Axis = 'top' | 'left';
type Payload = { path: string; value: unknown };
type ScrollNode = { nodeType?: number; nodeName?: string; sid?: string; _root?: Root; _path?: string };
type Root = {
  nodeName?: string; _root?: Root; ctx?: unknown; updatePayloads?: Payload[];
  scheduleTask?: (...args: any[]) => unknown;
};
type Snapshot = { read(): number | undefined; readLeft?(): number | undefined };
type Lease = { node: ScrollNode; snapshot: Snapshot };
type RootLease = {
  root: Root; context: unknown; owners: Map<ScrollNode, Lease>;
  original: (...args: any[]) => unknown; wrapped: (...args: any[]) => unknown;
  descriptor?: PropertyDescriptor;
};
const roots = new WeakMap<object, RootLease>();
const axes: Axis[] = ['top', 'left'];
const canonical = (path: string) => path.replace(/\.?\[(\d+)\]/g, '.$1');
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value) && value >= 0;

function nativeCommand(value: unknown): number | undefined {
  if (value === '' || value === undefined || value === null || typeof value !== 'number' && typeof value !== 'string') return undefined;
  const number = Number(value);
  return finite(number) ? number : undefined;
}
function child(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object' || !Object.prototype.hasOwnProperty.call(value, key)) return undefined;
  return (value as Record<string, unknown>)[key];
}
/** Clone only the serialized owner branch; never change a caller's payload. */
function amend(value: unknown, parts: string[], sid: string, values: Record<string, number>): unknown {
  if (!value || typeof value !== 'object') return value;
  if (!parts.length) {
    if (child(value, 'sid') !== sid) return value;
    return { ...value, ...values };
  }
  const [key, ...rest] = parts;
  const previous = child(value, key!);
  const next = amend(previous, rest, sid, values);
  if (next === previous) return value;
  const copy: any = Array.isArray(value) ? [...value] : { ...value };
  copy[key!] = next;
  return copy;
}

function prepare(record: RootLease) {
  const { root } = record;
  // This adapter is intentionally limited to Taro 4.3's owned root scheduler.
  // A changed/native context, detached node or unsupported shape is left alone.
  if (roots.get(root) !== record || root.ctx !== record.context || !Array.isArray(root.updatePayloads) || !root.updatePayloads.length) return;
  const pending = root.updatePayloads;
  const original = pending.slice();
  const aliases = getComponentsAlias(internalComponents) as Record<string, Record<string, string>>;
  const alias = aliases['scroll-view'];
  if (!alias) return;
  const ancestorChanges = new Map<Payload, Array<{ owner: Lease; parts: string[]; sid: string; values: Record<string, number> }>>();
  for (const owner of record.owners.values()) {
    const { node } = owner;
    if (node._root !== root || node.nodeName !== 'scroll-view' || node.nodeType !== 1 || typeof node.sid !== 'string' || typeof node._path !== 'string') continue;
    const path = canonical(node._path);
    if (!/^root(?:\.cn\.\d+)*$/.test(path)) continue;
    const ancestors = original.filter(payload => {
      if (typeof payload.path !== 'string') return false;
      const candidate = canonical(payload.path);
      return candidate === path || path.startsWith(candidate + '.');
    });
    const values: Record<string, number> = {};
    for (const axis of axes) {
      const property = axis === 'top' ? 'scrollTop' : 'scrollLeft';
      const field = alias[property];
      if (typeof field !== 'string') continue;
      const paths = [field, property, 'scroll-' + axis].map(key => path + '.' + key);
      let explicit: Payload | undefined;
      for (let i = original.length - 1; i >= 0; i--) {
        const payload = original[i];
        if (typeof payload.path === 'string' && paths.includes(canonical(payload.path))) {
          explicit = payload;
          break;
        }
      }
      // 已有数值命令优先；只有显式清除才可用当前位置替换其原路径，不能新增滚动命令。
      const requested = explicit && nativeCommand(explicit.value);
      if (requested !== undefined) {
        // Taro 会合并祖先数组更新并丢弃其下 leaf；祖先内也必须保留这次真实命令的目标。
        if (ancestors.length) values[field] = requested;
        continue;
      }
      const clearing = explicit && (explicit.value === '' || explicit.value === undefined || explicit.value === null);
      if (explicit && !clearing) continue;
      // 后代文字、图片、倒计时等普通更新不涉及此滚动节点，不能回写滞后的滚动回执。
      if (!explicit && !ancestors.length) continue;
      let value: number | undefined;
      try { value = axis === 'top' ? owner.snapshot.read() : owner.snapshot.readLeft?.(); } catch { continue; }
      if (!finite(value)) continue;
      if (explicit) {
        const index = pending.indexOf(explicit);
        if (index >= 0) pending[index] = { ...explicit, value };
        if (ancestors.length) values[field] = value;
        continue;
      }
      values[field] = value;
    }
    if (!Object.keys(values).length) continue;
    if (ancestors.length) {
      // 仅修正真正重序列化了此节点的祖先；精确 sid 防止把旧位置送给替换节点。
      for (const payload of ancestors) {
        const candidate = canonical(payload.path);
        const parts = path === candidate ? [] : path.slice(candidate.length + 1).split('.');
        const changes = ancestorChanges.get(payload) ?? [];
        changes.push({ owner, parts, sid: node.sid, values }); ancestorChanges.set(payload, changes);
      }
    }
  }
  for (const [payload, changes] of ancestorChanges) {
    const previous = payload.value;
    const apply = (input: unknown) => changes.reduce((value, change) => {
      if (record.owners.get(change.owner.node) !== change.owner || change.owner.node._root !== root) return value;
      return amend(value, change.parts, change.sid, change.values);
    }, input);
    const replacement = { ...payload, value: typeof previous === 'function' ? () => apply(Reflect.apply(previous, undefined, [])) : apply(previous) };
    const index = pending.indexOf(payload);
    if (index >= 0) pending[index] = replacement;
  }
}

/**
 * Taro 4.3 的可选保位适配：只修正祖先重序列化与显式清除位置的原路径。
 * 后代文字/样式更新不得夹带 scrollTop/scrollLeft，否则旧回执会打断手势和惯性滚动。
 * 不新增 enqueueUpdate/setData，不替换原生 context 或其回调。
 */
export function bindTaroScrollFlush(node: ScrollNode, snapshot: Snapshot): () => void {
  const root = node._root;
  if (!root || root.nodeName !== 'root' || root._root !== root || typeof root.scheduleTask !== 'function' || !Array.isArray(root.updatePayloads) || !root.ctx) return () => {};
  let record = roots.get(root);
  if (!record) {
    const original = root.scheduleTask, descriptor = Object.getOwnPropertyDescriptor(root, 'scheduleTask');
    const next: RootLease = { root, context: root.ctx, owners: new Map(), original, descriptor, wrapped: () => {} };
    next.wrapped = function(this: unknown, task: unknown, ...args: unknown[]) {
      if (typeof task !== 'function') return Reflect.apply(original, this, [task, ...args]);
      const wrapped = function(this: unknown, ...taskArgs: unknown[]) {
        try { prepare(next); } catch { /* Cache preservation must not prevent the original render. */ }
        return Reflect.apply(task, this, taskArgs);
      };
      return Reflect.apply(original, this, [wrapped, ...args]);
    };
    try { Object.defineProperty(root, 'scheduleTask', { configurable: true, writable: true, value: next.wrapped }); } catch { return () => {}; }
    if (root.scheduleTask !== next.wrapped) return () => {};
    roots.set(root, next); record = next;
  }
  const owner: Lease = { node, snapshot };
  record.owners.set(node, owner);
  return () => {
    if (record!.owners.get(node) !== owner) return;
    record!.owners.delete(node);
    if (record!.owners.size) return;
    roots.delete(root);
    if (root.scheduleTask === record!.wrapped) {
      try {
        if (record!.descriptor) Object.defineProperty(root, 'scheduleTask', record!.descriptor);
        else delete root.scheduleTask;
      } catch { /* Another extension can retain ownership of its scheduler. */ }
    }
  };
}
