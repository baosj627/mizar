<script lang="ts">
import { cloneVNode, computed, defineComponent, h, nextTick, onMounted, onUnmounted, shallowRef, watch, type PropType } from '@mizar/vue';
import { scrollNodeId } from '../scroll-owner.ts';
import { createFlowLayout } from './flow-layout.ts';
import { compatBoolean, type CompatVirtualRow } from './native-list.ts';
// #ifdef MP
import { queryTaroRects as queryRects } from '../primitives/taro-scroll-query.ts';
// #else
import { queryLynxRects as queryRects } from '../primitives/scroll-query.ts';
// #endif

/** 横向及多列窗口：只创建当前窗口的业务 slot，不把长列表塞进一个大单元。 */
export default defineComponent({
  name: 'MzVirtualListFlowWindow',
  props: {
    rows: { type: Array as PropType<CompatVirtualRow[]>, required: true },
    viewportId: { type: String, required: true }, horizontal: Boolean, waterfall: Boolean,
    columns: { type: Number, default: 1 }, estimate: { type: Number, default: 120 }, overscan: { type: Number, default: 3 },
    measurementKey: [String, Number],
  },
  emits: ['rangeChange', 'scrollTo'],
  setup(props, { emit, expose }) {
    const id = scrollNodeId('list-flow'), dimensions = shallowRef({ width: 0, height: 0 }), offset = shallowRef(0), revision = shallowRef(0);
    const measured = new Map<string, number>(), nodeIds = new Map<string, string>();
    let alive = true, pending = false, querying = false, moving = false, invalidated = false, measurementEpoch = 0, timer: ReturnType<typeof setTimeout> | undefined;
    const layout = computed(() => {
      revision.value;
      return createFlowLayout(props.rows.map(row => ({ ...row, fullSpan: compatBoolean(row.vnode.props?.['full-span']) || compatBoolean(row.vnode.props?.header) || compatBoolean(row.vnode.props?.footer) })), measured, {
        crossSize: props.horizontal ? dimensions.value.height : dimensions.value.width, columns: props.columns,
        estimate: props.estimate, horizontal: props.horizontal, waterfall: props.waterfall,
      });
    });
    const viewport = () => props.horizontal ? dimensions.value.width : dimensions.value.height;
    const visible = computed(() => viewport() > 0 ? layout.value.visible(offset.value, viewport(), Math.max(0, Math.min(32, props.overscan))) : layout.value.cells.slice(0, 8));
    function nodeId(key: string) { let value = nodeIds.get(key); if (!value) { value = scrollNodeId('list-flow-cell'); nodeIds.set(key, value); } return value; }
    function schedule() {
      if (!alive || pending || moving) return;
      pending = true;
      void nextTick(async () => {
        pending = false; if (!alive || querying || moving) return;
        if (invalidated) { invalidated = false; measured.clear(); revision.value++; }
        querying = true;
        const epoch = measurementEpoch;
        const snapshot = visible.value.map(cell => ({ cell, id: nodeId(cell.key) }));
        try {
          const rects = await queryRects([props.viewportId, ...snapshot.map(entry => entry.id)]) as any[];
          if (!alive || moving || epoch !== measurementEpoch) return;
          const root = rects[0]; let changed = false;
          if (root?.width > 0 && root?.height > 0 && (Math.abs(root.width - dimensions.value.width) > 0.5 || Math.abs(root.height - dimensions.value.height) > 0.5)) {
            // 宽度变化会改变换行；丢弃旧高度，不能沿用另一个尺寸的布局。
            if (dimensions.value.width && Math.abs(root.width - dimensions.value.width) > 0.5) measured.clear();
            dimensions.value = { width: root.width, height: root.height }; changed = true;
          }
          snapshot.forEach(({ cell }, index) => {
            const rect = rects[index + 1], size = Number(props.horizontal ? rect?.width : rect?.height);
            if (Number.isFinite(size) && size > 0 && size <= 10000 && Math.abs(size - (measured.get(cell.key) ?? -1)) > 0.5) { measured.set(cell.key, size); changed = true; }
          });
          if (changed) { revision.value++; schedule(); }
        } catch { /* 布局尚未提交，等待下一次真实布局或滚动事件，不编造尺寸。 */ }
        finally { querying = false; if (invalidated) schedule(); }
      });
    }
    function updateScroll(event: any) {
      const detail = event?.detail ?? {}, value = Number(props.horizontal ? detail.scrollLeft : detail.scrollTop);
      if (Number.isFinite(value)) offset.value = Math.max(0, value);
      moving = true; if (timer) clearTimeout(timer);
      timer = setTimeout(() => { timer = undefined; moving = false; schedule(); }, 100);
    }
    function getLayout() {
      if (!(viewport() > 0)) return undefined;
      const cells = visible.value;
      return { count: props.rows.length, totalHeight: layout.value.total, start: cells[0]?.index ?? 0, end: cells.length ? cells[cells.length - 1]!.index + 1 : 0, origin: 0, viewportHeight: viewport() };
    }
    expose({ updateScroll, getLayout, rowOffset(index: number) {
      const cell = layout.value.cells[index]; return cell && { top: cell.main, height: cell.size, key: props.rows[index]!.itemKey };
    }, scrollToIndex(index: number, options: { alignTo?: string; offset?: number; animated?: boolean } = {}) {
      const cell = layout.value.cells[index]; if (!cell || !(viewport() > 0)) return false;
      const main = Math.max(0, cell.main + (options.alignTo === 'bottom' ? cell.size - viewport() : 0) + (options.offset ?? 0));
      emit('scrollTo', { offset: main, horizontal: props.horizontal, animated: !!options.animated }); return true;
    } });
    watch(() => props.rows, () => {
      const keys = new Set(props.rows.map(row => row.id));
      for (const key of measured.keys()) if (!keys.has(key)) measured.delete(key);
      for (const key of nodeIds.keys()) if (!keys.has(key)) nodeIds.delete(key);
      schedule();
    });
    watch(() => props.measurementKey, () => { measurementEpoch++; invalidated = true; schedule(); });
    watch(visible, () => { const value = getLayout(); if (value) emit('rangeChange', value); schedule(); });
    onMounted(schedule);
    onUnmounted(() => { alive = false; if (timer) clearTimeout(timer); measured.clear(); nodeIds.clear(); });
    return () => h('view', { id, class: 'mz-virtual-list__flow', style: { position: 'relative', flexShrink: 0,
      width: props.horizontal ? layout.value.total + 'px' : '100%', height: props.horizontal ? '100%' : layout.value.total + 'px' }, onLayoutchange: schedule },
    visible.value.map(cell => h('view', { key: cell.key, style: { position: 'absolute',
      top: (props.horizontal ? 0 : cell.main) + 'px', left: (props.horizontal ? cell.main : cell.cross) + 'px',
      width: props.horizontal ? undefined : cell.crossSize + 'px', height: props.horizontal ? '100%' : undefined,
      display: 'flex', flexDirection: 'column' } }, [h('view', { id: nodeId(cell.key), style: { flexShrink: 0, minWidth: '1px', minHeight: '1px', display: 'flex', flexDirection: 'column' }, onLayoutchange: schedule }, [cloneVNode(props.rows[cell.index]!.vnode)])])));
  },
});
</script>
