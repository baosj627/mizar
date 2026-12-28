import { Comment, Fragment, Text, isVNode, type Ref, type VNode } from '@mizar/vue';
import type { ScrollQuerySignal } from '../scroll-owner.ts';

/** 包内标记：普通兼容列表的行使用真实 view，不再进入原生 list 桥。 */
export const compatVirtualListKey = 'mizar.ui-compat.private.virtual-list';
export interface CompatVirtualRow { id: string; itemKey: string; vnode: VNode; estimate?: number }
export function compatBoolean(value: unknown) { return value === true || value === '' || value === 'true'; }

/** 只在等待首批内容期间记录数据区末端（不含尾部静态单元）。 */
export interface InitialListBatch { end: number }

/** 只读取行 VNode 元数据，绝不调用行 slot；图片、格式化、卡片子树仍按可见窗口创建。 */
export function compatListRows(input: unknown, previous?: CompatVirtualRow[], batch?: InitialListBatch): CompatVirtualRow[] | undefined {
  const result: CompatVirtualRow[] = [], seen = new Set<string>();
  let duplicateSuffix: Map<string, number> | undefined;
  let identical = !!previous;
  function visit(value: unknown): boolean {
    if (Array.isArray(value)) return value.every(visit);
    if (value == null || typeof value === 'boolean') return true;
    if (!isVNode(value)) return false;
    if (value.type === Comment || value.type === Text && !String(value.children ?? '').trim()) return true;
    if (value.type === Fragment) {
      const start = result.length;
      if (!visit(value.children)) return false;
      // 声明式 v-for、手写 Fragment 和 v-if 切换出的整组详情行。空分组不消耗首批机会。
      if (batch && result.length > start) batch.end = result.length;
      return true;
    }
    const type = value.type as { name?: string; __name?: string };
    if (!['MzCompatListItem', 'MzVirtualListItem'].includes(type?.name ?? type?.__name ?? '')) return false;
    const props = value.props ?? {}, index = result.length;
    if (batch && props.dataRow) batch.end = index + 1;
    const raw = props['item-key'] ?? props.itemKey ?? value.key;
    const itemKey = typeof raw === 'string' || typeof raw === 'number' ? String(raw) : `static-${index}`;
    const base = `${typeof raw}:${itemKey}`;
    let id = base;
    if (seen.has(base)) {
      duplicateSuffix ??= new Map();
      let suffix = duplicateSuffix.get(base) ?? 0;
      do { id = `${base}:${++suffix}`; } while (seen.has(id));
      duplicateSuffix.set(base, suffix);
    }
    seen.add(id);
    // 返回旧 VNode 的 v-memo / 数据行同时复用它的元数据；重复 key 的顺序仍逐次验证。
    const old = previous?.[index];
    if (old?.vnode === value && old.id === id) result.push(old);
    else {
      identical = false;
      const estimate = Number(props['estimated-main-axis-size-px'] ?? props.estimatedMainAxisSizePx ?? props['estimated-height-px']);
      result.push({ id, itemKey, vnode: value, estimate: Number.isFinite(estimate) && estimate > 0 ? estimate : undefined });
    }
    return true;
  }
  if (!visit(input)) return undefined;
  return identical && previous!.length === result.length ? previous : result;
}

/** 旧单元仅在数据后方幸存时，原生保位会把首屏带到页尾。保留原位表头和正常的前插锚点。 */
export function shouldResetInitialAnchor(previous: readonly CompatVirtualRow[], next: readonly CompatVirtualRow[], end: number) {
  if (!previous.length || end <= 0 || end >= next.length || previous[0].id === next[0].id) return false;
  const old = new Set(previous.map(row => row.id));
  return next.findIndex(row => old.has(row.id)) >= end;
}

export function compatListEstimate(rows: readonly CompatVirtualRow[], explicit?: unknown): number {
  const value = Number(explicit);
  if (Number.isFinite(value) && value > 0) return Math.min(10000, Math.max(1, value));
  const hints = rows.slice(0, 32).flatMap(row => row.estimate === undefined ? [] : [row.estimate]);
  return hints.length ? Math.min(10000, Math.max(1, hints.reduce((sum, item) => sum + item, 0) / hints.length)) : 120;
}

/** 精确消息锚点 / 水平 / 多列保持原契约，不能以近似窗口伪装兼容。 */
export function compatListCanVirtualize(attrs: Record<string, unknown>, enabled: boolean) {
  return enabled && attrs['scroll-orientation'] !== 'horizontal' && !compatBoolean(attrs['need-visible-item-info'])
    && !compatBoolean(attrs.needVisibleItemInfo) && Number(attrs['span-count'] ?? attrs['column-count'] ?? 1) <= 1;
}

/** App 仍由 Lynx list 管理窗口；这里只控制各行的业务 slot 生命周期。 */
export const compatNativeListKey = 'mizar.ui-compat.private.native-list';
export const compatNativeListEvent = 'MizarListItemLifecycle';
let nativeSequence = 0;
const nativeSession = Math.random().toString(36).slice(2, 10);
export function compatNativeListToken(kind: 'list' | 'row') { return `mz-list-${nativeSession}-${kind}-${++nativeSequence}`; }
export function compatListCanLazyNative(attrs: Record<string, unknown>, explicit: boolean | undefined) {
  return explicit !== false && (explicit === true || !compatBoolean(attrs['need-visible-item-info']) && !compatBoolean(attrs.needVisibleItemInfo));
}
export function compatNativeRowPermanent(attrs: Record<string, unknown>) {
  // 头尾只是位置语义；只有显式常驻才能跳过原生窗口（例如必须保留本地输入状态的表单）。
  return attrs.recyclable === false || attrs.recyclable === 'false';
}
interface NativeRowEntry { itemKey: string; sequence: number; present: boolean; rendered: boolean; notify(present: boolean): void; confirmVisible?(sequence: number): void; measureId?(): string }
export interface CompatNativeListContext {
  token: string;
  enabled: Ref<boolean>;
  estimate(): number;
  horizontal?(): boolean;
  register(token: string, itemKey: string, notify: (present: boolean) => void, confirmVisible?: (sequence: number) => void, measureId?: () => string): () => void;
}
export interface CompatNativeVisibleCheck {
  /** false 只表示快照不完整；调用方可以继续一次候选矩形核验，不将未知误判为离屏。 */
  accept(value: unknown): boolean;
  fail(): void;
  measure(query: (ids: string[], signal: ScrollQuerySignal) => Promise<unknown[]>): Promise<void>;
}
const NATIVE_RECYCLE_MEASURE_BATCH = 16;
interface NativeRect { left: number; top: number; width: number; height: number }
function positiveRect(value: unknown): NativeRect | undefined {
  const wrapped = value as { data?: unknown } | null;
  const rect = (wrapped && typeof wrapped === 'object' && 'data' in wrapped ? wrapped.data : value) as NativeRect | null;
  if (rect && [rect.left, rect.top, rect.width, rect.height].every(Number.isFinite) && rect.width > 0 && rect.height > 0) return rect;
}
function intersects(a: NativeRect, b: NativeRect) {
  // 半像素容差避免边缘舍入把实际露出的内容误当离屏。
  return a.left + a.width > b.left - .5 && b.left + b.width > a.left - .5
    && a.top + a.height > b.top - .5 && b.top + b.height > a.top - .5;
}
/** 部分 unknown/index=-1 不是完整快照，不能据此断言其他卡片已离屏。 */
function visibleKeys(value: unknown): Set<string> | undefined {
  const cells = Array.isArray(value) ? value : (value as { attachedCells?: unknown } | null)?.attachedCells;
  if (!Array.isArray(cells) || !cells.length) return;
  const keys = new Set<string>();
  for (const raw of cells) {
    const cell = raw as Record<string, unknown> | null;
    if (!cell || typeof cell.itemKey !== 'string' || !cell.itemKey || cell.itemKey === 'unknown'
      || !Number.isInteger(cell.index) || Number(cell.index) < 0
      || !['top', 'bottom', 'left', 'right'].every(key => typeof cell[key] === 'number' && Number.isFinite(cell[key]))
      || Number(cell.bottom) <= Number(cell.top) || Number(cell.right) <= Number(cell.left) || keys.has(cell.itemKey)) return;
    keys.add(cell.itemKey);
  }
  return keys;
}
/** 共享入口已按 listToken 分发，此处以 rowToken 定位一行，不遍历其他列表或行。 */
export function createCompatNativeListController(token: string, enabled: () => boolean, initiallyShown = true) {
  const rows = new Map<string, NativeRowEntry>(), presented = new Set<NativeRowEntry>(), rendered = new Set<NativeRowEntry>();
  const hiddenRecycles = new Set<NativeRowEntry>(), resumed = new Set<NativeRowEntry>();
  let alive = true, shown = initiallyShown, addedResumedWindow = false;
  let epoch = 0, motion = 0, candidateGeneration = 0, scrollCheckedGeneration = -1, idleCheckedGeneration = -1;
  let pendingCheck: object | undefined;
  let cancelMeasurement: (() => void) | undefined;
  function invalidateCheck() { pendingCheck = undefined; cancelMeasurement?.(); cancelMeasurement = undefined; }
  function render(entry: NativeRowEntry, value: boolean) {
    if (entry.rendered === value) return;
    if (value && shown && hiddenRecycles.size) addedResumedWindow = true;
    entry.rendered = value;
    if (value) rendered.add(entry); else rendered.delete(entry);
    entry.notify(value);
  }
  function releaseHiddenRecycles() {
    for (const entry of hiddenRecycles) if (!entry.present) { render(entry, false); resumed.delete(entry); }
    hiddenRecycles.clear(); addedResumedWindow = false;
  }
  function hold(entry: NativeRowEntry) {
    if (!entry.rendered) return;
    // 新候选/新原生序号形成下一批；不能被尚未完成的旧快照耗尽重试机会。
    candidateGeneration++;
    hiddenRecycles.add(entry);
  }
  function settle(entry: NativeRowEntry, sequence: number, visible: boolean) {
    if (!hiddenRecycles.has(entry) || entry.sequence !== sequence) return;
    if (!visible) render(entry, false); else entry.confirmVisible?.(sequence);
    hiddenRecycles.delete(entry); resumed.delete(entry);
  }
  function trimCandidates() { if (!hiddenRecycles.size) { resumed.clear(); addedResumedWindow = false; } }
  function check(idle: boolean): CompatNativeVisibleCheck | undefined {
    if (!alive || !shown || pendingCheck || !hiddenRecycles.size
      || (idle ? idleCheckedGeneration : scrollCheckedGeneration) === candidateGeneration) return;
    if (idle) idleCheckedGeneration = candidateGeneration; else scrollCheckedGeneration = candidateGeneration;
    const request = {}, atEpoch = epoch, atMotion = motion;
    const candidates = [...hiddenRecycles].map(entry => ({ entry, sequence: entry.sequence }));
    pendingCheck = request;
    function finish() { if (pendingCheck === request) pendingCheck = undefined; }
    const current = () => alive && shown && epoch === atEpoch && motion === atMotion;
    return {
      fail: finish,
      accept(value) {
        if (pendingCheck !== request) return true;
        finish();
        if (!current()) return true;
        const keys = visibleKeys(value); if (!keys) return false;
        for (const { entry, sequence } of candidates) {
          // 已确认可见的旧 enqueue 不改变现有树；后续真实周期照常回收。
          settle(entry, sequence, keys.has(entry.itemKey));
        }
        trimCandidates(); return true;
      },
      async measure(query) {
        if (!current() || pendingCheck) return;
        pendingCheck = request;
        const listeners = new Set<() => void>();
        const signal: ScrollQuerySignal = { cancelled: false, onCancel(listener) {
          if (signal.cancelled) { listener(); return () => {}; }
          listeners.add(listener); return () => { listeners.delete(listener); };
        } };
        const cancel = () => { signal.cancelled = true; for (const listener of listeners) listener(); listeners.clear(); };
        cancelMeasurement = cancel;
        try {
          // 只核验曾收到歧义回收的行，每批最多 16 个；不测全部数据、不建立轮询。
          for (let offset = 0; offset < candidates.length && current() && !signal.cancelled; offset += NATIVE_RECYCLE_MEASURE_BATCH) {
            const batch = candidates.slice(offset, offset + NATIVE_RECYCLE_MEASURE_BATCH).flatMap(candidate => {
              if (!hiddenRecycles.has(candidate.entry) || candidate.entry.sequence !== candidate.sequence) return [];
              const id = candidate.entry.measureId?.();
              return id && /^[a-zA-Z_][a-zA-Z0-9_-]*$/.test(id) ? [{ ...candidate, id }] : [];
            });
            if (!batch.length) continue;
            const values = await query(batch.map(candidate => candidate.id), signal);
            if (!current() || signal.cancelled || pendingCheck !== request) return;
            const viewport = positiveRect(values[0]);
            if (!viewport) return;
            for (let index = 0; index < batch.length; index++) {
              const rect = positiveRect(values[index + 1]);
              if (rect) settle(batch[index]!.entry, batch[index]!.sequence, intersects(viewport, rect));
            }
            trimCandidates();
          }
        } catch {
          // 能力不可用/测量无效不是离屏证明，继续保留；下次真实快照仍可回收。
        } finally {
          finish(); listeners.clear(); if (cancelMeasurement === cancel) cancelMeasurement = undefined;
        }
      },
    };
  }
  return {
    register(rowToken: string, itemKey: string, notify: (present: boolean) => void, confirmVisible?: (sequence: number) => void, measureId?: () => string) {
      if (!alive) return () => {};
      const entry: NativeRowEntry = { itemKey, sequence: -1, present: false, rendered: false, notify, confirmVisible, measureId };
      rows.set(rowToken, entry);
      return () => { if (rows.get(rowToken) !== entry) return; rows.delete(rowToken); presented.delete(entry); rendered.delete(entry); hiddenRecycles.delete(entry); resumed.delete(entry); };
    },
    receive(input: unknown) {
      const value = (Array.isArray(input) ? input[0] : input) as Record<string, unknown> | null;
      if (!alive || !enabled() || !value || value.listToken !== token || typeof value.rowToken !== 'string'
        || typeof value.present !== 'boolean' || !Number.isSafeInteger(value.sequence) || Number(value.sequence) < 0) return;
      const entry = rows.get(value.rowToken);
      if (!entry || value.itemKey !== entry.itemKey || Number(value.sequence) <= entry.sequence) return;
      entry.sequence = Number(value.sequence);
      entry.present = value.present;
      if (entry.present) presented.add(entry); else presented.delete(entry);
      if (shown) {
        if (!entry.present && (resumed.has(entry) || value.uncertain === true)) hold(entry);
        else { hiddenRecycles.delete(entry); render(entry, entry.present); }
      } else if (entry.present) hiddenRecycles.delete(entry);
      else hold(entry);
    },
    // 保活 tab 隐藏不等于滚出窗口。保留当前少量卡片，避免图片返回时重新挂载闪烁。
    hide() {
      if (!alive || !shown) return;
      // 隐藏时程序改滚动位置，恢复可能另挂一批行但不派发 scroll。
      // 再隐藏时只淘汰上一次已被新窗口替换的旧 pending，不累积历史窗口。
      if (addedResumedWindow) releaseHiddenRecycles();
      shown = false; epoch++; invalidateCheck();
    },
    show() {
      if (!alive || shown) return;
      shown = true; epoch++; scrollCheckedGeneration = idleCheckedGeneration = -1;
      resumed.clear(); for (const entry of rendered) resumed.add(entry);
      for (const entry of presented) render(entry, true);
    },
    // 每批恢复/重排候选只校验一次；继续滚动则废弃快照，idle 最多再试一次。
    scroll(value?: unknown) {
      if (!alive || !shown) return;
      motion++; invalidateCheck();
      // 原生滚动已携带真实窗口，无须再跨桥；可解除之前查询失败的历史候选。
      const keys = hiddenRecycles.size ? visibleKeys(value) : undefined;
      if (keys) {
        for (const entry of hiddenRecycles) settle(entry, entry.sequence, keys.has(entry.itemKey));
        trimCandidates(); return;
      }
      return check(false);
    },
    layout() {
      if (!alive || !shown) return;
      motion++; invalidateCheck(); scrollCheckedGeneration = idleCheckedGeneration = -1;
      return check(false);
    },
    idle() { return check(true); },
    dispose() { if (!alive) return; alive = false; epoch++; invalidateCheck(); for (const entry of rendered) render(entry, false); presented.clear(); hiddenRecycles.clear(); resumed.clear(); rows.clear(); },
  };
}
