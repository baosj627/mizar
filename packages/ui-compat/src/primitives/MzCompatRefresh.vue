<script setup lang="ts">
import { useCompatElement } from './element.ts';
// #ifdef MP
import { provideTaroCompatRefresh } from './taro-refresh.ts';
// #endif
defineOptions({ inheritAttrs: false });
const { element, renderAttrs, exposed } = useCompatElement('refresh');
// #ifdef MP
const owner = provideTaroCompatRefresh(renderAttrs);
const originalInvoke = exposed.invoke;
exposed.invoke = call => {
  if (call.method !== 'autoStartRefresh' && call.method !== 'finishRefresh') return originalInvoke(call);
  return { exec() {
    const accepted = call.method === 'autoStartRefresh' ? owner.start() : owner.finish();
    if (!accepted) { call.fail?.({ code: 'NOT_INITIALIZED' }); throw new Error('Refresh scroll owner is unavailable'); }
    call.success?.({});
  } };
};
function rootAttrs() {
  const attrs = { ...renderAttrs() };
  for (const key of ['onStartrefresh','onRefreshstatechange','onHeaderoffset','enable-refresh']) delete attrs[key];
  return attrs;
}
// #endif
defineExpose(exposed);
</script>
<template>
<!-- #ifndef MP -->
<refresh ref="element" v-bind="renderAttrs()"><slot /></refresh>
<!-- #endif -->
<!-- #ifdef MP -->
<view ref="element" v-bind="rootAttrs()"><slot /></view>
<!-- #endif -->
</template>
