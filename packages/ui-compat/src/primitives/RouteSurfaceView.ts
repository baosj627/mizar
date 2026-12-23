import { defineComponent, h, shallowRef } from '@mizar/vue';
import MzCompatView from './MzCompatView.vue';
import { useCompatElement } from './element.ts';
import { readRoutePaintGate, ROUTE_PAINT_GATE_TAG } from '@mizar/ui/internal/route-paint-gate';

/** 内部实验，必须显式 opt-in；不从 composite/hardwareLayer 自动开启。 */
export default defineComponent({
  name: 'MzCompatRouteSurfaceView', inheritAttrs: false,
  props: { android: Boolean, allowHiddenPaint: Boolean },
  setup(props, { attrs, slots, expose }) {
    const gated = readRoutePaintGate(props.android, props.allowHiddenPaint);
    if (gated) {
      const { renderAttrs, exposed } = useCompatElement('view', true);
      expose(exposed);
      return () => {
        const rendered = renderAttrs();
        return h(ROUTE_PAINT_GATE_TAG, { ...rendered, style: { display: 'flex', ...rendered.style },
          'retain-hidden-paint': props.android && props.allowHiddenPaint }, slots.default?.());
      };
    }
    const view = shallowRef<InstanceType<typeof MzCompatView>>();
    expose({ invoke: (...args: any[]) => (view.value as any)?.invoke(...args),
      get nativeElement() { return (view.value as any)?.nativeElement; },
      get parent() { return (view.value as any)?.parent; },
      get $el() { return (view.value as any)?.$el; },
      getBoundingClientRect: () => (view.value as any)?.getBoundingClientRect() });
    return () => h(MzCompatView, { ...attrs, ref: view }, slots);
  },
});
