<script lang="ts">
import { computed, defineComponent, h, onBeforeUpdate, shallowRef, triggerRef, type PropType, type VNode } from '@mizar/vue';
import { MizarError } from '@mizar/core';
import MzVirtualListItem from './MzVirtualListItem.vue';
// #ifdef APP
import NativeDataItem from './virtual-list/native-data-row.ts';
// #endif
import VirtualListSurface from './virtual-list/VirtualListSurface.vue';
// #ifndef APP
import MzVirtualListWindow from './MzVirtualListWindow.vue';
// #endif
import type { VirtualListScrollOptions } from './virtual-list.ts';
import { virtualListLayout } from './virtual-list.ts';
import { type VirtualDataRow } from './virtual-list/data-row.ts';

/** 统一列表入口：App 的数据行交给原生 list 回收，网页和小程序使用滚动窗口。 */
export default defineComponent({
  name: 'MzVirtualList', inheritAttrs: false,
  props: {
    items: { type: Array as PropType<readonly any[]>, default: undefined },
    itemKey: { type: String, default: 'id' },
    itemHeight: { type: [Number, Array, String] as PropType<number | readonly number[] | 'auto'>, default: 'auto' },
    estimatedItemHeight: Number,
    overscan: { type: Number, default: 3 },
    measurementKey: [String, Number],
    embedded: { type: Boolean, default: false },
    virtual: { type: Boolean, default: undefined },
    headerRecyclable: { type: Boolean, default: true },
    footerRecyclable: { type: Boolean, default: true },
  },
  setup(props, { attrs, slots, expose }) {
    let DataItem: import('@mizar/vue').Component = MzVirtualListItem;
    // #ifdef APP
    DataItem = NativeDataItem;
    // #endif
    const surface = shallowRef<any>();
    const dataRenderer = shallowRef(slots.default);
    onBeforeUpdate(() => {
      // 同一个手写 slot 函数也可能捕获已变的非响应闭包；只通知挂载内容，不唤醒离屏行壳。
      if (dataRenderer.value === slots.default) triggerRef(dataRenderer);
      else dataRenderer.value = slots.default;
    });
    const metadata = computed(() => props.items ? virtualListLayout(props.items, props.itemHeight === 'auto' ? 1 : props.itemHeight, props.itemKey, props.overscan) : undefined);
    const dataHorizontal = computed(() => attrs['scroll-orientation'] === 'horizontal');
    // 行壳只属于当前列表/当前位置；内容独立响应 dataRenderer 和行内字段。
    // APP 与 Vue 的 v-for + v-memo 相同，允许原生渲染器跳过已挂载且未改的同一行壳。
    const rowMemo: unknown[] = [];
    let previousAxis: string | undefined;
    const dataChildren = computed<VNode[]>((previous) => {
      const layout = metadata.value;
      if (!props.items) return [];
      const children: VNode[] = [];
      const axis = dataHorizontal.value ? 'width' : 'height';
      const sameAxis = previousAxis === axis;
      for (let index = 0; index < props.items.length; index++) {
        const item = props.items[index], key = layout!.keys[index];
        const height = Array.isArray(props.itemHeight) ? props.itemHeight[index] : typeof props.itemHeight === 'number' ? props.itemHeight : undefined;
        const estimate = height ?? props.estimatedItemHeight;
        const old = previous?.[index], oldRow = old?.props?.dataRow as VirtualDataRow | undefined;
        const sameRow = oldRow && oldRow.item === item && oldRow.key === key && oldRow.height === height;
        if (old && sameRow && old.props!['estimated-main-axis-size-px'] === estimate
          && (height === undefined || sameAxis)) {
          children.push(old);
          continue;
        }
        // 原生 item-key 只接受字符串；显式区分数字/字符串并隔离保留头尾键。
        const nativeKey = 'mz:data:' + (typeof key === 'number' ? 'n:' : 's:') + key;
        const dataRow = sameRow ? oldRow : { item, index, key, height, measuring: false as const };
        const node = h(DataItem, { key: nativeKey, 'item-key': nativeKey,
          dataRow, dataRenderer,
          'estimated-main-axis-size-px': estimate,
          // #ifndef APP
          style: height === undefined ? undefined : `${axis}:${height}px`,
          // #endif
        });
        // #ifdef APP
        (node as VNode & { memo: unknown[] }).memo = rowMemo;
        // #endif
        children.push(node);
      }
      previousAxis = axis;
      return children;
    });
    const dataOffset = () => slots.header ? 1 : 0;
    expose({
      invoke: (command: any) => surface.value?.invoke(command) ?? { exec: () => command.fail?.({ code: 'UNSUPPORTED', message: '列表尚未挂载' }) },
      scrollToTop: (options?: any) => surface.value?.scrollToTop(options),
      scrollToIndex(index: number, options?: VirtualListScrollOptions) {
        return surface.value?.scrollToIndex(props.items && !props.embedded ? index + dataOffset() : index, options) ?? false;
      },
      getLayout() {
        const value = surface.value?.getLayout();
        if (!value || !props.items || props.embedded) return value;
        const offset = dataOffset();
        return { ...value, count: props.items.length, start: Math.max(0, value.start - offset), end: Math.min(props.items.length, Math.max(0, value.end - offset)) };
      },
      rowOffset: (index: number) => surface.value?.rowOffset(props.items && !props.embedded ? index + dataOffset() : index),
      get nativeElement() { return surface.value?.nativeElement; },
      get parent() { return surface.value?.parent; },
      get $el() { return surface.value?.$el; },
      getBoundingClientRect: () => surface.value?.getBoundingClientRect?.(),
    });
    return () => {
      // #ifdef APP
      if (props.embedded) throw new MizarError('INVALID_ARGUMENT', 'App 列表必须独立拥有滚动，请将头尾内容放入同一 MzVirtualList，不能嵌套同向滚动窗口');
      // #endif
      // #ifndef APP
      // 同一个非原生滚动 owner 内的兼容窗口，App 不再使用第二套 JS 虚拟滚动。
      if (props.embedded) return h(MzVirtualListWindow, { ...attrs, ...props, ref: surface, items: props.items ?? [] }, slots);
      // #endif
      const forward = { ...attrs, ref: surface, virtual: props.virtual ?? true,
        estimatedItemHeight: props.estimatedItemHeight, measurementKey: props.measurementKey, 'preload-buffer-count': attrs['preload-buffer-count'] ?? props.overscan };
      // #ifdef APP
      // 来自引擎的有界可见单元信息用于 rangeChange 和同步几何查询，不触发 JS 全量测高。
      (forward as Record<string, unknown>)['need-visible-item-info'] ??= true;
      // #endif
      if (props.items && attrs.onRangeChange) (forward as Record<string, unknown>).onRangeChange = (value: any) => {
        const offset = dataOffset(), range = { ...value, start: Math.max(0, value.start - offset), end: Math.min(props.items!.length, Math.max(0, value.end - offset)), total: props.items!.length, count: props.items!.length };
        const listeners = Array.isArray(attrs.onRangeChange) ? attrs.onRangeChange : [attrs.onRangeChange];
        for (const listener of listeners) if (typeof listener === 'function') listener(range);
      };
      return h(VirtualListSurface, forward, { default: () => {
        const children: any[] = [];
        // 切回声明式模式也必须读取，立即释放 computed 中旧数据行 VNodes/metadata。
        const rowChildren = dataChildren.value;
        // App 头尾也交给原生窗口；不能让大头部/尚未到达的尾部提前创建全部内容。
        let headerRecyclable = props.headerRecyclable, footerRecyclable = props.footerRecyclable;
        // #ifndef APP
        headerRecyclable = footerRecyclable = false;
        // #endif
        if (slots.header) children.push(h(MzVirtualListItem, { key: '__mz-header', 'item-key': '__mz-header', header: true, 'full-span': true, recyclable: headerRecyclable }, { default: slots.header }));
        if (props.items) {
          children.push(...rowChildren);
        } else children.push(...(slots.default?.() ?? []));
        if (slots.footer) children.push(h(MzVirtualListItem, { key: '__mz-footer', 'item-key': '__mz-footer', footer: true, 'full-span': true, recyclable: footerRecyclable }, { default: slots.footer }));
        return children;
      } });
    };
  },
});
</script>
