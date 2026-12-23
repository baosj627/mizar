<script setup lang="ts">
import { computed, onMounted, onUnmounted, providePageContext, ref } from '@mizar/vue';
import type { Component } from '@mizar/vue';
import type { ShellEntry } from './navigation.ts';
import type { PaneFrame } from './pane-layout.ts';
import { providePaneFrame } from './pane-context.ts';
import { providePaneNavbarTopBar } from './navbar-top-bar.ts';
import { providePagePortalHost } from './portal-context.ts';
import { provideResponsiveStyle, useResponsiveStyle } from './responsive.ts';
import { MzView, MzText } from '@mizar/ui-platform';
import { mz, MizarError } from '@mizar/core';
import type { MotionEvent } from '../../core/src/motion.ts';
import type { ShellPageTransitions } from './page-transitions.ts';
import { canUseNativeMotion, startNativeMotion, cancelNativeMotion } from './lynx-motion.ts';
import { uiMeasureId } from './use-ui-measurement.ts';
import { readPageHostPlatform } from './page-host-platform.ts';
import RoutePageContent from './RoutePageContent.vue';
const props = withDefaults(defineProps<{ entry: ShellEntry; component: Component; frame?: PaneFrame; transitions?: ShellPageTransitions; deferMount?: boolean; deferContent?: boolean; visible?: boolean; valid?: boolean; title?: string; canGoBack?: boolean; insetTop?: number }>(), { deferMount: false, deferContent: false, visible: true, valid: true, title: '', canGoBack: false, insetTop: 0 });
const emit = defineEmits<{ contentMounted: [id: string] }>();
const contentWasMounted = ref(false);
// 当前目标页立即建立，业务请求与转场并行；deferContent 仅兼容旧壳传参，不再延迟整页。
// 异步组件退场后不得迟到挂载；已挂载的保留页仍使用原实例。
const renderContent = computed(() => contentWasMounted.value || (props.valid && !props.entry.context.unloaded && (!props.deferMount || props.visible)));
const showPlaceholder = computed(() => props.deferMount && props.visible && props.valid && !props.entry.context.unloaded && !contentWasMounted.value);
function contentMounted() {
  if (!props.valid || props.entry.context.unloaded) return;
  contentWasMounted.value = true;
  emit('contentMounted', props.entry.id);
}
function back() {
  if (!props.visible || !props.canGoBack || props.entry.context.unloaded) return;
  void mz.navigateBack().catch(() => { /* 守卫/弹层仍由公共返回链路处理。 */ });
}
providePageContext(props.entry.context);
providePaneFrame(computed(() => props.frame));
providePaneNavbarTopBar(() => props.frame);
providePagePortalHost(computed(() => props.frame));
const responsive = useResponsiveStyle(computed(() => props.frame));
provideResponsiveStyle(responsive);
const rootId = uiMeasureId('page-transition'), events = new Set<(event: MotionEvent) => void>(), retires = new Set<() => void>();
let mounted = false, alive = true, platform: string | undefined, unbind: (() => void) | undefined, metadataSequence = 0;
const active = () => alive && mounted && props.entry.context.visible && !props.entry.context.unloaded;
const retire = () => { for (const listener of [...retires]) listener(); };
function probeHost() {
  if (__MIZAR_TARGET__ !== 'lynx' || !unbind || !props.transitions || !active() || platform !== undefined) return;
  const sequence = ++metadataSequence;
  // SDK absence/not-initialized can throw before returning a Promise. This
  // optional animation probe must not abort mounting the actual page tree.
  void Promise.resolve().then(() => {
    if (!active() || sequence !== metadataSequence) return;
    return readPageHostPlatform(props.transitions!, () => mz.getHostAppInfo());
  }).then(value => { if (active() && sequence === metadataSequence && value) platform = value; }).catch(() => { /* Unknown true host metadata remains unsupported; the next show can retry. */ });
}
const retireOwner = () => { metadataSequence++; retire(); };
const stopHide = props.entry.context.on('hide', retireOwner), stopUnload = props.entry.context.on('unload', retireOwner), stopShow = props.entry.context.on('show', probeHost);
function animation(type: MotionEvent['type'], raw: unknown) { const name = (raw as { detail?: { animation_name?: unknown } })?.detail?.animation_name; if (!active() || typeof name !== 'string') return; for (const listener of [...events]) listener({ id: name, type, timestamp: Date.now() }); }
onMounted(() => {
  mounted = true;
  if (!props.transitions) return;
  try { unbind = props.transitions.bind({ pageKey: props.entry.id, active, available: () => canUseNativeMotion(rootId, platform), async start(name, options, signal) { if (!active() || signal.cancelled) throw new MizarError('CANCELLED', 'Page transition surface was retired'); await startNativeMotion(rootId, name, options, signal); if (!active() || signal.cancelled) throw new MizarError('CANCELLED', 'Page transition surface was retired'); }, cancel: name => cancelNativeMotion(rootId, name), subscribe(listener) { events.add(listener); return () => events.delete(listener); }, onRetire(listener) { retires.add(listener); return () => retires.delete(listener); } }); }
  catch { return; /* Optional transition binding cannot prevent page rendering. */ }
  probeHost();
});
onUnmounted(() => { alive = false; mounted = false; retireOwner(); unbind?.(); stopHide(); stopUnload(); stopShow(); events.clear(); retires.clear(); });
</script>
<template><MzView :id="rootId" class="mz-page-slot-content" :style="responsive" :flatten="false" @animationstart="animation('start', $event)" @animationend="animation('end', $event)" @animationcancel="animation('cancel', $event)"><RoutePageContent v-if="renderContent" :component="component" @mounted="contentMounted" /><MzView v-if="showPlaceholder" class="mz-route-placeholder" :style="{ paddingTop: insetTop + 'px' }"><MzView class="mz-route-placeholder__bar"><MzView v-if="canGoBack" class="mz-route-placeholder__back" role="button" aria-label="返回" @tap="back"><MzView class="mz-route-placeholder__chevron" /></MzView><MzText class="mz-route-placeholder__title">{{ title }}</MzText></MzView></MzView></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-page-slot-content { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; flex: 1; position: relative; }
.mz-route-placeholder { display: flex; flex-direction: column; position: absolute; left: 0; top: 0; width: 100%; height: 100%; box-sizing: border-box; background-color: theme.$color-background; }
.mz-route-placeholder__bar { display: flex; flex-direction: row; align-items: center; justify-content: center; height: 88rpx; position: relative; }
.mz-route-placeholder__back { position: absolute; left: 12rpx; top: 0; width: 80rpx; height: 88rpx; display: flex; align-items: center; justify-content: center; }
.mz-route-placeholder__chevron { width: 18rpx; height: 18rpx; border-left: 4rpx solid theme.$color-text; border-bottom: 4rpx solid theme.$color-text; transform: rotate(45deg); }
.mz-route-placeholder__title { color: theme.$color-text; font-size: 30rpx; font-weight: 600; }
</style>
