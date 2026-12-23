import { defineComponent, h } from '@mizar/vue';
import { MzView } from '@mizar/ui-platform';
import { primitiveTapPropOptions, usePrimitiveTap } from './use-primitive-tap.ts';
import { useRpxRenderer } from './use-rpx-renderer.ts';
import { readRoutePaintGate, ROUTE_PAINT_GATE_TAG } from './route-paint-gate.ts';

/** 内部实验路由壳：必须显式 opt-in，AppShell 不自动开启；不改变 PageSlot 生命周期。 */
export default defineComponent({
  name: 'MzRouteSurfaceView', inheritAttrs: false,
  props: { android: Boolean, allowHiddenPaint: Boolean, ...primitiveTapPropOptions },
  setup(props, { attrs, slots }) {
    const gated = readRoutePaintGate(props.android, props.allowHiddenPaint);
    if (!gated) return () => {
      // Vue accepts a listener array even when the Taro component's emit type exposes a single callback.
      const viewAttrs: Record<string, unknown> = { ...attrs, onTap: props.onTap, onTapOnce: props.onTapOnce };
      return h(MzView, viewAttrs, slots);
    };
    const tapBinding = usePrimitiveTap(props);
    const { attrs: renderAttrs } = useRpxRenderer();
    // 根 tag 只在 setup 选择一次；后续撤销白名单只关闭优化，不替换整棵树。
    return () => h(ROUTE_PAINT_GATE_TAG, renderAttrs({ ...attrs, style: [{ display: 'flex' }, attrs.style], ...tapBinding(),
      'retain-hidden-paint': props.android && props.allowHiddenPaint }), slots.default?.());
  },
});
