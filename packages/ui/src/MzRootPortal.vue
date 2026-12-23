<script setup lang="ts">
import { computed, onHide, onShow, onUnload, onUnmounted, ref, shallowRef, usePageContext, watch } from '@mizar/vue';
import { MzPortalSurface } from '@mizar/ui-platform';
import { providePaneFrame, usePaneFrame } from './pane-context.ts';
import { provideNavbarTopBarRegion } from './navbar-top-bar.ts';
import { nativePagePortalLayers, providePagePortalHost, usePagePortalHost, usePortalHost } from './portal-context.ts';
import type { MzRootPortalProps } from './portal.ts';
import { provideConsumedSafeArea } from './safe-area.ts';
import { useUiConfig } from './ui-config.ts';
import { uiThemeVariables } from './ui-theme.ts';
import { provideResponsiveStyle, useResponsiveContextStyle, useResponsiveStyle } from './responsive.ts';
import { provideOverlayBackPriority, useOverlayBack } from './use-overlay-back.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<MzRootPortalProps>(), { modelValue: true, scope: 'page' });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; close: [reason: 'page-hide']; change: [visible: boolean]; unavailable: [error: unknown] }>();
const page = usePageContext(); const pageHost = usePagePortalHost(); const host = pageHost?.host ?? usePortalHost(); const pane = usePaneFrame();
const config = useUiConfig();
const frame = computed(() => props.scope === 'app' ? undefined : pageHost?.frame.value ?? pane?.value);
// An app-scoped subtree must not inherit the source pane's narrowed window.
providePaneFrame(frame);
// Nested page portals follow their current surface, including one opened from an app portal.
if (pageHost) providePagePortalHost(frame);
// A floating subtree is not a page title row, even when its source page is docked.
provideNavbarTopBarRegion(() => null);
const sourceUnits = pageHost ? useResponsiveContextStyle() : undefined;
const windowOrPaneUnits = useResponsiveStyle(frame);
const responsive = computed(() => props.scope === 'page' && sourceUnits ? sourceUnits.value : windowOrPaneUnits.value);
provideResponsiveStyle(responsive);
provideConsumedSafeArea(() => []);
const shown = ref(page.visible); const dismissed = ref(false); const failed = ref(false);
const layers = host?.layers ?? nativePagePortalLayers(page);
const lease = shallowRef<ReturnType<typeof layers.acquire>>();
const active = computed(() => props.modelValue && shown.value && !dismissed.value && !failed.value && (!host || host.ready.value));
const backPriority = () => 800 + (lease.value?.order.value ?? 0);
provideOverlayBackPriority(backPriority);
useOverlayBack({ enabled: () => active.value && !!lease.value && !!props.backHandler, priority: backPriority, dismiss: () => props.backHandler?.(), onError: error => emit('unavailable', error) });
const surfaceStyle = computed(() => ({ ...uiThemeVariables(config.value.theme), ...responsive.value, color: config.value.theme.text, left: `${frame.value?.left ?? 0}px`, top: `${frame.value?.top ?? 0}px`, width: frame.value ? `${frame.value.width}px` : '100%', height: frame.value ? `${frame.value.height}px` : '100%', zIndex: 800 + (lease.value?.order.value ?? 0), ...(props.passthrough ? { pointerEvents: 'none' } : {}) }));
function release() { lease.value?.release(); lease.value = undefined; }
function unavailable(error: unknown) { failed.value = true; release(); emit('unavailable', error); }
watch(active, visible => {
  release();
    if (visible) { try { lease.value = layers.acquire(!!props.passthrough); } catch (error) { unavailable(error); return; } }
  emit('change', visible);
}, { immediate: true, flush: 'sync' });
watch(() => props.modelValue, () => { dismissed.value = false; failed.value = false; });
watch(() => props.passthrough, value => lease.value?.setPassthrough(!!value));
function hide() { const wasShown = shown.value; shown.value = false; dismissed.value = true; if (wasShown && props.modelValue) { emit('update:modelValue', false); emit('close', 'page-hide'); } }
onHide(hide); onUnload(hide);
onShow(() => { shown.value = true; });
onUnmounted(release);
</script>
<template><MzPortalSurface v-if="active && lease" :target="host?.target" class="mz-root-portal" :event-through="!!passthrough" :style="surfaceStyle" @unavailable="unavailable"><slot /></MzPortalSurface></template>
