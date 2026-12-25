import { defineComponent, h, inject, onBeforeUpdate, onUnmounted, shallowRef, type PropType } from '@mizar/vue';
import { compatNativeListKey, compatNativeListToken, type CompatNativeListContext } from './native-list.ts';
import { VirtualDataContent, type VirtualDataRenderer, type VirtualDataRow } from './data-row.ts';

/**
 * Private App row for MzVirtualList :items. Its key is the component key;
 * it has no public ref, user events or arbitrary attrs. Declarative rows,
 * headers and footers still use the full MzVirtualListItem implementation.
 */
export default defineComponent({
  name: 'MzVirtualListItem',
  inheritAttrs: false,
  props: {
    itemKey: { type: String, required: true },
    dataRow: { type: Object as PropType<VirtualDataRow>, required: true },
    dataRenderer: { type: Object as PropType<VirtualDataRenderer>, required: true },
    estimatedMainAxisSizePx: Number,
  },
  setup(props) {
    const list = inject<CompatNativeListContext>(compatNativeListKey)!;
    const id = compatNativeListToken('row');
    // One render dependency per cell; presence/confirmation updates are batched.
    const revision = shallowRef(0);
    let registered: boolean | undefined, token = id, present = false, confirmation = '';
    let unregister: (() => void) | undefined;
    let measured: number | undefined, horizontal: boolean | undefined;
    let measure: ((event: any) => void) | undefined;
    let style: Record<string, string> | undefined;

    function reset() { measure = undefined; measured = undefined; style = undefined; }
    function sync(enabled: boolean) {
      if (registered === enabled) return;
      unregister?.();
      unregister = undefined;
      if (registered !== undefined) token = compatNativeListToken('row');
      registered = enabled;
      present = false;
      confirmation = '';
      reset();
      if (!enabled) return;
      unregister = list.register(token, props.itemKey, value => {
        if (present === value) return;
        present = value;
        measure = undefined; // ignore late reports from the previous mount
        revision.value++;
      }, sequence => {
        confirmation = token + ':' + sequence;
        revision.value++;
      }, () => id);
    }
    function syncGeometry() {
      const next = !!list.horizontal?.();
      if (horizontal !== next || (props.dataRow.height !== undefined && (measure || measured !== undefined))) reset();
      horizontal = next;
    }
    onBeforeUpdate(syncGeometry);
    onUnmounted(() => { unregister?.(); measure = undefined; });

    return () => {
      const lazy = list.enabled.value;
      sync(lazy);
      void revision.value;
      syncGeometry();
      const axis = horizontal ? 'width' : 'height';
      const row = props.dataRow, fixed = row.height;
      const visible = !lazy || present;
      const estimate = props.estimatedMainAxisSizePx;
      const size = fixed ?? (visible ? undefined : measured ??
        (estimate && estimate > 0 && Number.isFinite(estimate) ? Math.min(10000, estimate) : list.estimate()));
      if (size === undefined) style = undefined;
      else if (style?.[axis] !== size + 'px') style = { [axis]: size + 'px' };
      if (lazy && present && fixed === undefined && !measure) {
        const handler = (event: any) => {
          if (measure !== handler) return;
          const value = Number(event?.detail?.[axis]);
          if (Number.isFinite(value) && value > 0 && value <= 1000000) measured = value;
        };
        measure = handler;
      }
      const attrs: Record<string, unknown> = {
        id, 'item-key': props.itemKey, style, 'estimated-main-axis-size-px': estimate,
      };
      if (lazy) {
        attrs['mizar-lazy'] = true;
        attrs['mizar-list-row-token'] = token;
        attrs['mizar-list-visible-confirmation'] = confirmation;
        if (measure) attrs.onLayoutchange = measure;
      }
      return h('list-item', attrs, visible ? [h(VirtualDataContent, { row, renderer: props.dataRenderer })] : []);
    };
  },
});
