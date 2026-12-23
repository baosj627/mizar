<script setup lang="ts">
import { useNavigationControlsDemo } from './useNavigationControlsDemo.ts';
import type { NavigationControlsDemo } from './useNavigationControlsDemo.ts';
const props = withDefaults(defineProps<{ title?: string; session?: NavigationControlsDemo }>(), { title: '能力详情' });
const session = props.session ?? useNavigationControlsDemo();
const { busy, output, detailsOpen, owner, root, run } = session;
function entrance(kind: 'fade' | 'slide') { return run(async () => { const caps = mz.getPageTransitionCapabilities(); if (!caps.play || !caps.kinds.includes(kind)) throw new MizarError('UNSUPPORTED', '当前渲染器没有可确认的页面入场转场；不会使用定时器模拟成功'); return mz.playPageTransition({ ...owner(), kind, duration: 180 }); }, 'playPageTransition.' + kind); }
</script>
<template><MzCard class="navigation-controls"><MzText class="navigation-controls__title">导航栏与页面外观</MzText><MzText class="navigation-controls__hint">改变当前页外观，随时恢复默认。</MzText>
<MzView class="navigation-controls__buttons">
  <MzButton class="navigation-controls__title-change" variant="outline" :disabled="busy" @tap="run(() => mz.setNavigationBarTitle({ ...owner(), title: 'Mizar · 页面导航' }), 'setNavigationBarTitle')">换标题</MzButton>
  <MzButton class="navigation-controls__color" variant="outline" :disabled="busy" @tap="run(() => mz.setNavigationBarColor({ ...owner(), backgroundColor: '#d83a48', frontColor: '#ffffff' }), 'setNavigationBarColor')">珊瑚导航栏</MzButton>
  <MzButton class="navigation-controls__loading-show" variant="outline" :disabled="busy" @tap="run(() => mz.showNavigationBarLoading(owner()))">显示加载</MzButton>
  <MzButton class="navigation-controls__loading-hide" variant="outline" :disabled="busy" @tap="run(() => mz.hideNavigationBarLoading(owner()))">隐藏加载</MzButton>
  <MzButton class="navigation-controls__background" variant="outline" :disabled="busy" @tap="run(() => mz.setBackgroundColor({ ...owner(), backgroundColor: '#fff2f0' }))">浅色背景</MzButton>
  <MzButton class="navigation-controls__restore" variant="text" :disabled="busy" @tap="run(async () => { await mz.setNavigationBarTitle({ ...owner(), title }); await mz.setNavigationBarColor({ ...owner(), backgroundColor: '#fcfcfd', frontColor: '#000000' }); await mz.setBackgroundColor({ ...owner(), backgroundColor: '#fcfcfd' }); await mz.hideNavigationBarLoading(owner()); })">恢复默认</MzButton>
  <MzText v-if="detailsOpen" class="navigation-controls__group-title">页面资源</MzText>
  <MzButton v-if="detailsOpen" class="navigation-controls__preload" variant="outline" :disabled="busy" @tap="run(() => mz.preloadPage({ url: '/pages/detail?id=window' }), 'preloadPage')">预载详情</MzButton>
  <MzButton v-if="detailsOpen" class="navigation-controls__cache-read" variant="outline" :disabled="busy" @tap="run(() => mz.getPageCacheInfo(), 'getPageCacheInfo')">查看缓存</MzButton>
  <MzButton v-if="detailsOpen" class="navigation-controls__cache-clear" variant="text" :disabled="busy" @tap="run(() => mz.clearPageCache({ paths: ['/pages/detail'] }), 'clearPageCache')">清理缓存</MzButton>
  <MzText v-if="detailsOpen" class="navigation-controls__folded-hint">只清理详情资源引用，正在显示的页面会保留。</MzText>
  <MzText v-if="detailsOpen" class="navigation-controls__group-title">页面转场</MzText>
  <MzButton v-if="detailsOpen" class="navigation-controls__transition-capabilities" variant="outline" :disabled="busy" @tap="run(() => mz.getPageTransitionCapabilities(), 'getPageTransitionCapabilities')">查看支持</MzButton>
  <MzButton v-if="detailsOpen" class="navigation-controls__fade" variant="outline" :disabled="busy" @tap="entrance('fade')">淡入</MzButton>
  <MzButton v-if="detailsOpen" class="navigation-controls__slide" variant="outline" :disabled="busy" @tap="entrance('slide')">滑入</MzButton>
  <MzButton class="navigation-controls__switch" :disabled="busy" @tap="run(() => mz.switchTab({ ...root, tabId: 'components' }))">返回组件页</MzButton>
</MzView>
<MzButton class="navigation-controls__details-toggle" variant="text" :disabled="false" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起更多操作' : '更多操作' }}</MzButton>
<MzText v-if="output" class="navigation-controls__result" :selectable="true">{{ output }}</MzText></MzCard></template>
<style lang="scss">
@use './navigation-controls';
@use '@mizar/ui/theme' as theme;
.navigation-controls__buttons { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 24rpx; }
.navigation-controls__buttons > .mz-button { flex: 1; min-width: 224rpx; }
.navigation-controls__group-title { width: 100%; margin-top: 20rpx; font-size: 26rpx; line-height: 44rpx; font-weight: 600; color: theme.$color-text; }
.navigation-controls__folded-hint { width: 100%; font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; }
.navigation-controls__details-toggle { margin-top: 20rpx; }
</style>
