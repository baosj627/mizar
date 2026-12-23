<script lang="ts">
import { defineComponent } from '@mizar/vue';
import { useTextSlotRenderer } from '../../../ui/src/lynx-text-slot.ts';
import { useCompatElement } from './element.ts';

export default defineComponent({
  name: 'MzCompatText', inheritAttrs: false,
  setup(_props, { slots, expose }) {
    const { renderAttrs, exposed } = useCompatElement('text', true);
    const renderText = useTextSlotRenderer(slots);
    expose(exposed);
    return () => renderText(renderAttrs());
  },
});
</script>
