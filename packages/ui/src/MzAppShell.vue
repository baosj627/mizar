<script setup lang="ts">
import { computed, nextTick, onMounted, onUnmounted, ref, shallowRef, useSlots, watch } from '@mizar/vue';
import type { ShellNavigation } from './navigation.ts';
import type { OverlayController } from './overlays.ts';
import { MzView } from '@mizar/ui-platform';
import PageSlot from './PageSlot.vue';
import { provideNavbarHostWindow } from './navbar-top-bar.ts';
import { provideNavbarBackDrag } from './navbar-back-drag.ts';
import MzOverlayHost from './MzOverlayHost.vue';
import MzTrailingDock from './MzTrailingDock.vue';
import MzDockContentPlane from './MzDockContentPlane.vue';
import type { DockOptics } from './dock-optical-host.ts';
import MzPaneCompanion from './MzPaneCompanion.vue';
import { useTrailingDockShell } from './use-trailing-dock-shell.ts';
import type { PersistentDockTabs } from './trailing-dock-tabs.ts';
import { provideConfiguredDockTabs, type DockNavigationConfig } from './configured-dock-tabs.ts';
import { createFoldLayoutWindow } from './fold-layout-window.ts';
import type { WindowInfo } from '../../core/src/types.ts';
import { provideWindowContext } from './window-context.ts';
import type { WindowController } from './window-context.ts';
import { provideKeyboardContext } from './keyboard-context.ts';
import type { KeyboardController } from './keyboard.ts';
import { createPortalHost, providePortalHost } from './portal-context.ts';
import { provideResponsiveConfig, provideResponsiveStyle, provideResponsiveWindow, useResponsiveStyle } from './responsive.ts';
import type { MzResponsiveConfig } from './responsive.ts';
import { isOwnRouteTransition, routeMotionShade, routeMotionStyle, routeBackPreviewStyle, routeBackPreviewShade, routeSurfaceCompositorStyle, routeSurfaceHardwareLayer, routeInputShield, createRouteMotionClock, acceptRouteMotionStart, hasRouteMotionElapsed } from './route-motion.ts';
import { provideMotionPreference } from './motion-preference.ts';
import type { RouteMotionClock } from './route-motion.ts';
import { provideRenderAdmission } from './render-admission.ts';
const props = defineProps<{ navigation: ShellNavigation; overlays: OverlayController; windows?: WindowController; keyboard?: KeyboardController; responsive?: MzResponsiveConfig; reducedMotion?: boolean; dockSurfaceColor?: string; dockOptics?: DockOptics; dockColors?: { headerColor?: string; bodyColor?: string; accentColor?: string };
  persistentDockTabs?: (currentPath: string) => PersistentDockTabs | null | undefined;
  dockNavigation?: DockNavigationConfig;
  navbarBackPlatform?: () => string;
  /** 普通 View 页可选临时硬件层；不得包含原生视频/相机等独立 Surface。 */ hardwareLayerPaths?: readonly string[] }>();
const slots = useSlots();
const sharedSurfaceColor = computed(() => props.dockSurfaceColor ?? props.dockColors?.bodyColor);
const integratedDock = computed(() => props.dockNavigation?.integrated === true);
const portalReady = ref(false); const portalHost = createPortalHost(computed(() => portalReady.value)); providePortalHost(portalHost);
onMounted(() => { portalReady.value = true; }); onUnmounted(() => { portalReady.value = false; });
if (props.windows) provideWindowContext(props.windows);
provideResponsiveConfig(props.responsive);
const snapshot = shallowRef(props.navigation.getSnapshot());
// 路由帧、根浮层及后代的行内单位使用分栏已接纳的同一次窗口测量；
// 原生先送来的旋转/开合片段不应提前改字号。显式 setWindowInfo 的宿主也无需第二个 controller。
const layoutWindow = computed(() => snapshot.value.layout.window);
provideResponsiveWindow(layoutWindow);
const responsive = useResponsiveStyle(undefined, undefined, props.responsive, layoutWindow);
provideResponsiveStyle(responsive);
if (props.keyboard) provideKeyboardContext(props.keyboard);
const hostReduced = provideMotionPreference(() => props.reducedMotion === true, props.windows);
if (__MIZAR_TARGET__ === 'lynx') provideNavbarBackDrag({
  platform: () => props.navbarBackPlatform?.() ?? '',
  width(key) {
    const state = snapshot.value;
    return state.current.id === key && state.stack.length > 1 && !state.layout.dual
      && state.canPreviewBack && !state.backPreview && !state.routeMotion && !hostReduced.value
      ? state.layout.frames[key]?.width ?? 0 : 0;
  },
  handle: (event, commit) => props.navigation.handleBackGesture(event, commit),
});
const declaredHosts = provideConfiguredDockTabs(key => props.navigation.releaseDockBranches?.(key));
const currentDockHost = computed(() => props.dockNavigation?.persistentTabs === true ? declaredHosts(snapshot.value.stack) : undefined);
function resolvePersistentTabs(): PersistentDockTabs | null | undefined {
  const path = snapshot.value.current.path;
  if (props.persistentDockTabs) return props.persistentDockTabs(path);
  const switchBranch = props.navigation.switchDockBranch;
  if (!props.dockNavigation?.persistentTabs || !switchBranch) return;
  if (props.dockNavigation.focusRoutes?.includes(path)) return null;
  const host = currentDockHost.value;
  if (!host) return;
  const state = host.state();
  if (!state.visible) return null;
  return { tabId: state.tabId, items: state.items, style: state.style, select(value) {
    const origin = snapshot.value.current.id;
    const valid = () => currentDockHost.value === host && snapshot.value.current.id === origin
      && !props.dockNavigation?.focusRoutes?.includes(snapshot.value.current.path) && !!dock.layout.value
      && !dock.overlay.value && !dock.keyboardVisible.value && host.state().visible && host.state().tabId === state.tabId
      && host.state().items.some(item => item.value === value && !item.disabled);
    // 守卫拒绝或旧回调失效，不改面板，也不发布成功的 change。
    try { void Promise.resolve(switchBranch(host.key, state.tabId, value, origin, valid, () => host.commit(value))).catch(host.unavailable); }
    catch (error) { host.unavailable(error); }
  } };
}
const dock = useTrailingDockShell(() => snapshot.value.layout.window, () => snapshot.value.current.id, {
  visiblePageKeys: () => snapshot.value.layout.visibleKeys,
  active: () => snapshot.value.current.context.visible && !snapshot.value.current.context.unloaded,
  persistentTabs: resolvePersistentTabs,
});
const { layout: dockLayout, actions: dockActions, overlay: dockCovered, keyboardVisible: dockEditing } = dock;
const tabState = computed(() => dock.tabs.value?.state());
const dockWidth = computed(() => dockActions.value.length || (tabState.value && !dockEditing.value) ? dockLayout.value?.railWidth ?? 0 : 0);
// Use the same host receipt as the page frame. A measured top row is independent of a side Dock.
provideNavbarHostWindow(() => snapshot.value.layout.window);
// Publish one geometry revision: non-Vue navigation observers must not see the
// inner display with the width of the previous display's Dock, even for one tick.
const foldWindow = createFoldLayoutWindow<WindowInfo>(({ window, openingSplit }) => {
  if (!window) return;
  const rail = dock.candidateCount.value || (tabState.value && !dockEditing.value) ? dock.measure(window)?.railWidth ?? 0 : 0;
  props.navigation.setWindowInfo(window, { rail, openingSplit });
}, () => props.dockNavigation?.expandedFoldRail === true, () => props.dockNavigation?.widePhoneRail === true, props.keyboard);
const stopWindow = props.windows?.subscribe(foldWindow.accept);
watch([() => props.dockNavigation?.expandedFoldRail, () => props.dockNavigation?.widePhoneRail],
  () => foldWindow.accept(props.windows?.getSnapshot() ?? null));
onUnmounted(() => { stopWindow?.(); foldWindow.dispose(); });
const dockContentRight = computed(() => {
  if (!dockWidth.value) return undefined;
  const { frames, visibleKeys, companionFrame } = snapshot.value.layout;
  if (companionFrame) return companionFrame.left + companionFrame.width;
  return Math.max(0, ...visibleKeys.map(id => frames[id] ? frames[id].left + frames[id].width : 0)) || undefined;
});
const stageStyle = computed(() => snapshot.value.routeAndroidPresentation && !snapshot.value.routeMotion &&
  !snapshot.value.backPreview && dock.coversStage(dockContentRight.value, sharedSurfaceColor.value)
  ? { ...responsive.value, backgroundColor: 'transparent' } : responsive.value);
// 转场中的 frame 已被快照锁定。页面导航控件异步挂载不能打断返回手势或使画面中途跳宽。
watch([dockWidth, () => !!(snapshot.value.routeMotion || snapshot.value.backPreview)], ([width, moving]) => {
  if (!moving) props.navigation.setTrailingDockWidth(width);
}, { immediate: true });
onUnmounted(() => props.navigation.setTrailingDockWidth(0));
// 只限制可见区中新建视图与图片首载，页面生命周期/业务请求仍立即执行。
provideRenderAdmission(() => __MIZAR_TARGET__ === 'lynx' && !!(snapshot.value.routeMotion || snapshot.value.backPreview));
const routeTitles = new Map(props.navigation.routes.map(route => [route.path, route.title ?? '']));
const stop = props.navigation.subscribe(value => { snapshot.value = value; });
onUnmounted(stop);
const releaseMotion = __MIZAR_TARGET__ === 'taro' ? () => {} : props.navigation.bindRouteMotionRenderer();
let alive = true, startTimer: ReturnType<typeof setTimeout> | undefined;
let runningMotion: RouteMotionClock | undefined;
function runMotion(sequence: number) {
  if (!alive || snapshot.value.routeMotion?.sequence !== sequence || snapshot.value.routeMotion.phase !== 'prepare') return;
  if (startTimer !== undefined) clearTimeout(startTimer);
  startTimer = undefined;
  runningMotion = createRouteMotionClock(sequence);
  props.navigation.runRouteMotion(sequence);
  // 等实际样式提交轮次；旧基座不发 transitionstart 时只作为回收计时后备。
  if (snapshot.value.routeAndroidPresentation) void nextTick().then(() => {
    if (alive && snapshot.value.routeMotion?.sequence === sequence) props.navigation.acknowledgeRouteMotion(sequence);
  });
}
watch(hostReduced, reduced => props.navigation.setRouteReducedMotion(reduced), { immediate: true, flush: 'sync' });
watch(() => snapshot.value.routeMotion?.sequence, async sequence => {
  if (startTimer !== undefined) clearTimeout(startTimer);
  startTimer = undefined;
  runningMotion = undefined;
  if (sequence === undefined || snapshot.value.routeMotion?.phase !== 'prepare') return;
  if (snapshot.value.routeMotion.reversing) { runMotion(sequence); return; }
  // Materialise both retained frames first; the following frame then changes
  // transform/opacity. This is preparation, not a synthetic finish receipt.
  await nextTick();
  if (!alive || snapshot.value.routeMotion?.sequence !== sequence || snapshot.value.routeMotion.phase !== 'prepare') return;
  startTimer = setTimeout(() => {
    startTimer = undefined;
    runMotion(sequence);
  }, 16);
});
onUnmounted(() => { alive = false; if (startTimer !== undefined) clearTimeout(startTimer); releaseMotion(); });
function motionParticipant(id: string) { const motion = snapshot.value.routeMotion; return !!motion && (motion.effectKeys.includes(id) || !!motion.carryKeys?.includes(id)); }
function previewParticipant(id: string) { const preview = snapshot.value.backPreview; return !!preview && (preview.fromKey === id || preview.toKey === id); }
function visuallyVisible(id: string) { return snapshot.value.layout.visibleKeys.includes(id) || motionParticipant(id) || previewParticipant(id); }
function inputShield(id: string) {
  return routeInputShield(snapshot.value.routeAndroidPresentation, motionParticipant(id), previewParticipant(id), snapshot.value.layout.visibleKeys.includes(id));
}
function slotFrame(id: string) { return previewParticipant(id) ? snapshot.value.backPreview!.frames[id] : motionParticipant(id) ? snapshot.value.routeMotion!.frames[id] : snapshot.value.layout.frames[id]; }
function surfaceStyle(id: string) { return routeSurfaceCompositorStyle(previewParticipant(id) ? routeBackPreviewStyle(snapshot.value.backPreview!, id) : routeMotionStyle(snapshot.value.routeMotion, id), snapshot.value.routeAndroidPresentation); }
function hasShade(id: string) {
  const motion = snapshot.value.routeMotion;
  return previewParticipant(id) || (motionParticipant(id) && !!motion && !motion.pane && !motion.translationOnly && motion.kind !== 'fade');
}
function shadeStyle(id: string) { const style = surfaceStyle(id); return { opacity: previewParticipant(id) ? routeBackPreviewShade(snapshot.value.backPreview!, id) : routeMotionShade(snapshot.value.routeMotion, id), transitionDuration: style.transitionDuration, transitionTimingFunction: style.transitionTimingFunction }; }
function slotStyle(id: string) {
  const layout = snapshot.value.layout;
  const motion = snapshot.value.routeMotion;
  const frame = slotFrame(id);
  // 共享底图应能透过相邻静止页面的空白；转场帧仍不透明，以免露出退场页面。
  const sharedSurface = dockWidth.value && (sharedSurfaceColor.value || slots['dock-surface'])
    && !motion && !snapshot.value.backPreview && frame && dockContentRight.value !== undefined
    && Math.abs(frame.left + frame.width - dockContentRight.value) < .5;
  return {
    ...(sharedSurface ? { backgroundColor: 'transparent' } : {}),
    left: frame ? `${frame.left}px` : '0px', top: frame ? `${frame.top}px` : '0px',
    width: frame ? `${frame.width}px` : '100%', height: frame ? `${frame.height}px` : '100%',
    visibility: visuallyVisible(id) ? 'visible' : 'hidden',
    // Logical visibility owns input, not the duration of a decorative effect.
    // Retiring visuals have a touch shield; their exposed area cannot click
    // through to unrelated controls on the live page underneath.
    pointerEvents: visuallyVisible(id) ? 'auto' : 'none',
    ...surfaceStyle(id),
  };
}
function finishMotion(id: string, sequence: number | undefined, event: unknown) {
  const motion = snapshot.value.routeMotion;
  if (!motion || motion.phase !== 'run' || motion.sequence !== sequence || !motion.effectKeys.includes(id) || !isOwnRouteTransition(event, motion.kind)) return;
  // Some hosts dispatch a cancelled transition's queued event to the current
  // listener. It must not retire a newly started, unrelated transition.
  if (runningMotion?.sequence !== sequence || !hasRouteMotionElapsed(runningMotion, event, motion.duration, snapshot.value.routeAndroidPresentation)) return;
  const finishKey = motion.kind === 'pop' ? motion.fromKey : motion.toKey;
  if (id === finishKey) props.navigation.finishRouteMotion(sequence!);
}
function motionEndHandler(id: string, sequence: number | undefined) { return (event: unknown) => finishMotion(id, sequence, event); }
function motionStartHandler(id: string, sequence: number | undefined) { return (event: unknown) => {
  const motion = snapshot.value.routeMotion;
  if (!motion || motion.sequence !== sequence || motion.phase !== 'run' || id !== (motion.kind === 'pop' ? motion.fromKey : motion.toKey) || !isOwnRouteTransition(event, motion.kind)) return;
  if (runningMotion?.sequence === sequence && !runningMotion.nativeStarted) {
    const started = acceptRouteMotionStart(runningMotion, event);
    if (started && props.navigation.startRouteMotion(sequence!)) runningMotion = started;
  }
}; }
function blockRetiringTap() { /* The visual owner is already hidden/unloaded. */ }
</script>
<template>
  <MzView class="mz-app-shell" :style="stageStyle">
    <MzView :id="portalHost.target" class="mz-portal-host" :flatten="false" :event-through="true" :native-interaction-enabled="portalHost.layers.nativeInteraction.value" />
    <MzDockContentPlane :content-right="dockContentRight" :rail-width="dockWidth" :rail-left="snapshot.layout.window && dockWidth ? snapshot.layout.window.windowWidth - dockWidth : undefined"
      :surface-color="sharedSurfaceColor" :optics="dockCovered || dockEditing ? 'none' : dockOptics"
      :continuous-artwork="integratedDock && !!$slots['dock-surface'] && !snapshot.layout.companionFrame"
      :ambient-scene="snapshot.current.id + ':' + (tabState?.tabId ?? '')">
    <template v-if="$slots['dock-surface'] || (dockContentRight && snapshot.layout.companionFrame)" #surface>
      <slot name="dock-surface" />
      <MzPaneCompanion v-if="dockContentRight && snapshot.layout.companionFrame" part="background" :frame="snapshot.layout.companionFrame" :trailing-bleed="dockWidth" />
    </template>
    <template #default>
    <MzPaneCompanion v-if="snapshot.layout.companionFrame" :part="dockContentRight ? 'foreground' : undefined" :frame="snapshot.layout.companionFrame" :trailing-bleed="dockWidth" />
    <MzView v-for="entry in snapshot.renderEntries" :key="entry.id" :id="entry.id === snapshot.current.id ? 'mizar-active-page' : 'mizar-retained-' + entry.id.replace(':', '-')" class="mz-page-slot" :aria-hidden="snapshot.layout.visibleKeys.includes(entry.id) && !entry.context.unloaded ? undefined : 'true'" :style="slotStyle(entry.id)" :flatten="false" :enable-exposure-ui-clip="true" :hardware-layer="routeSurfaceHardwareLayer(snapshot.routeAndroidPresentation, motionParticipant(entry.id) || previewParticipant(entry.id), props.hardwareLayerPaths?.includes(entry.path) === true)" :onTransitionend="motionEndHandler(entry.id, snapshot.routeMotion?.sequence)" :onTransitionstart="snapshot.routeAndroidPresentation ? motionStartHandler(entry.id, snapshot.routeMotion?.sequence) : undefined">
      <PageSlot :entry="entry" :frame="slotFrame(entry.id)" :component="entry.component" :transitions="navigation.transitions" :defer-mount="snapshot.routeAndroidPresentation" :defer-content="snapshot.routeAndroidPresentation && (!!snapshot.routeMotion || !!snapshot.backPreview)" :visible="snapshot.layout.visibleKeys.includes(entry.id) && !entry.context.unloaded" :valid="snapshot.stack.includes(entry) && !entry.context.unloaded" :title="routeTitles.get(entry.path) ?? ''" :can-go-back="snapshot.stack.length > 1 && entry.id === snapshot.current.id" :inset-top="snapshot.layout.window?.safeAreaInsets?.top ?? 0" @content-mounted="navigation.contentMounted" />
      <MzView v-if="hasShade(entry.id)" class="mz-route-shade" :event-through="true" :style="shadeStyle(entry.id)" />
      <MzView v-if="inputShield(entry.id)" v-bind="inputShield(entry.id)" class="mz-route-input-shield" :flatten="false" :accessibility-element="false" aria-hidden="true" @tap="blockRetiringTap" />
    </MzView>
    </template>
    </MzDockContentPlane>
    <MzTrailingDock v-if="dockWidth && dockLayout && !dockCovered" :integrated="integratedDock" :layout="dockLayout" :actions="dockActions" @select="!dockCovered && dock.invoke($event)" />
    <MzOverlayHost :controller="overlays" />
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-app-shell { display: flex; flex-direction: column; width: 100%; height: 100%; min-height: 0; position: relative; overflow: hidden; background-color: theme.$color-background; }
.mz-page-slot { display: flex; flex-direction: column; min-height: 0; position: absolute; background-color: theme.$color-background; overflow: hidden; transition-property: transform, opacity, border-radius; transform-origin: center center; }
.mz-route-shade { position: absolute; left: 0; top: 0; width: 100%; height: 100%; pointer-events: none; background-color: #090B10; transition-property: opacity; }
.mz-route-input-shield { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 100; pointer-events: auto; }
.mz-portal-host { position: absolute; left: 0; top: 0; width: 100%; height: 100%; z-index: 900; pointer-events: none; overflow: visible; }
</style>
