<script setup lang="ts">
import { computed, nextTick, onHide, onShow, onUnmounted, ref, shallowRef, watch } from '@mizar/vue';
import { MzView, MzText, queryUiRects } from '@mizar/ui-platform';
import MzRootPortal from './MzRootPortal.vue';
import { anchorUiPanel } from './interactive-geometry.ts';
import type { UiAnchorOptions } from './interactive-geometry.ts';
import { useUiBounds } from './use-ui-bounds.ts';
import { usePaneFrame } from './pane-context.ts';
import { useUiConfig } from './ui-config.ts';
import { useScrollOwner } from './scroll-owner.ts';
import type { ScrollQuerySignal } from './scroll-owner.ts';
import { uiMeasureId, uiRect, useUiMeasurement } from './use-ui-measurement.ts';
import type { UiRect } from './use-ui-measurement.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<UiAnchorOptions & { modelValue: boolean; anchorId: string; anchorRootId?: string; title?: string; footerId?: string }>(), { placement: 'auto', align: 'start' });
const anchorOptions = computed(() => ({ ...props, gap: props.gap === undefined ? designPx(6) : props.gap, maxHeight: props.maxHeight === undefined ? designPx(400) : props.maxHeight }));
const emit = defineEmits<{ close: [reason: string]; unavailable: [error: unknown] }>();
const config = useUiConfig(), bounds = useUiBounds(), pane = usePaneFrame(), owner = useScrollOwner();
const rootId = uiMeasureId('dropdown-root'), panelId = uiMeasureId('dropdown-panel'), shown = ref(true);
const geometry = shallowRef<ReturnType<typeof anchorUiPanel> | null>(null); let anchor: UiRect | null = null, measuredHeight: number | undefined;
function placementOptions() { return { ...anchorOptions.value, panelWidth: props.panelWidth ?? Math.max(anchor?.width ?? 0, designPx(240)) }; }
const closing = ref(false); let alive = true, version = 0, cancelQuery: (() => void) | undefined;
const idValid = computed(() => /^[A-Za-z][\w-]{0,100}$/.test(props.anchorId) && (!props.anchorRootId || /^[A-Za-z][\w-]{0,100}$/.test(props.anchorRootId)));
const style = computed(() => { const box = bounds.value, result = geometry.value; return result && box ? { left: `${result.left + box.left - (pane?.value?.left ?? 0)}px`, top: `${result.top + box.top - (pane?.value?.top ?? 0)}px`, width: `${result.width}px`, maxHeight: `${result.maxHeight}px`, backgroundColor: config.value.theme.surface, borderColor: config.value.theme.border, visibility: measuredHeight === undefined ? 'hidden' : 'visible' } : {}; });
function stop() { ++version; cancelQuery?.(); cancelQuery = undefined; }
function close(reason: string) { if (closing.value || !props.modelValue) return; closing.value = true; stop(); emit('close', reason); }
function unavailable(error: unknown) { if (!alive || !shown.value || !props.modelValue || closing.value) return; emit('unavailable', error); close('unavailable'); }
async function measurePanel() {
  cancelQuery?.(); const generation = ++version, callbacks = new Set<() => void>();
  const signal: ScrollQuerySignal = { cancelled: false, onCancel(fn) { callbacks.add(fn); if (signal.cancelled) fn(); return () => callbacks.delete(fn); } };
  cancelQuery = () => { signal.cancelled = true; for (const fn of callbacks) fn(); callbacks.clear(); };
  try {
    await nextTick(); if (!alive || !shown.value || !props.modelValue || closing.value || generation !== version) return;
    const values = await queryUiRects([panelId, ...(props.footerId ? [props.footerId] : [])], signal, rootId); if (!alive || !shown.value || !props.modelValue || generation !== version || signal.cancelled) return;
    const box = uiRect(values[0]); if (!(box.height > 0 && box.width > 0)) throw new Error('Anchored dropdown panel is not measurable');
    if (props.footerId) { const footer = uiRect(values[1]); if (!(footer.height > 0) || footer.top < box.top - .5 || footer.top + footer.height > box.top + box.height + .5) throw new Error('Anchored dropdown has insufficient room for its confirmation controls'); }
    measuredHeight = box.height;
    if (anchor && bounds.value) geometry.value = anchorUiPanel(anchor, bounds.value, placementOptions(), measuredHeight);
  } catch (error) { if (!signal.cancelled && generation === version) unavailable(error); }
  finally { callbacks.clear(); }
}
const measurement = useUiMeasurement({ enabled: () => props.modelValue && shown.value && !!bounds.value && idValid.value && !closing.value, ids: () => [props.anchorId], get ancestorId() { return props.anchorRootId; },
  onMeasure(values) { anchor = values[0]!; if (!bounds.value) return; try { geometry.value = anchorUiPanel(anchor, bounds.value, placementOptions(), measuredHeight); void measurePanel(); } catch (error) { unavailable(error); } }, onUnavailable: unavailable,
});
function reset() { stop(); closing.value = false; geometry.value = null; anchor = null; measuredHeight = undefined; if (!props.modelValue) return; if (!idValid.value) { unavailable(new Error('Dropdown requires a valid rendered anchorId')); return; } measurement.invalidate(); }
watch(() => [props.modelValue, props.anchorId, props.anchorRootId, props.placement, props.align, anchorOptions.value.gap, anchorOptions.value.maxHeight, props.panelWidth], reset, { immediate: true });
watch(bounds, () => { measuredHeight = undefined; measurement.invalidate(); }, { deep: true });
if (owner) watch(owner.epoch, () => { measuredHeight = undefined; measurement.invalidate(); }, { flush: 'sync' });
onHide(() => { shown.value = false; close('page-hide'); }); onShow(() => { shown.value = true; reset(); });
onUnmounted(() => { alive = false; stop(); });
</script>
<template><MzRootPortal :model-value="modelValue && shown && !closing" :back-handler="() => close('back')" @unavailable="unavailable" @close="close('page-hide')"><MzView :id="rootId" class="mz-dropdown-anchor__root"><MzView class="mz-dropdown-anchor__mask" :style="{ backgroundColor: config.theme.overlay }" @tap="close('mask')" /><MzView v-if="geometry" :id="panelId" class="mz-dropdown-anchor__panel" :style="style" role="dialog" aria-modal="true" :aria-label="title || '筛选条件'" @layoutchange="measurePanel"><MzText v-if="title" class="mz-dropdown-anchor__title" :style="{ color: config.theme.text }">{{ title }}</MzText><slot /></MzView></MzView></MzRootPortal></template>
<style lang="scss">
.mz-dropdown-anchor__root, .mz-dropdown-anchor__mask { position: absolute; left: 0; top: 0; width: 100%; height: 100%; }
.mz-dropdown-anchor__panel { position: absolute; display: flex; flex-direction: column; min-height: 0; padding: 24rpx; border-radius: 32rpx; box-sizing: border-box; overflow: hidden; box-shadow: 0 12rpx 48rpx rgba(31, 35, 48, .12); }
.mz-dropdown-anchor__title { flex-shrink: 0; font-size: 32rpx; line-height: 48rpx; font-weight: 600; margin-bottom: 16rpx; }
</style>
