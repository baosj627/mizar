<script setup lang="ts">
import UiGlyph from './UiGlyph.vue';
import MzNavbarBackIcon from './MzNavbarBackIcon.vue';
import { useNavbarBackDrag } from './navbar-back-drag.ts';
import { MzView, MzText } from '@mizar/ui-platform';
import MzSafeArea from './MzSafeArea.vue';
import { useNavigationRenderer } from './use-navigation-renderer.ts';
import { computed, provide, useAttrs, useSlots } from '@mizar/vue';
import { navbarDockOwnership, useTrailingDockActions, type PageDockAction } from './trailing-dock-actions.ts';
import type { MzIconName } from './layout.ts';
import { renderStyle } from './render-style.ts';
import { useConsumedSafeArea, provideConsumedSafeArea } from './safe-area.ts';
import { useNavbarPageLayout } from './page-navbar-layout.ts';
import { useNavbarTitleCenterStyle, useNavbarTopBarRegion } from './navbar-top-bar.ts';
import { useMiniProgramNavbarLayout } from './use-mini-program-navbar-layout.ts';
defineOptions({ inheritAttrs: false });
const props = withDefaults(defineProps<{ title?: string; titleClass?: string; showBack?: boolean; backText?: string; actionText?: string; disabled?: boolean; safeArea?: boolean; navigation?: boolean; immersive?: boolean; overlay?: boolean; backDockIcon?: MzIconName; dockActions?: readonly PageDockAction[]; dockEnabled?: boolean; collapseWhenDocked?: boolean }>(), { title: '', backText: '返回', safeArea: true, navigation: false, immersive: false, overlay: false, backDockIcon: 'arrow-left', dockEnabled: true });
const managed = useNavigationRenderer('navbar', props.navigation);
const attrs = useAttrs();
const miniProgramLayout = useMiniProgramNavbarLayout();
const nativeLayout = computed(() => props.navigation && miniProgramLayout.value?.nativeBack ? miniProgramLayout.value : null);
const safeEdges = computed(() => nativeLayout.value ? ['top'] as const : props.safeArea ? props.overlay ? ['top', 'left', 'right'] as const : ['top'] as const : []);
const nativeSideInset = computed(() => nativeLayout.value ? Math.max(nativeLayout.value.leftInset ?? 0, nativeLayout.value.rightInset) : 0);
const nativeRowStyle = computed(() => nativeLayout.value ? renderStyle({
  height: nativeLayout.value.height, minHeight: nativeLayout.value.height, maxHeight: nativeLayout.value.height,
  // Keep a plain page title centered while clearing both native controls.
  paddingLeft: nativeSideInset.value, paddingRight: nativeSideInset.value,
  boxSizing: 'border-box',
}) : undefined);
const nativeSideStyle = computed(() => nativeLayout.value ? renderStyle({ width: 'auto', minWidth: 0, height: '100%', maxHeight: '100%' }) : undefined);
const nativeCenterStyle = computed(() => nativeLayout.value ? renderStyle({ flexDirection: 'row', justifyContent: 'center', height: '100%', padding: 0, overflow: 'hidden' }) : undefined);
const nativeActionStyle = computed(() => nativeLayout.value ? renderStyle({ height: '100%', minHeight: 0, paddingTop: 0, paddingBottom: 0 }) : undefined);
function titleStyle() { return renderStyle([
  { color: managed.state.value.frontColor },
  nativeLayout.value ? { whiteSpace: 'nowrap', overflow: 'hidden', textOverflow: 'ellipsis' } : {},
]); }
function surfaceStyle() { return renderStyle([
  props.immersive ? { backgroundColor: 'transparent' } : {},
  attrs.style,
  managed.state.value.backgroundColor ? { backgroundColor: managed.state.value.backgroundColor } : {},
  props.overlay ? { position: 'absolute', top: 0, left: 0, right: 0, zIndex: 10 } : {},
  measuredRow.value ? { paddingTop: measuredRow.value.top } : {},
  // Share the native title row instead of drawing another row below it.
  // MzSafeArea still marks top as consumed for nested content.
  nativeLayout.value ? { paddingTop: safeAreaConsumed.value.includes('top') ? 0 : nativeLayout.value.top } : {},
]); }
const emit = defineEmits<{ back: []; action: [] }>();
function back() { if (!props.disabled && props.showBack) emit('back'); }
const backDrag = useNavbarBackDrag(() => !!props.showBack && !props.disabled && !docked.value, back);
function action() { if (!props.disabled && props.actionText) emit('action'); }
// showBack 声明动作语义；默认行、自定义行和左插槽走同一注册及 @back 回调。
const docked = useTrailingDockActions(() => {
  if (!props.dockEnabled || nativeLayout.value) return [];
  const items: PageDockAction[] = props.showBack ? [{ id: 'back', label: props.backText, icon: props.backDockIcon, disabled: props.disabled, onTap: back }] : [];
  for (const extra of props.dockActions ?? []) {
    if (items.some(item => item.id === extra.id)) continue;
    items.push(props.disabled ? { ...extra, disabled: true } : extra);
  }
  return items;
});
provide(navbarDockOwnership, { docked, localBack: computed(() => props.showBack && !docked.value && !nativeLayout.value), label: computed(() => props.backText), disabled: computed(() => props.disabled), back });
const collapsed = computed(() => props.collapseWhenDocked && docked.value);
const reportedTopBar = useNavbarTopBarRegion();
const slots = useSlots();
// Existing custom rows using automatic safe area never opted into measured horizontal avoidance.
// Custom rows owning their own insets (:safe-area="false") may use #row.topBar explicitly.
const eligibleTopBar = computed(() => props.safeArea && slots.row ? null : reportedTopBar.value);
const safeAreaConsumed = useNavbarPageLayout(() => ({ safeArea: props.safeArea && !collapsed.value, measuredTitleRow: !!eligibleTopBar.value, immersive: props.immersive, overlay: props.overlay, nativeNavigation: nativeLayout.value !== null }), useConsumedSafeArea());
// Never reserve the compact band a second time inside a container that already consumed the top.
const topBar = computed(() => !collapsed.value && !safeAreaConsumed.value.includes('top') ? eligibleTopBar.value : null);
const measuredRow = computed(() => props.safeArea ? topBar.value : null);
const titleCenterStyle = useNavbarTitleCenterStyle(() => topBar.value);
const defaultTitleStyle = computed(() => nativeCenterStyle.value ?? renderStyle(titleCenterStyle(152)));
const measuredRowStyle = computed(() => {
  const row = measuredRow.value;
  if (!row) return undefined;
  const side = Math.max(row.left, row.right);
  return renderStyle({ height: row.extent, minHeight: row.extent, maxHeight: row.extent,
    paddingLeft: side, paddingRight: side, boxSizing: 'border-box' });
});
provideConsumedSafeArea(() => safeAreaConsumed.value);
</script>
<template>
  <MzSafeArea v-if="!collapsed" v-bind="$attrs" :id="managed.id" :flatten="false" :navbar-edge-gap="safeArea" class="mz-navbar" :class="{ 'mz-navbar--immersive': immersive, 'mz-navbar--overlay': overlay, 'mz-navbar--native': !!nativeLayout }" :style="surfaceStyle()" :edges="[...safeEdges]">
    <slot name="row" :docked="docked" :back="back" :topBar="topBar" :titleCenterStyle="titleCenterStyle">
    <MzView class="mz-navbar__row" :class="{ 'mz-navbar__row--measured': !!measuredRow }" :style="measuredRowStyle || nativeRowStyle">
      <MzView class="mz-navbar__side" :style="nativeSideStyle">
        <slot v-if="!showBack || !docked" name="left" :docked="docked">
          <slot v-if="!nativeLayout" name="back">
          <MzView v-if="showBack" v-bind="backDrag.touch" class="mz-navbar__back" :class="{ 'mz-navbar__pressable': !disabled }" role="button" :aria-label="backText" :accessibility-label="backText" :aria-disabled="disabled ? 'true' : undefined" @tap="backDrag.tap">
              <MzNavbarBackIcon v-if="immersive" />
              <template v-else>
                <UiGlyph class="mz-navbar__back-icon" name="arrow-left" :style="{ color: managed.state.value.frontColor }" />
                <MzText class="mz-navbar__back-text" :style="{ color: managed.state.value.frontColor }">{{ backText }}</MzText>
              </template>
            </MzView>
          </slot>
        </slot>
      </MzView>
      <MzView class="mz-navbar__center" :style="defaultTitleStyle">
        <MzView v-if="managed.state.value.loading" class="mz-navbar__loading" role="status" aria-label="加载中" :style="renderStyle([{ borderTopColor: managed.state.value.frontColor }, nativeLayout ? { marginBottom: 0, marginRight: '6rpx', flexShrink: 0 } : {}])" />
        <MzText v-if="managed.state.value.title !== undefined" class="mz-navbar__title" :text-maxline="measuredRow ? 1 : undefined" :class="titleClass" :style="titleStyle()">{{ managed.state.value.title }}</MzText>
        <slot v-else><MzText class="mz-navbar__title" :text-maxline="measuredRow ? 1 : undefined" :class="titleClass" :style="titleStyle()">{{ title }}</MzText></slot>
      </MzView>
      <MzView class="mz-navbar__side mz-navbar__side--right" :style="nativeSideStyle">
        <slot name="right">
          <MzView v-if="actionText" class="mz-navbar__action" :class="{ 'mz-navbar__pressable': !disabled }" :style="nativeActionStyle" role="button" :aria-label="actionText" :accessibility-label="actionText" :aria-disabled="disabled ? 'true' : undefined" @tap="action">
            <MzText class="mz-navbar__action-text" :style="{ color: managed.state.value.frontColor }">{{ actionText }}</MzText>
          </MzView>
        </slot>
      </MzView>
    </MzView>
    </slot>
  </MzSafeArea>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-navbar__pressable { @include theme.press-feedback; }
.mz-navbar { width: 100%; flex-shrink: 0; background-color: theme.$color-surface; box-sizing: border-box; }
.mz-navbar__row { display: flex; flex-direction: row; align-items: center; min-height: 104rpx; }
// The pane may be wider than a phone: old rpx minima must not outgrow the host's measured row.
.mz-navbar__row--measured .mz-navbar__side { height: 100%; max-width: 30%; align-items: center; }
.mz-navbar__row--measured .mz-navbar__center { height: 100%; padding: 0; justify-content: center; overflow: hidden; }
.mz-navbar__row--measured .mz-navbar__title { max-width: 100%; overflow: hidden; white-space: nowrap; text-overflow: ellipsis; }
.mz-navbar__row--measured .mz-navbar__back, .mz-navbar__row--measured .mz-navbar__action { min-height: 44px; /* mz-rpx: physical touch minimum */ height: 100%; max-height: 100%; padding-top: 0; padding-bottom: 0; }
.mz-navbar__side { display: flex; flex-direction: row; width: 152rpx; flex-shrink: 0; }
.mz-navbar__side--right { justify-content: flex-end; }
.mz-navbar__center { display: flex; flex-direction: column; flex: 1; min-width: 0; align-items: center; padding: 12rpx 0; }
.mz-navbar__title { color: theme.$color-text; font-size: 32rpx; font-weight: 600; line-height: 48rpx; text-align: center; }
.mz-navbar__back, .mz-navbar__action { display: flex; flex-direction: row; align-items: center; justify-content: center; min-width: 88rpx; min-height: 88rpx; padding: 12rpx 20rpx; box-sizing: border-box; }
.mz-navbar__back-icon { margin-right: 6rpx; color: theme.$color-primary; font-size: 40rpx; line-height: 44rpx; }
.mz-navbar__back-text, .mz-navbar__action-text { color: theme.$color-primary; font-size: 28rpx; line-height: 44rpx; }
</style>
<style lang="scss">.mz-navbar__loading { width: 28rpx; height: 28rpx; margin-bottom: 6rpx; border: 4rpx solid rgba(128,128,128,.25); border-top-color: #d83a48; border-radius: 50%; animation: mz-navbar-spin .8s linear infinite; }@keyframes mz-navbar-spin { to { transform: rotate(360deg); } }</style>
