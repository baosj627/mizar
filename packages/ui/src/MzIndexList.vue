<script setup lang="ts">
import { computed, nextTick, onMounted, onHide, onReady, onShow, onUnmounted, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzGestureSurface } from '@mizar/ui-platform';
import MzSticky from './MzSticky.vue';
import MzRootPortal from './MzRootPortal.vue';
import { usePaneFrame } from './pane-context.ts';
import { useUiConfig } from './ui-config.ts';
import { useMeasuredGesture } from './use-measured-gesture.ts';
import { indexAtTouch, touchCenter } from './interactive-geometry.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { useUiBounds } from './use-ui-bounds.ts';
import type { UiRect } from './use-ui-measurement.ts';
import { boundedInteger } from './controls.ts';
import { selectionOptions } from './selection.ts';
import type { MzSelectionValue } from './selection.ts';
import { isScrollMeasurementStale, ScrollMeasurementStaleError, scrollNodeId, useScrollOwner } from './scroll-owner.ts';
import type { ScrollMeasure } from './scroll-owner.ts';
import type { MzIndexListProps } from './index-list.ts';
import { useDesignPx } from './responsive.ts';
const designPx = useDesignPx();
const props = withDefaults(defineProps<MzIndexListProps>(), { offsetTop: 0, animated: true, label: '分组索引', position: 'top' });
const emit = defineEmits<{ 'update:modelValue': [value: MzSelectionValue]; change: [value: MzSelectionValue]; select: [value: MzSelectionValue]; unavailable: [error: unknown] }>();
const owner = useScrollOwner(); const groups = computed(() => selectionOptions(props.groups)); const railId = scrollNodeId('index-rail');
const ids = new Map<MzSelectionValue, string>(); function anchorId(value: MzSelectionValue) { let id = ids.get(value); if (!id) { id = scrollNodeId('anchor'); ids.set(value, id); } return id; }
const railHeight = ref(0); let snapshot: ScrollMeasure | undefined; let alive = true; let shown = true; let revision = 0; let actionRevision = 0; let timer: ReturnType<typeof setTimeout> | undefined; let lastEmitted: MzSelectionValue | undefined;
type RefreshResult = { kind: 'ready'; measure: ScrollMeasure } | { kind: 'stale'; error: ScrollMeasurementStaleError } | { kind: 'cancelled' | 'failed' };
let pendingRefresh: { version: number; promise: Promise<RefreshResult> } | undefined;
const actionWaiters = new Set<() => void>();
const settleQuietMs = 80; const settleLimitMs = 600; const measureAttempts = 3;
const top = computed(() => boundedInteger(props.offsetTop, 0, 0, 10000));
const config = useUiConfig(), pane = usePaneFrame(), bounds = useUiBounds(), sideId = uiMeasureId('index-side'), sideRootId = uiMeasureId('index-side-root');
const sideViewport = ref<UiRect | null>(null), sideVisible = ref(true), dragLabel = ref(''); let lastDragged: MzSelectionValue | undefined;
const sideStyle = computed(() => { const box = sideViewport.value; if (!box) return {}; const height = Math.min(Math.max(0, box.height - designPx(24)), Math.min(designPx(624), groups.value.length * designPx(24))); return { left: `${box.left + box.width - designPx(44) - (pane?.value?.left ?? 0)}px`, top: `${box.top + (box.height - height) / 2 - (pane?.value?.top ?? 0)}px`, height: `${height}px`, backgroundColor: config.value.theme.surface, pointerEvents: 'auto' }; });
const sideInput = useMeasuredGesture({ enabled: () => props.position === 'side' && shown && !props.disabled && groups.value.length > 0, ids: () => [sideId], ancestorId: sideRootId, trackScroll: false,
  start() { lastDragged = undefined; }, move(value) { const before = touchCenter(value.start), now = touchCenter(value.points); if (Math.hypot(now.x - before.x, now.y - before.y) < 6 && lastDragged === undefined) return; const group = groups.value[indexAtTouch(now.y, value.rect, groups.value.length)]; if (!group || group.disabled || group.value === lastDragged) return; lastDragged = group.value; dragLabel.value = group.label; void scrollTo(group.value); },
  cancel() { dragLabel.value = ''; lastDragged = undefined; }, end() { dragLabel.value = ''; lastDragged = undefined; }, unavailable,
});
function unavailable(error: unknown) { if (alive && shown) emit('unavailable', error); }
function observe() {
  if (!owner || !snapshot || !alive || !shown || props.disabled) return;
  const candidates = groups.value.filter(group => !group.disabled && snapshot!.anchors.has(anchorId(group.value)));
  if (!candidates.length) return;
  const threshold = owner.top.value + top.value + railHeight.value + .5;
  let active = candidates[0]!;
  for (const group of candidates) if (snapshot.anchors.get(anchorId(group.value))!.top <= threshold) active = group;
  const last = candidates[candidates.length - 1]!; const lastBox = snapshot.anchors.get(anchorId(last.value))!;
  if (owner.top.value + snapshot.viewport.height >= lastBox.top + lastBox.height - .5) active = last;
  if (active.value !== props.modelValue && active.value !== lastEmitted) { lastEmitted = active.value; emit('update:modelValue', active.value); emit('change', active.value); }
}
async function readSnapshot(): Promise<RefreshResult> {
  if (!owner) { unavailable(new Error('MzIndexList requires an ancestor MzScroll')); return { kind: 'failed' }; }
  if (!alive || !shown) return { kind: 'cancelled' };
  // Native measurement can outlive the 120ms observation debounce. Reuse its
  // result in the same layout generation: starting a background refresh must
  // not silently invalidate an explicit click awaiting that measurement.
  if (pendingRefresh?.version === revision) return pendingRefresh.promise;
  const version = ++revision;
  const promise = (async (): Promise<RefreshResult> => {
    try {
      await nextTick();
      if (!alive || !shown || version !== revision) return { kind: 'cancelled' };
      const next = await owner.measure([...(props.position === 'top' ? [railId] : []), ...groups.value.map(group => anchorId(group.value))]);
      if (!alive || !shown || version !== revision) return { kind: 'cancelled' };
      snapshot = next; sideViewport.value = next.viewport; railHeight.value = props.position === 'side' ? 0 : next.anchors.get(railId)!.height; observe(); return { kind: 'ready', measure: next };
    } catch (error) {
      if (!alive || !shown || version !== revision) return { kind: 'cancelled' };
      if (isScrollMeasurementStale(error)) return { kind: 'stale', error };
      unavailable(error); return { kind: 'failed' };
    }
  })();
  pendingRefresh = { version, promise };
  void promise.finally(() => { if (pendingRefresh?.promise === promise) pendingRefresh = undefined; });
  return promise;
}
async function refresh() { return (await readSnapshot()).kind === 'ready'; }
function schedule() { if (timer !== undefined) clearTimeout(timer); if (alive && shown) timer = setTimeout(() => { timer = undefined; void refresh(); }, 120); }
function cancelAction() { ++actionRevision; for (const cancel of [...actionWaiters]) cancel(); }
function actionIsCurrent(version: number, value: MzSelectionValue) { return version === actionRevision && alive && shown && !props.disabled && groups.value.some(group => group.value === value && !group.disabled); }
function waitForSettled(): Promise<'ready' | 'cancelled' | 'timeout'> {
  return new Promise(resolve => {
    let quiet: ReturnType<typeof setTimeout>; let limit: ReturnType<typeof setTimeout>; let done = false; let unwatch = () => {};
    function finish(state: 'ready' | 'cancelled' | 'timeout') { if (done) return; done = true; clearTimeout(quiet); clearTimeout(limit); unwatch(); actionWaiters.delete(cancel); resolve(state); }
    const cancel = () => finish('cancelled'); const resetQuiet = () => { clearTimeout(quiet); quiet = setTimeout(() => finish('ready'), settleQuietMs); };
    actionWaiters.add(cancel); unwatch = watch(owner!.epoch, resetQuiet, { flush: 'sync' });
    limit = setTimeout(() => finish('timeout'), settleLimitMs); resetQuiet();
  });
}
async function scrollTo(value: MzSelectionValue) {
  cancelAction(); const version = actionRevision;
  if (!actionIsCurrent(version, value)) return false;
  // Retain the newest click across late native scroll events. Retry only the
  // internal stale signal; malformed rectangles, timeout and query failures
  // are still reported immediately. Both attempts and quiet waiting are bounded.
  for (let attempt = 0; attempt < measureAttempts; attempt++) {
    if (attempt > 0) {
      const settled = await waitForSettled();
      if (!actionIsCurrent(version, value) || settled === 'cancelled') return false;
      if (settled === 'timeout') { unavailable(new Error('Scroll did not settle within the bounded index selection wait')); return false; }
    }
    const measured = await readSnapshot();
    if (!actionIsCurrent(version, value) || !owner) return false;
    if (measured.kind === 'stale' || (measured.kind === 'ready' && measured.measure.epoch !== owner.epoch.value)) continue;
    if (measured.kind !== 'ready') return false;
    const box = measured.measure.anchors.get(anchorId(value)); const rail = measured.measure.anchors.get(railId); if (!box || props.position === 'top' && !rail) return false;
    if (!owner.scrollTo({ top: Math.max(0, box.top - (props.position === 'side' ? 0 : rail!.height) - top.value), animated: props.animated })) { unavailable(new Error('Native scroll command is unavailable')); return false; }
    emit('select', value); return true;
  }
  unavailable(new ScrollMeasurementStaleError()); return false;
}
if (owner) watch(owner.top, () => { observe(); schedule(); });
watch(() => props.groups, () => { sideInput.cancel(); ++revision; pendingRefresh = undefined; snapshot = undefined; lastEmitted = undefined; cancelAction(); schedule(); }, { deep: true });
watch(() => props.disabled, value => { if (value) { cancelAction(); sideInput.cancel(); } });
watch(() => props.position, () => { sideInput.cancel(); ++revision; snapshot = undefined; pendingRefresh = undefined; cancelAction(); schedule(); });
watch(() => props.modelValue, value => { if (value === lastEmitted) { lastEmitted = undefined; return; } if (value !== undefined) void scrollTo(value); });
watch(top, schedule);
watch(bounds, (next, previous) => { if (next && previous && ['left', 'top', 'width', 'height'].every(key => next[key as keyof UiRect] === previous[key as keyof UiRect])) return; sideInput.cancel(); schedule(); });
function stop() { ++revision; sideInput.cancel(); cancelAction(); pendingRefresh = undefined; if (timer !== undefined) clearTimeout(timer); timer = undefined; }
onMounted(() => { void refresh(); }); onReady(() => { void refresh(); }); onHide(() => { shown = false; sideVisible.value = false; sideViewport.value = null; stop(); }); onShow(() => { shown = true; sideVisible.value = true; schedule(); }); onUnmounted(() => { alive = false; stop(); });
defineExpose({ refresh, scrollTo });
</script>
<style lang="scss">
.mz-index-list__side-root { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; }
.mz-index-list__side { position: absolute; display: flex; flex-direction: column; width: 88rpx; min-height: 0; border-radius: 36rpx; overflow: hidden; pointer-events: auto; }
.mz-index-list__side-index { display: flex; align-items: center; justify-content: center; flex: 1; min-height: 0; width: 88rpx; }
.mz-index-list__side-label { font-size: 24rpx; line-height: 32rpx; }
.mz-index-list__drag-label { position: absolute; right: 116rpx; width: 128rpx; min-height: 128rpx; display: flex; align-items: center; justify-content: center; border-radius: 32rpx; pointer-events: none; }
.mz-index-list__drag-text { font-size: 48rpx; line-height: 64rpx; }
</style>
<template><MzView class="mz-index-list" :style="position === 'side' ? { paddingRight: '44px', boxSizing: 'border-box' } : {}" @layoutchange="schedule"><MzSticky v-if="position === 'top'" :top="top"><MzView :id="railId" class="mz-index-list__rail" :style="{ backgroundColor: config.theme.surface }" role="navigation" :aria-label="label" :accessibility-label="label" @layoutchange="schedule"><MzView v-for="group in groups" :key="group.value" class="mz-index-list__index" :style="group.value === modelValue ? { backgroundColor: config.theme.primarySoft } : {}" :class="{ 'mz-index-list__index--active': group.value === modelValue, 'mz-index-list__index--disabled': disabled || group.disabled }" role="button" :aria-label="group.label" :accessibility-label="group.label" :aria-current="group.value === modelValue ? 'true' : undefined" :aria-disabled="disabled || group.disabled ? 'true' : undefined" @tap="scrollTo(group.value)"><MzText class="mz-index-list__index-label" :style="{ color: group.value === modelValue ? config.theme.primary : config.theme.textSecondary }">{{ group.label }}</MzText></MzView></MzView></MzSticky><MzView v-for="(group, index) in groups" :id="anchorId(group.value)" :key="group.value" class="mz-index-list__section" :flatten="false" @layoutchange="schedule"><slot name="header" :group="group" :index="index"><MzText class="mz-index-list__heading" :style="{ color: config.theme.text }">{{ group.label }}</MzText></slot><slot name="section" :group="group" :index="index" /></MzView><MzText v-if="!groups.length" class="mz-index-list__empty" :style="{ color: config.theme.textMuted }">暂无分组</MzText></MzView><MzRootPortal v-if="position === 'side'" :model-value="sideVisible && !!sideViewport && groups.length > 0" passthrough @unavailable="unavailable"><MzView :id="sideRootId" class="mz-index-list__side-root"><MzGestureSurface :id="sideId" :event-through="false" class="mz-index-list__side" :style="sideStyle" :enabled="!disabled" role="navigation" :aria-label="label" :accessibility-label="label" @begin="sideInput.begin" @move="sideInput.move" @finish="sideInput.finish" @cancel="sideInput.cancel"><MzView v-for="group in groups" :key="group.value" class="mz-index-list__side-index" :class="{ 'mz-index-list__index--disabled': disabled || group.disabled }" :style="{ backgroundColor: group.value === modelValue ? config.theme.primarySoft : config.theme.surface }" role="button" :aria-label="group.label" :accessibility-label="group.label" :aria-current="group.value === modelValue ? 'true' : undefined" @tap="scrollTo(group.value)"><MzText class="mz-index-list__side-label" :style="{ color: group.value === modelValue ? config.theme.primary : config.theme.textSecondary }">{{ group.label }}</MzText></MzView></MzGestureSurface><MzView v-if="dragLabel" class="mz-index-list__drag-label" :style="{ backgroundColor: config.theme.primary, top: sideStyle.top }"><MzText class="mz-index-list__drag-text" :style="{ color: config.theme.onPrimary }">{{ dragLabel }}</MzText></MzView></MzView></MzRootPortal></template>
<style lang="scss">@use './theme' as theme;.mz-index-list { display: flex; flex-direction: column; flex-shrink: 0; width: 100%; min-width: 0; overflow: visible; }.mz-index-list__rail { display: flex; flex-direction: row; flex-wrap: wrap; background-color: theme.$color-surface; }.mz-index-list__index { display: flex; align-items: center; justify-content: center; min-width: 88rpx; min-height: 88rpx; padding: 12rpx 16rpx; box-sizing: border-box; }.mz-index-list__index-label { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 44rpx; }.mz-index-list__index--active { background-color: theme.$color-primary-soft; }.mz-index-list__index--active .mz-index-list__index-label { color: theme.$color-primary; font-weight: 600; }.mz-index-list__index--disabled { opacity: .4; }.mz-index-list__section { display: flex; flex-direction: column; flex-shrink: 0; width: 100%; }.mz-index-list__heading { color: theme.$color-text; font-size: 34rpx; line-height: 52rpx; font-weight: 600; padding: 24rpx 0; }.mz-index-list__empty { color: theme.$color-text-muted; font-size: 28rpx; line-height: 44rpx; padding: 32rpx; }</style>
