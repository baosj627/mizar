import { MizarError } from './errors.ts';
import type { RouteStackPolicy } from './types.ts';
export type { RouteStackMode, RouteStackPolicy } from './types.ts';

/** 路由宿主提供已经解析的逻辑路径与查询参数，不依赖具体渲染器或物理页面对象。 */
export interface RouteStackEntry {
  readonly path: string;
  readonly query: Readonly<Record<string, string>>;
}
export type RouteStackNavigationPlan =
  | { readonly type: 'push' }
  | { readonly type: 'noop' | 'reuse' | 'replace'; readonly index: number };

const invalid = (): never => { throw new MizarError('INVALID_ARGUMENT', 'Invalid page stack policy'); };
const hasOwn = (value: object, key: string): boolean => Object.prototype.hasOwnProperty.call(value, key);
const push = (): RouteStackNavigationPlan => ({ type: 'push' });

/** 配置快照不执行 getter，也不保留调用者可以随后修改的 identity 数组。 */
export function normalizeRouteStackPolicy(input?: RouteStackPolicy): Readonly<RouteStackPolicy> {
  if (input === undefined) return Object.freeze({ mode: 'push' });
  try {
    if (!input || typeof input !== 'object' || Array.isArray(input)) return invalid();
    const values: Record<string, unknown> = {};
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (typeof key !== 'string' || !['mode', 'identity'].includes(key) || !descriptor || !hasOwn(descriptor, 'value')) return invalid();
      values[key] = descriptor.value;
    }
    if (!['push', 'reuse', 'single'].includes(values.mode as string)) return invalid();
    const mode = values.mode as RouteStackPolicy['mode'];
    if (values.identity === undefined) return Object.freeze({ mode });
    if (!Array.isArray(values.identity)) return invalid();
    const identity: string[] = [];
    for (let index = 0; index < values.identity.length; index++) {
      const descriptor = Object.getOwnPropertyDescriptor(values.identity, String(index));
      if (!descriptor || !hasOwn(descriptor, 'value') || typeof descriptor.value !== 'string' || !descriptor.value.trim() || identity.includes(descriptor.value)) return invalid();
      identity.push(descriptor.value);
    }
    return Object.freeze({ mode, identity: Object.freeze(identity) });
  } catch { return invalid(); }
}

/** 无副作用的查询快照；非字符串或 getter 不是页面身份，不能意外命中已有页面。 */
function querySnapshot(query: Readonly<Record<string, string>>): Record<string, string> | undefined {
  if (!query || typeof query !== 'object' || Array.isArray(query)) return;
  const copy: Record<string, string> = Object.create(null);
  try {
    for (const key of Reflect.ownKeys(query)) {
      const descriptor = Object.getOwnPropertyDescriptor(query, key);
      if (typeof key !== 'string' || !descriptor || !hasOwn(descriptor, 'value') || typeof descriptor.value !== 'string') return;
      copy[key] = descriptor.value;
    }
  } catch { return; }
  return copy;
}
function sameIdentity(left: Record<string, string>, right: Record<string, string>, identity: readonly string[] | undefined): boolean {
  if (identity) return identity.every(key => hasOwn(left, key) && left[key] !== '' && left[key] === right[key]);
  const keys = Object.keys(left);
  return keys.length === Object.keys(right).length && keys.every(key => hasOwn(right, key) && left[key] === right[key]);
}

/**
 * 只查询来源页及祖先，不把分栏右侧页面或以后压入的页面当作来源的历史。
 * reuse 保留最近同身份实例；single 没有同身份时替换最近同路径实例。
 * 显式身份字段缺失或为空时退化 push，不把不完整实体当成同一页面。
 */
export function planRouteStackNavigation(
  entries: readonly RouteStackEntry[],
  target: RouteStackEntry,
  policy?: RouteStackPolicy,
  sourceIndex = entries.length - 1,
): RouteStackNavigationPlan {
  const normalized = normalizeRouteStackPolicy(policy);
  if (normalized.mode === 'push' || !Number.isInteger(sourceIndex) || sourceIndex < 0 || sourceIndex >= entries.length) return push();
  const query = querySnapshot(target.query);
  if (typeof target.path !== 'string' || !target.path || !query) return push();
  if (normalized.identity?.some(key => !hasOwn(query, key) || query[key] === '')) return push();
  let nearestPath = -1;
  for (let index = sourceIndex; index >= 0; index--) {
    const entry = entries[index];
    if (!entry || entry.path !== target.path) continue;
    if (nearestPath < 0) nearestPath = index;
    const candidate = querySnapshot(entry.query);
    if (candidate && sameIdentity(candidate, query, normalized.identity)) return { type: index === sourceIndex ? 'noop' : 'reuse', index };
  }
  return normalized.mode === 'single' && nearestPath >= 0 ? { type: 'replace', index: nearestPath } : push();
}
