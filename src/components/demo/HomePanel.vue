<script setup lang="ts">
import CapabilityIcon from '../CapabilityIcon.vue';
import mark from '../../assets/brand/mizar-mark.png';
import sculpture from '../../assets/brand/mizar-sculpture.png';
import { capabilities } from '../../capability-catalog.ts';
const props = withDefaults(defineProps<{ recent: string[]; notice: string; dateRangeText?: string; active?: boolean }>(), { active: true, dateRangeText: '' });
const emit = defineEmits<{ open: [id: string]; section: [tab: string, section?: string]; component: [id: string]; date: []; about: [] }>();
const enabled = ref(true), rating = ref(3);
const windowInfo = useWindowInfo();
const compact = computed(() => (windowInfo.value?.windowWidth || 390) <= 375);
const recentItems = computed(() => props.recent.slice(0, 3).map(id => capabilities.find(item => item.id === id)!).filter(Boolean));
async function openDocs(url: string) {
  try {
    await mz.openURL({ url });
  } catch (error) {
    if (error instanceof MizarError && error.code === 'CANCELLED') return;
    await mz.showToast({ title: '无法打开教程，请允许浏览器打开新窗口' });
  }
}
</script>
<template>
  <MzView class="home-panel" :class="{ 'home-panel--compact': compact }">
    <MzView class="home-nav">
      <MzImage :src="mark" alt="Mizar" class="home-brand__mark" />
      <MzText class="home-brand__name">Mizar 开阳</MzText>
      <MzLink class="home-docs" href="https://baosj627.github.io/mizar/docs/" text="开发教程" :underline="false" @activate="openDocs" />
    </MzView>
    <MzView class="home-hero">
      <MzView class="home-hero__lead"><MzView class="home-hero__copy"><MzText class="home-hero__title">把想法，</MzText><MzText class="home-hero__title home-hero__title--coral">做成应用。</MzText></MzView><MzImage :src="sculpture" alt="" mode="aspectFit" class="home-hero__art" /></MzView>
      <MzText class="home-hero__subtitle">从一个喜欢的组件开始</MzText>
      <MzView class="home-hero__actions"><MzButton class="home-hero__start" @tap="emit('section', 'components')">开始体验</MzButton><MzButton variant="outline" class="home-hero__about" @tap="emit('about')">查看框架</MzButton></MzView>
    </MzView>
    <MzView class="home-shortcuts">
      <MzView class="home-shortcut" role="button" aria-label="组件预览" accessibility-label="组件预览" @tap="emit('section', 'components')"><MzView class="home-shortcut__icon home-shortcut__icon--coral"><CapabilityIcon name="cube" :size="28" /></MzView><MzText class="home-shortcut__label">组件预览</MzText></MzView>
      <MzView class="home-shortcut" role="button" aria-label="功能体验" accessibility-label="功能体验" @tap="emit('section', 'capabilities')"><MzView class="home-shortcut__icon home-shortcut__icon--violet"><CapabilityIcon name="code" :size="28" /></MzView><MzText class="home-shortcut__label">功能体验</MzText></MzView>
      <MzView class="home-shortcut" role="button" aria-label="我的收藏" accessibility-label="我的收藏" @tap="emit('section', 'mine', 'favorites')"><MzView class="home-shortcut__icon home-shortcut__icon--amber"><CapabilityIcon name="star" :size="28" /></MzView><MzText class="home-shortcut__label">我的收藏</MzText></MzView>
      <MzView class="home-shortcut" role="button" aria-label="运行环境" accessibility-label="运行环境" @tap="emit('section', 'mine', 'environment')"><MzView class="home-shortcut__icon home-shortcut__icon--blue"><CapabilityIcon name="window" :size="28" /></MzView><MzText class="home-shortcut__label">运行环境</MzText></MzView>
    </MzView>
    <MzView class="home-section-heading"><MzText class="home-section-title">随手试试</MzText><MzView class="home-more" role="button" aria-label="更多组件" accessibility-label="更多组件" @tap="emit('section', 'components')"><MzText class="home-more__text">更多组件</MzText><CapabilityIcon name="chevron" :size="13" /></MzView></MzView>
    <MzView class="home-features">
      <MzView class="home-live-row">
        <MzView class="home-live-card home-live-card--rating"><MzView class="home-live-heading"><MzText class="home-live-label">评分</MzText><MzView class="home-live-more" role="button" aria-label="评分示例" accessibility-label="评分示例" @tap="emit('component', 'rate')"><CapabilityIcon name="chevron" :size="13" /></MzView></MzView><MzRate v-model="rating" allow-clear label="首页评分示例" class="home-live-rating" /></MzView>
        <MzView class="home-live-card home-live-card--switch"><MzText class="home-live-label">开关</MzText><MzView class="home-switch-row"><MzSwitch v-model="enabled" label="首页开关示例" /><MzText class="home-switch-state">{{ enabled ? '已开启' : '已关闭' }}</MzText></MzView></MzView>
      </MzView>
      <MzView class="home-date" role="button" :aria-label="'日期范围选择' + (dateRangeText ? '，' + dateRangeText : '')" :accessibility-label="'日期范围选择' + (dateRangeText ? '，' + dateRangeText : '')" accessibility-trait="button" @tap="emit('date')">
        <MzView class="home-date__icon"><CapabilityIcon name="calendar" :size="34" /></MzView>
        <MzView class="home-feature__copy"><MzText class="home-feature__title">日期范围选择</MzText><MzText class="home-feature__description" :class="{ 'home-feature__description--selected': dateRangeText }">{{ dateRangeText || '点一点，选好开始和结束日期' }}</MzText></MzView>
        <MzView class="home-date__arrow"><CapabilityIcon name="chevron" :size="14" /></MzView>
      </MzView>
    </MzView>
    <MzView v-if="recentItems.length" class="home-section-heading home-section-heading--recent"><MzText class="home-section-title">最近浏览</MzText></MzView>
    <MzView v-if="recentItems.length" class="home-recents">
      <MzView v-for="(item, index) in recentItems" :key="item.id" class="home-recent-card" :class="'home-recent-card--' + index" role="button" :aria-label="item.title" accessibility-trait="button" :accessibility-label="item.title" @tap="emit('open', item.id)">
        <MzView class="home-recent-card__top"><MzView class="home-recent-card__icon"><CapabilityIcon :name="item.id" :size="28" /></MzView><CapabilityIcon name="chevron" :size="12" /></MzView>
        <MzText class="home-recent-card__title">{{ item.title }}</MzText>
      </MzView>
    </MzView>
    <MzText v-if="notice" class="home-notice">{{ notice }}</MzText>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.home-panel{display:flex;flex-direction:column;width:100%;max-width:1120rpx;align-self:center;box-sizing:border-box;padding:0 40rpx 44rpx;}
.home-nav{display:flex;flex-direction:row;align-items:center;min-height:104rpx;}
.home-brand__mark{width:72rpx;height:46rpx;margin-right:16rpx;}
.home-brand__name{flex:1;font-size:34rpx;line-height:52rpx;font-weight:700;color:theme.$color-text;}
.home-docs.mz-link{font-size:26rpx;line-height:88rpx;font-weight:600;}
.home-hero{display:flex;flex-direction:column;margin-top:12rpx;}
.home-hero__lead{position:relative;display:flex;flex-direction:row;min-height:168rpx;}
.home-hero__copy{display:flex;flex-direction:column;flex:1;padding-right:212rpx;padding-top:4rpx;}
.home-hero__title{color:theme.$color-text;font-size:50rpx;line-height:68rpx;font-weight:800;}
.home-hero__title--coral{color:#f75c54;}
.home-hero__art{position:absolute;right:-16rpx;top:-24rpx;width:272rpx;height:272rpx;}
.home-hero__subtitle{color:theme.$color-text-secondary;font-size:26rpx;line-height:44rpx;margin-top:12rpx;}
.home-hero__actions{display:flex;flex-direction:row;margin-top:28rpx;}
.home-hero__start.mz-button{width:268rpx;min-height:88rpx;padding:16rpx 24rpx;background-color:theme.$color-primary;border-color:theme.$color-primary;color:#fff;font-size:30rpx;line-height:44rpx;font-weight:700;}
.home-hero__start .mz-button__label{color:#fff;font-size:30rpx;line-height:44rpx;font-weight:700;}
.home-hero__about.mz-button{width:232rpx;min-height:88rpx;padding:16rpx 20rpx;margin-left:20rpx;background-color:theme.$color-surface;border-color:theme.$color-border;color:theme.$color-text-secondary;}
.home-hero__about .mz-button__label{color:theme.$color-text-secondary;font-size:26rpx;line-height:40rpx;}
.home-shortcuts{display:flex;flex-direction:row;justify-content:space-between;margin-top:40rpx;}
.home-shortcut{display:flex;flex-direction:column;align-items:center;min-width:0;flex:1;min-height:140rpx;}
.home-shortcut__label{font-size:24rpx;line-height:40rpx;color:theme.$color-text;margin-top:16rpx;}
.home-shortcut__icon{display:flex;align-items:center;justify-content:center;width:96rpx;height:96rpx;border-radius:28rpx;}
.home-shortcut__icon--coral{background-color:#fff0f1;}
.home-shortcut__icon--violet{background-color:#f4efff;}
.home-shortcut__icon--amber{background-color:#fff7e9;}
.home-shortcut__icon--blue{background-color:#edf5ff;}
.home-section-heading{display:flex;flex-direction:row;align-items:center;justify-content:space-between;margin-top:36rpx;margin-bottom:16rpx;}
.home-section-title{font-size:30rpx;line-height:44rpx;font-weight:700;color:theme.$color-text;}
.home-more{display:flex;flex-direction:row;align-items:center;justify-content:center;min-width:88rpx;min-height:88rpx;}
.home-more__text{color:theme.$color-text-secondary;font-size:24rpx;line-height:40rpx;margin-right:8rpx;}
.home-features{display:flex;flex-direction:column;}
.home-live-row{display:flex;flex-direction:row;}
.home-live-card{display:flex;flex-direction:column;flex:1;min-width:0;min-height:208rpx;padding:20rpx 24rpx;border:2rpx solid #f9e8e8;border-radius:28rpx;box-sizing:border-box;justify-content:center;}
.home-live-card--rating{background-color:#fff5f4;}
.home-live-card--switch{background-color:#f6f2ff;border-color:#eee7fa;margin-left:20rpx;}
.home-live-heading{display:flex;flex-direction:row;align-items:center;justify-content:space-between;min-height:88rpx;}
.home-live-more{display:flex;align-items:center;justify-content:flex-end;min-width:88rpx;min-height:88rpx;}
.home-live-label{font-size:28rpx;line-height:60rpx;font-weight:600;color:theme.$color-text;}
.home-live-rating{min-width:0;}
.home-live-rating .mz-rate__star{width:48rpx;}
.home-live-rating .mz-rate__empty,.home-live-rating .mz-rate__filled{width:48rpx;font-size:48rpx;}
.home-switch-row{display:flex;flex-direction:row;align-items:center;min-height:88rpx;}
.home-switch-state{margin-left:16rpx;font-size:24rpx;line-height:40rpx;color:theme.$color-text-secondary;}
.home-date{display:flex;flex-direction:row;align-items:center;min-height:164rpx;padding:24rpx;margin-top:20rpx;border-radius:28rpx;border:2rpx solid #f8e6e4;background-color:#fff8f6;box-sizing:border-box;}
.home-date__icon{display:flex;align-items:center;justify-content:center;width:96rpx;height:96rpx;margin-right:24rpx;border-radius:26rpx;background-color:#fff;flex-shrink:0;}
.home-date__arrow{display:flex;align-items:center;justify-content:center;width:48rpx;height:64rpx;margin-left:12rpx;flex-shrink:0;}
.home-feature__copy{display:flex;flex-direction:column;flex:1;min-width:0;}
.home-feature__title{color:theme.$color-text;font-size:30rpx;line-height:48rpx;font-weight:600;}
.home-feature__description{color:theme.$color-text-secondary;font-size:24rpx;line-height:40rpx;margin-top:4rpx;}
.home-feature__description--selected{font-size:22rpx;color:#c55d58;}
.home-section-heading--recent{margin-top:36rpx;}
.home-recents{display:flex;flex-direction:row;}
.home-recent-card{display:flex;flex-direction:column;flex:1;min-width:0;min-height:192rpx;padding:20rpx;border-radius:26rpx;border:2rpx solid #f9e8e5;background-color:#fff6f3;box-sizing:border-box;}
.home-recent-card--1{margin-left:16rpx;border-color:#ede7fa;background-color:#f6f2fc;}
.home-recent-card--2{margin-left:16rpx;border-color:#e4edf6;background-color:#f1f7fc;}
.home-recent-card__top{display:flex;flex-direction:row;align-items:center;justify-content:space-between;min-height:80rpx;}
.home-recent-card__icon{display:flex;align-items:center;justify-content:center;width:80rpx;height:80rpx;border-radius:24rpx;background-color:#fff;flex-shrink:0;}
.home-recent-card__title{margin-top:20rpx;color:theme.$color-text;font-size:25rpx;line-height:38rpx;font-weight:600;}
.home-notice{font-size:24rpx;line-height:40rpx;color:theme.$color-text-secondary;margin-top:16rpx;}
.home-panel--compact .home-hero__title{font-size:46rpx;line-height:64rpx;}
.home-panel--compact .home-hero__copy{padding-right:196rpx;}
.home-panel--compact .home-hero__art{width:236rpx;height:236rpx;top:-16rpx;}
.home-panel--compact .home-hero__start.mz-button{width:252rpx;}
.home-panel--compact .home-hero__about.mz-button{width:212rpx;}
.home-panel--compact .home-live-card{padding-left:20rpx;padding-right:20rpx;}
.home-panel--compact .home-live-rating .mz-rate__star,.home-panel--compact .home-live-rating .mz-rate__empty,.home-panel--compact .home-live-rating .mz-rate__filled{width:44rpx;}
.home-panel--compact .home-recent-card{padding:16rpx;}
.home-panel--compact .home-recent-card__icon{width:72rpx;height:72rpx;border-radius:22rpx;}
.home-panel--compact .home-recent-card__title{font-size:24rpx;}
</style>
