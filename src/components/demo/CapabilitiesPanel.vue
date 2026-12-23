<script setup lang="ts">
import CapabilityIcon from '../CapabilityIcon.vue';
import { capabilityGroups, filterCapabilities } from '../../capability-catalog.ts';
import type { CapabilityGroup } from '../../capability-catalog.ts';
const emit = defineEmits<{ open: [id: string] }>();
const filter = ref('');
const group = ref<CapabilityGroup>('all');
const showApis = ref(false);
const items = computed(() => filterCapabilities(filter.value, group.value));
function reset() { filter.value = ''; group.value = 'all'; }
const summaries: Record<string, string> = {
  request: '请求服务，查看返回', navigation: '页面跳转与传参', storage: '记住数据，下次打开还在', window: '窗口尺寸与安全区域',
  overlay: '提示、弹窗与加载', plugin: '看看已接入的插件', device: '设备信息与系统偏好', network: '连接状态与实时消息',
  permission: '查询授权与系统设置', media: '照片、视频与拍摄', clipboard: '复制和读取文字', keyboard: '输入与键盘避让',
  location: '地图选点与前台定位', transfer: '下载、上传与继续传输', scan: '识别二维码与条码', drawing: '绘图、镂空与图片编辑',
  performance: 'CPU、内存与运行状态', webview: '在应用里打开网页', editor: '文字格式与图文编辑', tools: '页面尺寸与数据处理',
  system: '连接应用与系统', haptics: '感受振动与触感', accessibility: '读屏、播报与文字大小', animation: '播放与控制动画', updates: '资源与应用更新',
};
function iconTone(id: string) {
  if (['navigation', 'window', 'device', 'network', 'webview'].includes(id)) return 'blue';
  if (['storage', 'performance'].includes(id)) return 'amber';
  if (['plugin', 'editor', 'tools', 'animation'].includes(id)) return 'violet';
  if (['permission', 'location'].includes(id)) return 'green';
  return 'coral';
}
</script>
<template>
  <MzView class="capabilities-panel">
    <MzText class="capabilities-panel__title">功能体验</MzText>
    <MzView class="index-search">
      <CapabilityIcon name="search" :size="18" />
      <MzInput v-model="filter" class="index-search__input" placeholder="搜索功能，例如绘图、编辑、网络" aria-label="搜索功能" :style="{ backgroundColor: 'transparent', borderWidth: '0rpx', padding: '0rpx', height: '88rpx', minHeight: '88rpx' }" />
      <MzView v-if="filter" class="index-search__clear" role="button" :accessibility-element="true" accessibility-trait="button" accessibility-label="清除搜索" @tap="filter = ''"><MzText class="index-search__clear-text">清除</MzText></MzView>
    </MzView>
    <MzView class="catalog-tabs" role="tablist" aria-label="功能分类">
      <MzView v-for="item in capabilityGroups" :key="item.id" class="catalog-tab" :class="{ 'catalog-tab--active': group === item.id }" role="tab" :aria-label="item.label" :aria-selected="group === item.id ? 'true' : 'false'" :accessibility-element="true" accessibility-trait="button" :accessibility-label="item.label + (group === item.id ? '，已选中' : '')" @tap="group = item.id">
        <MzText class="catalog-tab__text" :class="{ 'catalog-tab__text--active': group === item.id }" :max-lines="1">{{ item.label }}</MzText>
        <MzView v-if="group === item.id" class="catalog-tab__indicator" :accessibility-element="false" />
      </MzView>
    </MzView>
    <MzView class="capabilities-panel__options"><MzText class="capabilities-panel__count">{{ items.length }} 项体验</MzText><MzButton class="capabilities-panel__api-toggle" variant="text" size="small" @tap="showApis = !showApis">{{ showApis ? '隐藏接口名' : '显示接口名' }}</MzButton></MzView>
    <MzView class="capability-list">
      <MzView v-for="(item, index) in items" :key="item.id" class="capability-row" :class="{ 'capability-row--last': index === items.length - 1 }" role="button" :accessibility-element="true" accessibility-trait="button" :accessibility-label="item.title" @tap="emit('open', item.id)">
        <MzView class="capability-row__icon" :class="'capability-row__icon--' + iconTone(item.id)"><CapabilityIcon :name="item.id" :size="30" /></MzView>
        <MzView class="capability-row__copy"><MzText class="capability-row__title">{{ item.title }}</MzText><MzText class="capability-row__description">{{ summaries[item.id] ?? item.summary }}</MzText><MzText v-if="showApis" class="capability-row__api">{{ item.api }}</MzText></MzView>
        <CapabilityIcon name="chevron" :size="16" />
      </MzView>
      <MzView v-if="!items.length" class="capability-empty"><CapabilityIcon name="search" :size="28" /><MzText class="capability-empty__text">没有匹配的能力</MzText><MzText class="capability-empty__hint">试试其他关键词，或重置筛选。</MzText><MzButton variant="outline" class="capability-empty__reset" @tap="reset">重置筛选</MzButton></MzView>
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.capabilities-panel { display: flex; flex-direction: column; width: 100%; padding-top: 36rpx; background-color: theme.$color-surface; }
.capabilities-panel__title { color: theme.$color-text; font-size: 44rpx; line-height: 60rpx; font-weight: 700; }
.index-search { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; margin-top: 28rpx; padding: 0 24rpx; border-radius: 24rpx; background-color: #f6f7f9; box-sizing: border-box; }
.index-search__input { flex: 1; min-width: 0; margin-left: 16rpx; font-size: 28rpx; }
.index-search__clear { display: flex; justify-content: center; align-items: center; min-width: 88rpx; height: 88rpx; flex-shrink: 0; padding-left: 16rpx; box-sizing: border-box; }
.index-search__clear-text { color: theme.$color-primary; font-size: 24rpx; line-height: 40rpx; }
.catalog-tabs { display: flex; flex-direction: row; align-items: stretch; width: 100%; margin-top: 28rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.catalog-tab { position: relative; display: flex; justify-content: center; align-items: center; flex: 1; flex-basis: 0; width: 25%; min-width: 0; min-height: 88rpx; padding: 10rpx 0 16rpx; box-sizing: border-box; }
.catalog-tab__text { max-width: 100%; font-size: 26rpx; line-height: 40rpx; color: theme.$color-text-secondary; white-space: nowrap; text-align: center; }
.catalog-tab__text--active { color: theme.$color-primary; font-weight: 600; }
.catalog-tab__indicator { position: absolute; bottom: 8rpx; width: 36rpx; height: 6rpx; border-radius: 4rpx; background-color: theme.$color-brand; }
.capabilities-panel__count { color: theme.$color-text-muted; font-size: 24rpx; line-height: 40rpx; }
.capabilities-panel__options { display: flex; flex-direction: row; align-items: center; justify-content: space-between; margin-top: 12rpx; margin-bottom: 4rpx; }
.capabilities-panel__options .capabilities-panel__count { margin: 0; flex: 1; min-width: 0; }
.capabilities-panel__api-toggle.mz-button { width: 216rpx; flex-shrink: 0; }
.capability-row__description { max-width: 100%; font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; margin-top: 6rpx; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.capability-list { display: flex; flex-direction: column; min-width: 0; background-color: theme.$color-surface; }
.capability-row { display: flex; flex-direction: row; align-items: center; min-height: 144rpx; padding: 24rpx 0; border-bottom: 2rpx solid theme.$color-surface-border-soft; box-sizing: border-box; }
.capability-row--last { border-bottom: none; }
.capability-row__icon { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; border-radius: 28rpx; flex-shrink: 0; margin-right: 24rpx; }
.capability-row__icon--coral { background-color: #fff2f1; }
.capability-row__icon--blue { background-color: #eef6ff; }
.capability-row__icon--amber { background-color: #fff7ec; }
.capability-row__icon--violet { background-color: #f5f0ff; }
.capability-row__icon--green { background-color: #eef8f3; }
.capability-row__copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.capability-row__title { max-width: 100%; color: theme.$color-text; font-size: 30rpx; line-height: 44rpx; font-weight: 600; }
.capability-row__api { margin-top: 4rpx; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; word-break: break-all; }
.capability-empty { display: flex; flex-direction: column; align-items: center; padding: 64rpx 24rpx; }
.capability-empty__text { max-width: 100%; margin-top: 24rpx; font-size: 30rpx; line-height: 44rpx; color: theme.$color-text; text-align: center; }
.capability-empty__hint { max-width: 100%; font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; margin-top: 12rpx; text-align: center; }
.capability-empty__reset { width: 272rpx; margin-top: 32rpx; }
</style>
