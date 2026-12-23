<script lang="ts">
import { defineComponent, type PropType } from '@mizar/vue';
import { primitiveTapPropOptions, usePrimitiveTap } from '../use-primitive-tap.ts';
import { useTextSlotRenderer } from '../lynx-text-slot.ts';
import { useUiConfig } from '../ui-config.ts';
import { textFontStyle } from '../font-scale.ts';
import { useRpxRenderer } from '../use-rpx-renderer.ts';
import type { MzLength } from '../length.ts';

export default defineComponent({
  name: 'MzText', inheritAttrs: false,
  props: {
    ...primitiveTapPropOptions,
    fontSize: [String, Number] as PropType<MzLength>,
    lineHeight: [String, Number] as PropType<MzLength>,
  },
  setup(props, { attrs, slots }) {
    const { attrs: renderAttrs, style: renderStyle } = useRpxRenderer();
    const config = useUiConfig(), tapBinding = usePrimitiveTap(props);
    const renderText = useTextSlotRenderer(slots);
    return () => {
      const sized = props.fontSize !== undefined || props.lineHeight !== undefined;
      const input = sized ? {
        ...attrs, style: renderStyle([attrs.style, textFontStyle(props.fontSize, props.lineHeight, config.value.fontScale)]),
        ...(config.value.fontScale === undefined ? {} : { 'enable-font-scaling': false }),
      } : renderAttrs(attrs);
      return renderText({ ...input, ...tapBinding() });
    };
  },
});
</script>
