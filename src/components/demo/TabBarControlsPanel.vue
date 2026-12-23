<script setup lang="ts">
import { useNavigationControlsDemo } from './useNavigationControlsDemo.ts';
import type { NavigationControlsDemo } from './useNavigationControlsDemo.ts';
const props = defineProps<{ session?: NavigationControlsDemo }>();
const session = props.session ?? useNavigationControlsDemo();
const { busy, output, detailsOpen, tabState, notice: tabNotice, root, target, run } = session;
const tabItem = computed(() => tabState.value?.items.find(item => item.value === 'components'));
const tabPrompt = computed(() => tabItem.value?.redDot ? 'dot' : tabItem.value?.badge !== undefined ? 'badge' : 'none');
const coralTab = computed(() => tabState.value?.style.backgroundColor === '#fff2f0');
function syncTabState() {
  if (!session.active()) return;
  try { tabState.value = mz.getTabBarState(root); }
  catch { tabState.value = null; }
}
function changePrompt(kind: 'none' | 'badge' | 'dot') {
  return run(async () => {
    if (kind === 'badge') await mz.setTabBarBadge({ ...target, text: '12' });
    else if (kind === 'dot') await mz.showTabBarRedDot(target);
    else { await mz.removeTabBarBadge(target); await mz.hideTabBarRedDot(target); }
  }, 'tabPrompt.' + kind);
}
function changeTabStyle(coral: boolean) { return run(() => mz.setTabBarStyle({ ...root, backgroundColor: coral ? '#fff2f0' : '#ffffff', color: '#6f747d', selectedColor: '#d83a48' }), 'setTabBarStyle'); }
function restoreTab() { return run(async () => { await mz.setTabBarItem({ ...target, label: '组件', disabled: false }); await mz.setTabBarStyle({ ...root, backgroundColor: '#ffffff', color: '#6f747d', selectedColor: '#d83a48' }); await mz.removeTabBarBadge(target); await mz.hideTabBarRedDot(target); await mz.showTabBar(root); }, 'restoreTabBar'); }
const stopObserving = session.observeOutcome((error, failed) => {
  syncTabState();
  tabNotice.value = failed ? error instanceof Error ? error.message : '操作未完成' : '底栏已更新';
});
onUnmounted(stopObserving);
onMounted(() => { void nextTick(syncTabState); });
onShow(syncTabState);
</script>
<template><MzCard class="navigation-controls navigation-controls--tab"><MzText class="navigation-controls__title">底栏外观</MzText><MzText class="navigation-controls__hint">调整提示和配色，即时查看底部效果。</MzText>
<MzView class="navigation-controls__settings">
  <MzView class="navigation-controls__setting-row">
    <MzView class="navigation-controls__setting-copy"><MzText class="navigation-controls__setting-title">显示底栏</MzText><MzText class="navigation-controls__setting-hint">关闭后可在这里重新开启</MzText></MzView>
    <MzSwitch class="navigation-controls__visibility" :model-value="tabState?.visible ?? true" :disabled="busy" label="显示底栏" @change="run(() => $event ? mz.showTabBar(root) : mz.hideTabBar(root), 'tabBar.visibility')" />
  </MzView>
  <MzView class="navigation-controls__setting">
    <MzText class="navigation-controls__setting-title">组件入口提示</MzText>
    <MzView class="navigation-controls__choices"><MzButton class="navigation-controls__badge-clear" :variant="tabPrompt === 'none' ? 'primary' : 'outline'" :aria-pressed="tabPrompt === 'none' ? 'true' : 'false'" :disabled="busy" @tap="changePrompt('none')">无提示</MzButton><MzButton class="navigation-controls__red-dot" :variant="tabPrompt === 'dot' ? 'primary' : 'outline'" :aria-pressed="tabPrompt === 'dot' ? 'true' : 'false'" :disabled="busy" @tap="changePrompt('dot')">小红点</MzButton><MzButton class="navigation-controls__badge" :variant="tabPrompt === 'badge' ? 'primary' : 'outline'" :aria-pressed="tabPrompt === 'badge' ? 'true' : 'false'" :disabled="busy" @tap="changePrompt('badge')">数字角标</MzButton></MzView>
  </MzView>
  <MzView class="navigation-controls__setting">
    <MzText class="navigation-controls__setting-title">背景配色</MzText>
    <MzView class="navigation-controls__choices"><MzButton class="navigation-controls__style-default" :variant="!coralTab ? 'primary' : 'outline'" :aria-pressed="!coralTab ? 'true' : 'false'" :disabled="busy" @tap="changeTabStyle(false)">简洁白色</MzButton><MzButton class="navigation-controls__style" :variant="coralTab ? 'primary' : 'outline'" :aria-pressed="coralTab ? 'true' : 'false'" :disabled="busy" @tap="changeTabStyle(true)">浅珊瑚色</MzButton></MzView>
  </MzView>
  <MzView class="navigation-controls__setting-row navigation-controls__setting-row--last">
    <MzView class="navigation-controls__setting-copy"><MzText class="navigation-controls__setting-title">完整入口名称</MzText><MzText class="navigation-controls__setting-hint">将「组件」显示为「组件体验」</MzText></MzView>
    <MzSwitch class="navigation-controls__item" :model-value="tabItem?.label === '组件体验'" :disabled="busy" label="显示完整入口名称" @change="run(() => mz.setTabBarItem({ ...target, label: $event ? '组件体验' : '组件' }), 'setTabBarItem')" />
  </MzView>
  <MzView class="navigation-controls__actions"><MzButton class="navigation-controls__tab-restore" variant="outline" :disabled="busy" @tap="restoreTab">恢复默认</MzButton><MzButton class="navigation-controls__read" variant="outline" :disabled="busy" @tap="detailsOpen = !detailsOpen; detailsOpen && run(() => mz.getTabBarState(root), 'getTabBarState')">{{ detailsOpen ? '收起参数' : '查看参数' }}</MzButton></MzView>
  <MzText v-if="tabNotice" class="navigation-controls__notice">{{ tabNotice }}</MzText>
</MzView>
<MzText v-if="output && detailsOpen" class="navigation-controls__result" :selectable="true">{{ output }}</MzText></MzCard></template>
<style lang="scss">
@use './navigation-controls';
@use '@mizar/ui/theme' as theme;
.navigation-controls.navigation-controls--tab { margin-top: 24rpx; padding: 28rpx; border: 0; border-radius: 24rpx; }
.navigation-controls--tab .navigation-controls__title { font-size: 30rpx; line-height: 44rpx; }
.navigation-controls--tab .navigation-controls__hint { margin-top: 8rpx; line-height: 36rpx; }
.navigation-controls__settings { display: flex; flex-direction: column; margin-top: 12rpx; }
.navigation-controls__setting-row { display: flex; flex-direction: row; align-items: center; justify-content: space-between; min-height: 112rpx; padding: 20rpx 0; box-sizing: border-box; }
.navigation-controls__setting-row--last { border-bottom: 0; }
.navigation-controls__setting-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; margin-right: 24rpx; }
.navigation-controls__setting-title { color: theme.$color-text; font-size: 26rpx; line-height: 40rpx; font-weight: 500; }
.navigation-controls__setting-hint { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 34rpx; margin-top: 4rpx; }
.navigation-controls__setting { display: flex; flex-direction: column; padding: 24rpx 0; }
.navigation-controls__choices, .navigation-controls__actions { display: flex; flex-direction: row; gap: 16rpx; margin-top: 16rpx; }
.navigation-controls__choices > .mz-button, .navigation-controls__actions > .mz-button { width: 0; flex: 1; min-width: 0; min-height: 88rpx; padding: 14rpx 8rpx; font-size: 24rpx; }
.navigation-controls__choices .mz-button__label, .navigation-controls__actions .mz-button__label { font-size: 24rpx; line-height: 40rpx; }
.navigation-controls__actions > .mz-button { border-color: theme.$color-border; color: theme.$color-text-secondary; }
.navigation-controls__actions .mz-button__label { color: theme.$color-text-secondary; }
.navigation-controls__notice { margin-top: 20rpx; color: theme.$color-primary; font-size: 24rpx; line-height: 36rpx; text-align: center; }
</style>
