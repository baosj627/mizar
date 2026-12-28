<script lang="ts">
import { cloneVNode, computed, defineComponent, h, nextTick, onMounted, onUnmounted, provide, shallowRef, watch, type PropType } from '@mizar/vue';
// #ifndef APP
import MzVirtualList from '../MzVirtualListWindow.vue';
import VirtualListFlowWindow from './VirtualListFlowWindow.vue';
import { scrollNodeId } from '../scroll-owner.ts';
// #endif
import MzCompatScroll from './VirtualListScroll.vue';
import { useCompatElement } from './element.ts';
import { createCompatListTopController } from './list-scroll-top.ts';
import { compatListCanVirtualize, compatListEstimate, compatListRows, compatVirtualListKey, shouldResetInitialAnchor, type CompatVirtualRow, type InitialListBatch } from './native-list.ts';
// #ifdef APP
import { onHide, onShow, onUnload, usePageContext } from '@mizar/vue';
import { useOptionalWorkBudget } from '../optional-work.ts';
import { queryLynxRects } from '../primitives/scroll-query.ts';
import { useNativeListLifecycle } from './native-list-event.ts';
import { compatListCanLazyNative, compatNativeListKey, compatNativeListToken, createCompatNativeListController, type CompatNativeListContext, type CompatNativeVisibleCheck } from './native-list.ts';
// #endif
// #ifdef MP
import { useTaroCompatRefresher } from './taro-refresh.ts';
// #endif

type VirtualRef = {
  scrollToIndex(index: number, options?: { alignTo?: 'top' | 'bottom'; offset?: number; animated?: boolean }): boolean;
  getLayout(): { count: number; totalHeight: number; start: number; end: number; origin: number; viewportHeight: number } | undefined;
  rowOffset(index: number): { top: number; height: number; key: string | number } | undefined;
};
type Command = { method: string; params?: Record<string, any>; success?(value: any): void; fail?(error: any): void };
function call(listener: unknown, event: unknown): void {
  if (Array.isArray(listener)) listener.forEach(item => call(item, event));
  else if (typeof listener === 'function') listener(event);
}
// 只读一次 Lynx 的同步宿主信息；通用 App 包亦可用。未知宿主按不钳制处理。
let clampsAtTop = false;
// #ifdef APP
declare const SystemInfo: { readonly platform?: string } | undefined;
clampsAtTop = typeof SystemInfo !== 'undefined' && SystemInfo?.platform === 'iOS';
// #endif
const VisibleRow = defineComponent({
  name: 'MzCompatVirtualRow', props: { row: { type: Object as PropType<CompatVirtualRow>, required: true } },
  setup(props) { return () => cloneVNode(props.row.vnode); },
});

export default defineComponent({
  name: 'MzVirtualListSurface', inheritAttrs: false,
  props: { virtual: { type: Boolean, default: undefined }, estimatedItemHeight: Number, measurementKey: [String, Number] },
  emits: ['rangeChange'],
  setup(props, { attrs, slots, expose, emit }) {
    const legacy = useCompatElement('list'), element = legacy.element;
    const scroller = shallowRef<any>(), virtualList = shallowRef<VirtualRef>();
    // #ifndef APP
    const viewportId = scrollNodeId('list-viewport');
    // #endif
    const virtualRows = shallowRef(false); provide(compatVirtualListKey, virtualRows);
    const topController = createCompatListTopController(() => virtualRows.value ? scroller.value : element.value, invoke, () => {
      // #ifdef APP
      return true;
      // #else
      return false;
      // #endif
    }, clampsAtTop);
    watch([element, scroller], topController.cancel, { flush: 'sync' });
    onUnmounted(topController.dispose);
    function topTouchAttrs(input: Record<string, any>) {
      const result = { ...input }, listener = result.onTouchstart ?? result.bindtouchstart;
      delete result.bindtouchstart;
      result.onTouchstart = (event: unknown) => {
        initialBatch = undefined;
        topController.cancel(); call(listener, event);
      };
      return result;
    }
    // #ifdef APP
    const nativeEnabled = shallowRef(false), listToken = compatNativeListToken('list');
    const optionalWork = useOptionalWorkBudget(), scrollOwner = {};
    // 只在原生拖动/惯性状态切换时通知；不增加逐帧事件，销毁或隐藏后不能留下忙标记。
    let listVisible = true;
    if (optionalWork) {
      const release = () => { listVisible = false; optionalWork.scroll(scrollOwner, false); };
      onHide(release); onShow(() => { listVisible = true; }); onUnload(release); onUnmounted(release);
    }
    // useAttrs 是粗粒度依赖；行不能直接订阅整个列表的 attrs，否则任何父更新都唤醒 N 个行壳。
    const nativeHorizontal = computed(() => attrs['scroll-orientation'] === 'horizontal');
    let nativeLayout: ReturnType<VirtualRef['getLayout']>, nativeTop = 0;
    const nativeOffsets = new Map<number, { top: number; height: number; key: string | number }>();
    let shown = true, pageKey: string | undefined;
    try { const page = usePageContext(); shown = page.visible; pageKey = page.key; } catch {}
    listVisible = shown;
    if (!shown) topController.hide();
    onHide(topController.hide); onShow(topController.show); onUnload(topController.dispose);
    const nativeRows = createCompatNativeListController(listToken, () => nativeEnabled.value, shown);
    provide<CompatNativeListContext>(compatNativeListKey, { token: listToken, enabled: nativeEnabled,
      estimate: () => compatListEstimate([], props.estimatedItemHeight), horizontal: () => nativeHorizontal.value, register: nativeRows.register });
    useNativeListLifecycle(listToken, nativeRows.receive);
    onHide(nativeRows.hide); onShow(nativeRows.show); onUnload(nativeRows.dispose); onUnmounted(nativeRows.dispose);
    function checkNativeVisible(check: CompatNativeVisibleCheck | undefined) {
      if (!check) return;
      const measure = () => { void check.measure((ids, signal) => queryLynxRects([String(legacy.renderAttrs().id), ...ids], signal)); };
      try { legacy.exposed.invoke({ method: 'getVisibleCells',
        success: value => { if (!check.accept(value)) measure(); },
        fail: () => { check.fail(); measure(); },
      }).exec(); }
      catch { check.fail(); measure(); }
    }
    // #endif
    let rows: CompatVirtualRow[] = [], alive = true, initialApplied = false;
    // 只处理首次异步填充，不在分页、历史消息前插或返回恢复时重新定位。
    let initialBatch: InitialListBatch | undefined = { end: 0 }, resetAnchor = false;
    function collectRows(children: unknown) {
      if (initialBatch && (attrs['scroll-orientation'] === 'horizontal' || Number(attrs['initial-scroll-index'] ?? attrs.initialScrollIndex) > 0
        || attrs['anchor-priority'] != null || attrs['anchor-align'] != null || attrs['anchor-visibility'] != null)) initialBatch = undefined;
      const collected = compatListRows(children, rows, initialBatch);
      if (initialBatch && (!collected || initialBatch.end > 0)) {
        resetAnchor = !!collected && shouldResetInitialAnchor(rows, collected, initialBatch.end);
        initialBatch = undefined;
      }
      return collected;
    }
    function publishRange(value: any) { emit('rangeChange', { ...value, total: value.total ?? value.count ?? rows.length }); }
    // #ifdef MP
    const legacyAttrs = useTaroCompatRefresher(() => virtualRows.value ? { ...legacy.renderAttrs(), 'scroll-y': false } : legacy.renderAttrs());
    // #endif
    function invoke(command: Command) {
      if (command.method.startsWith('scroll')) initialBatch = undefined;
      // #ifdef APP
      // iOS collection 默认路径会过早回执，且已回收首项可能无法定位；使用其双向原生 scroller。
      // Android/Harmony 与新 list-container 不读取此字段，保持各自原生滚动实现。
      if (command.method === 'scrollToPosition') command = { ...command, params: { useScroller: true, ...command.params } };
      // list 不支持 scroll-view 的 scrollTo；按当前真实偏移转成原生 scrollBy。
      if (command.method === 'scrollTo' || command.method === 'scrollToOffset') return { exec() {
        const params = command.params ?? {}, horizontal = attrs['scroll-orientation'] === 'horizontal';
        const target = Number(horizontal ? params.x ?? params.left ?? params.offset ?? 0 : params.offset ?? params.y ?? params.top ?? 0);
        if (!alive || !Number.isFinite(target)) { command.fail?.({ code: 'INVALID_ARGUMENT', message: '列表偏移必须是有限数字' }); return; }
        legacy.exposed.invoke({ method: 'getScrollInfo', success(value: any) {
          const current = Number(horizontal ? value?.scrollX : value?.scrollY);
          if (!alive || !Number.isFinite(current)) { command.fail?.({ code: 'INVALID_STATE', message: '尚未取得列表滚动位置' }); return; }
          legacy.exposed.invoke({ ...command, method: 'scrollBy', params: { offset: Math.max(0, target) - current - (target <= 0 ? 1 : 0) } }).exec();
        }, fail: command.fail }).exec();
      } };
      // #endif
      if (!virtualRows.value) return legacy.exposed.invoke(command);
      return { exec() {
        if (!alive) { command.fail?.({ code: 'CANCELLED', message: 'List owner disposed' }); return; }
        if (command.method === 'scrollToPosition') {
          const params = command.params ?? {};
          const index = params.itemKey !== undefined ? rows.findIndex(row => row.itemKey === String(params.itemKey)) : Number(params.position ?? params.index ?? 0);
          if (!Number.isInteger(index) || index < 0 || index >= rows.length) { command.fail?.({ code: 'INVALID_ARGUMENT', message: 'List item is unavailable' }); return; }
          // 第 0 行回顶不需要等待跨桥测量，也不会被估算误差留出空白。
          if (index === 0 && params.alignTo !== 'bottom' && scroller.value) {
            scroller.value.invoke({ ...command, method: 'scrollTo', params: { offset: Math.max(0, Number(params.offset) || 0), smooth: !!params.smooth } }).exec(); return;
          }
          const accepted = virtualList.value?.scrollToIndex(index, { alignTo: params.alignTo === 'bottom' ? 'bottom' : 'top', offset: Number(params.offset) || 0, animated: !!params.smooth });
          if (accepted) command.success?.({}); else command.fail?.({ code: 'UNSUPPORTED', message: 'List layout is not ready' });
          return;
        }
        if (!scroller.value) { command.fail?.({ code: 'UNSUPPORTED', message: 'List is not mounted' }); return; }
        scroller.value.invoke(command).exec();
      } };
    }
    expose({ invoke, scrollToTop: topController.scrollToTop,
      scrollToIndex(index: number, options: { alignTo?: 'top' | 'bottom'; offset?: number; animated?: boolean } = {}) {
        if (!Number.isInteger(index) || index < 0 || index >= rows.length) return false;
        initialBatch = undefined;
        topController.cancel();
        if (virtualRows.value) return virtualList.value?.scrollToIndex(index, options) ?? false;
        if (!element.value) return false;
        invoke({ method: 'scrollToPosition', params: { position: index, itemKey: rows[index]?.itemKey, alignTo: options.alignTo ?? 'top', offset: options.offset ?? 0, smooth: !!options.animated } }).exec();
        return true;
      },
      getLayout() {
        // #ifdef APP
        return nativeLayout;
        // #else
        return virtualList.value?.getLayout();
        // #endif
      },
      rowOffset(index: number) {
        // #ifdef APP
        return nativeOffsets.get(index);
        // #else
        return virtualList.value?.rowOffset(index);
        // #endif
      },
      get nativeElement() { return virtualRows.value ? scroller.value?.nativeElement : legacy.exposed.nativeElement; },
      get parent() { return virtualRows.value ? scroller.value?.parent : legacy.exposed.parent; },
      get $el() { return virtualRows.value ? scroller.value?.$el : legacy.exposed.$el; },
      getBoundingClientRect() { return virtualRows.value ? scroller.value?.getBoundingClientRect?.() : legacy.exposed.getBoundingClientRect(); } });
    function applyInitial() {
      if (initialApplied || !alive || !virtualRows.value) return;
      const index = Number(attrs['initial-scroll-index'] ?? attrs.initialScrollIndex ?? 0);
      if (!(index > 0)) { initialApplied = true; return; }
      initialApplied = !!virtualList.value?.scrollToIndex(index, { animated: false });
    }
    onMounted(() => { void nextTick(applyInitial); });
    onUnmounted(() => { alive = false; rows = []; });
    return () => {
      const children = slots.default?.() ?? [];
      // #ifdef APP
      const nextRows = collectRows(children) ?? [];
      if (rows !== nextRows && (rows.length !== nextRows.length || rows.some((row, index) => row.id !== nextRows[index]?.id))) { nativeOffsets.clear(); nativeLayout = undefined; }
      rows = nextRows;
      nativeEnabled.value = compatListCanLazyNative(attrs, props.virtual);
      const nativeAttrs = topTouchAttrs(legacy.renderAttrs()), nativeScroll = nativeAttrs.onScroll ?? nativeAttrs.bindscroll;
      const nativeState = nativeAttrs.onScrollstatechange ?? nativeAttrs.bindscrollstatechange;
      const nativeLayoutchange = nativeAttrs.onLayoutchange ?? nativeAttrs.bindlayoutchange;
      if (resetAnchor) nativeAttrs['mizar-list-reset-anchor'] = 1;
      delete nativeAttrs.bindscroll; delete nativeAttrs.bindscrollstatechange; delete nativeAttrs.bindlayoutchange;
      return h('list', { ...nativeAttrs, ref: element, 'mizar-list-token': listToken,
        onLayoutchange: (event: any) => { checkNativeVisible(nativeRows.layout()); call(nativeLayoutchange, event); },
        onScroll: (event: any) => {
          const detail = event?.detail ?? {}, horizontal = attrs['scroll-orientation'] === 'horizontal';
          nativeTop = Number(horizontal ? detail.scrollLeft : detail.scrollTop) || 0;
          if (nativeTop !== 0) initialBatch = undefined;
          const cells = detail.attachedCells;
          if (nativeOffsets.size) nativeOffsets.clear();
          let start = Infinity, end = 0;
          if (Array.isArray(cells)) for (const cell of cells) {
            if (!cell) continue;
            const index = Number(cell.index ?? cell.position), top = Number(horizontal ? cell.left : cell.top), bottom = Number(horizontal ? cell.right : cell.bottom);
            if (!Number.isInteger(index) || index < 0 || !Number.isFinite(top) || !Number.isFinite(bottom) || !(bottom > top)) continue;
            nativeOffsets.set(index, { key: cell.itemKey, top: top + nativeTop, height: bottom - top });
            start = Math.min(start, index);
            end = Math.max(end, index + 1);
          }
          if (nativeOffsets.size) {
            const previous = nativeLayout;
            nativeLayout = { count: rows.length, totalHeight: Number(horizontal ? detail.scrollWidth : detail.scrollHeight) || 0, origin: 0,
              viewportHeight: Number(horizontal ? detail.listWidth : detail.listHeight) || 0, start, end };
            if (!previous || previous.start !== nativeLayout.start || previous.end !== nativeLayout.end || previous.count !== nativeLayout.count) publishRange(nativeLayout);
          }
          checkNativeVisible(nativeRows.scroll(detail)); call(nativeScroll, event);
        },
        onScrollstatechange: (event: any) => {
          const state = Number(event?.detail?.state ?? event?.state);
          if (state === 2 || state === 3) initialBatch = undefined;
          topController.nativeState(state);
          if (optionalWork && listVisible && (state === 1 || state === 2 || state === 3)) optionalWork.scroll(scrollOwner, state !== 1, pageKey);
          if (state === 1) checkNativeVisible(nativeRows.idle());
          call(nativeState, event);
        },
      }, children);
      // #endif
      // #ifndef APP
      const collected = props.virtual !== false ? collectRows(children) : undefined;
      virtualRows.value = !!collected;
      if (!collected) {
        // #ifdef MP
        return h('scroll-view', { ...topTouchAttrs(legacyAttrs()), ref: element, style: [legacyAttrs().style, { flexDirection: legacyAttrs()['scroll-x'] ? 'row' : 'column' }] }, children);
        // #else
        return h('list', { ...topTouchAttrs(legacy.renderAttrs()), ref: element }, children);
        // #endif
      }
      rows = collected;
      const horizontal = attrs['scroll-orientation'] === 'horizontal';
      const columns = Math.max(1, Math.min(12, Number(attrs['span-count'] ?? attrs['column-count'] ?? 1) || 1));
      const flow = horizontal || columns > 1;
      const estimate = compatListEstimate(rows, props.estimatedItemHeight);
      const forward: Record<string, any> = topTouchAttrs(attrs);
      for (const name of ['list-type', 'span-count', 'column-count', 'initial-scroll-index', 'initialScrollIndex', 'lower-threshold-item-count', 'upper-threshold-item-count', 'preload-buffer-count', 'need-visible-item-info']) delete forward[name];
      forward['lower-threshold'] ??= Math.min(2000, Math.max(50, Number(attrs['lower-threshold-item-count'] ?? 2) * estimate));
      forward['upper-threshold'] ??= Math.min(2000, Math.max(50, Number(attrs['upper-threshold-item-count'] ?? 1) * estimate));
      const scrollListener = attrs.onScroll ?? attrs.bindscroll;
      delete forward.bindscroll;
      forward.onScroll = (event: any) => {
        if (flow) (virtualList.value as any)?.updateScroll(event);
        const layout = virtualList.value?.getLayout(), top = Number(event?.detail?.scrollTop);
        if (Number.isFinite(top) && top !== 0) initialBatch = undefined;
        if (!layout || !Number.isFinite(top)) { call(scrollListener, event); return; }
        // 保留旧回顶等消费者的字段；只遍历当前窗口，不扫描全部数据。
        const attachedCells = [];
        for (let index = layout.start; index < layout.end; index++) {
          const row = virtualList.value?.rowOffset(index);
          if (row) attachedCells.push({ itemKey: rows[index]?.itemKey, index, position: index, top: layout.origin + row.top - top, bottom: layout.origin + row.top + row.height - top });
        }
        call(scrollListener, { ...event, detail: { ...event.detail, attachedCells, listHeight: layout.viewportHeight, scrollHeight: layout.totalHeight } });
      };
      if (flow) return h(MzCompatScroll, { ...forward, id: viewportId, virtual: false, ref: scroller }, { default: () => h(VirtualListFlowWindow, {
        ref: virtualList, rows: collected, viewportId, horizontal, columns, waterfall: attrs['list-type'] === 'waterfall', estimate, measurementKey: props.measurementKey,
        overscan: Math.max(0, Math.min(32, Number(attrs['preload-buffer-count'] ?? 4))),
        onRangeChange: (range: unknown) => { applyInitial(); publishRange(range); },
        onScrollTo: (value: { offset: number; horizontal: boolean; animated: boolean }) => scroller.value?.invoke({ method: 'scrollTo', params: value.horizontal ? { x: value.offset, smooth: value.animated } : { offset: value.offset, smooth: value.animated } }).exec(),
      }) });
      return h(MzCompatScroll, { ...forward, virtual: true, ref: scroller }, { default: () => h(MzVirtualList, {
        ref: virtualList, items: collected, itemKey: 'id', itemHeight: 'auto', estimatedItemHeight: estimate, measurementKey: props.measurementKey, resetInitialAnchor: resetAnchor,
        overscan: Math.max(0, Math.min(32, Number(attrs['preload-buffer-count'] ?? 4))),
        onRangeChange: (range: unknown) => { applyInitial(); publishRange(range); },
      }, { default: ({ item }: { item: CompatVirtualRow }) => h(VisibleRow, { key: item.id, row: item }) }) });
      // #endif
    };
  },
});
</script>
