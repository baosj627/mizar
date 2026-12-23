<script setup lang="ts">
import { nextTick, onMounted, onHide, onShow, onUnmounted, usePageContext, watch } from '@mizar/vue';
import { MzView, canQueryUiRects, queryUiRects } from '@mizar/ui-platform';
import { MizarError } from '@mizar/core';
import { bindUiGeometryNode } from '../../core/src/ui-geometry-binding.ts';
import { intersectNodeRects } from '../../core/src/ui-geometry.ts';
import type { UiGeometrySignal } from '../../core/src/ui-geometry.ts';
import { useNodePage } from './node-context.ts';
import { ScrollMeasurementStaleError, isScrollMeasurementStale, useScrollOwner } from './scroll-owner.ts';
import { uiMeasureId, uiRect } from './use-ui-measurement.ts';
defineOptions({ inheritAttrs: false });
const props = defineProps<{ nodeId: string }>();
const emit = defineEmits<{ unavailable: [error: MizarError]; tap: [] }>();
const page = useNodePage(), owner = useScrollOwner(), renderedId = uiMeasureId('public-node'), listeners = new Set<() => void>();
const scope = usePageContext();
let alive = true, mounted = false, revision = 0, boundId = props.nodeId, unbind: (() => void) | undefined;
function invalidate() { if (!alive) return; revision++; for (const listener of [...listeners]) listener(); }
const stopWindow = page?.subscribe(invalidate);
function unavailable(error: unknown) { emit('unavailable', new MizarError(error instanceof MizarError ? error.code : 'SYSTEM_ERROR', 'The geometry node could not be bound', { operation: 'measureNode' })); }
async function measure(signal: UiGeometrySignal) {
  // A scroll/pane resize can race one native callback. Discard it and perform
  // at most three real reads, never combining old coordinates with new bounds.
  for (let attempt = 0; attempt < 3; attempt++) {
    await nextTick();
    if (!alive || !scope.visible || signal.cancelled || !page?.active()) throw new MizarError('CANCELLED', 'The geometry node is hidden or disposed');
    const version = revision, pageViewport = page.viewport(); if (!pageViewport) throw new MizarError('UNSUPPORTED', 'The viewport has not been measured');
    try {
      if (owner) {
        const snapshot = await owner.measure([renderedId], signal);
        if (!alive || !scope.visible || signal.cancelled || !page.active()) throw new MizarError('CANCELLED', 'The geometry node is hidden or disposed');
        if (version !== revision) throw new ScrollMeasurementStaleError();
        const rect = snapshot.rects?.get(renderedId); if (!rect) throw new MizarError('UNSUPPORTED', 'The scroll owner did not provide current node geometry');
        return { rect, viewport: intersectNodeRects(snapshot.viewport, pageViewport), scrollTop: snapshot.scrollTop };
      }
      const values = await queryUiRects([renderedId], signal, renderedId);
      if (!alive || !scope.visible || signal.cancelled || !page.active()) throw new MizarError('CANCELLED', 'The geometry node is hidden or disposed');
      if (version !== revision) throw new ScrollMeasurementStaleError();
      if (values.length !== 1) throw new MizarError('SYSTEM_ERROR', 'The node geometry was incomplete');
      return { rect: uiRect(values[0]), viewport: pageViewport, scrollTop: null };
    } catch (error) { if (!isScrollMeasurementStale(error) || attempt === 2) throw error; }
  }
  throw new MizarError('SYSTEM_ERROR', 'The geometry node did not settle');
}
function bind() {
  if (!mounted || !alive || !scope.visible || unbind) return;
  if (!page) { unavailable(new MizarError('NOT_INITIALIZED', 'MzNode requires a mounted MzPage')); return; }
  try { unbind = bindUiGeometryNode({ nodeId: boundId, page, measure, available: () => scope.visible && canQueryUiRects(), subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); } }); }
  catch (error) { unavailable(error); }
}
onMounted(() => { mounted = true; bind(); });
onHide(() => { revision++; unbind?.(); unbind = undefined; }); onShow(bind);
if (owner) watch(owner.epoch, invalidate, { flush: 'sync' });
watch(() => props.nodeId, next => { if (next === boundId) return; unbind?.(); unbind = undefined; unavailable(new MizarError('INVALID_ARGUMENT', 'nodeId is immutable; remount MzNode with a new key')); });
onUnmounted(() => { alive = false; unbind?.(); stopWindow?.(); listeners.clear(); });
</script>
<template><MzView v-bind="$attrs" :id="renderedId" :flatten="false" @layoutchange="invalidate" @tap="emit('tap')"><slot /></MzView></template>
