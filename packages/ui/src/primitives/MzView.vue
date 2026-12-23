<script setup lang="ts">
import { usePrimitiveTap, type PrimitiveTapProps } from '../use-primitive-tap.ts';
import { useRpxRenderer } from '../use-rpx-renderer.ts';
import { onScopeDispose } from '@mizar/vue';
import { createCompatWebLongPress } from '../virtual-list/web-longpress.ts';
const { attrs: renderAttrs } = useRpxRenderer();
const web = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web';
let hold: ReturnType<typeof createCompatWebLongPress> | undefined;
let listener: unknown;
if (web) onScopeDispose(() => { listener = undefined; hold?.dispose(); });
function bindings(attrs: Record<string, unknown>) {
  const input = { ...attrs, ...tapBinding() };
  if (!web) return renderAttrs(input);
  listener = attrs.onLongpress;
  if (typeof listener === 'function' || Array.isArray(listener)) {
    hold ??= createCompatWebLongPress(() => listener, () => !!listener);
    return renderAttrs(hold.attrs(input));
  }
  hold?.dispose();
  hold = undefined;
  return renderAttrs(input);
}
defineOptions({ inheritAttrs: false });
const props = defineProps<PrimitiveTapProps>();
const tapBinding = usePrimitiveTap(props);
</script>
<!-- 单次绑定避免 Vue mergeProps 再拷贝已经归一化的稳定 style。 -->
<template><view v-bind="bindings($attrs)"><slot /></view></template>
<style lang="scss">
@use '../media-glass-utility';
/* #ifdef APP-ANDROID || APP-HARMONY */
@use '../live-glass' as glass;
.mz-glass-icon { @include glass.smoke; }
/* #endif */
</style>
