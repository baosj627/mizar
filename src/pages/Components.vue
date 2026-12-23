<script setup lang="ts">
import type { MzCalendarValue, MzDropdownValue, MzScrollHandle } from '@mizar/ui';
import '../components/demo/navbar-preview.scss';
import CapabilityIcon from '../components/CapabilityIcon.vue';
import ComponentsPanel from '../components/demo/ComponentsPanel.vue';
import ScrollControlsPanel from '../components/demo/ScrollControlsPanel.vue';
import InteractionControlsPanel from '../components/demo/InteractionControlsPanel.vue';
import QRCodePanel from '../components/demo/QRCodePanel.vue';
import VideoPanel from '../components/demo/VideoPanel.vue';
import VantCorePanel from '../components/demo/VantCorePanel.vue';
import VantFormsNavigationPanel from '../components/demo/VantFormsNavigationPanel.vue';
import VantFeedbackDisplayPanel from '../components/demo/VantFeedbackDisplayPanel.vue';
import VantBusinessPanel from '../components/demo/VantBusinessPanel.vue';
import { describeComponentExample, resolveComponentExample } from '../component-examples.ts';
import type { ComponentCategory } from '../component-examples.ts';
const page = usePageContext();
const active = ref(page.visible);
const category = ref<ComponentCategory>('foundation');
const example = ref('button');
const currentExample = computed(() => resolveComponentExample(category.value, example.value));
const navbarMode = ref<'standard' | 'immersive' | 'overlay'>('immersive');
const navbarDemo = computed(() => currentExample.value.id === 'layout');
const navbarImmersive = computed(() => navbarDemo.value && navbarMode.value !== 'standard');
const navbarOverlay = computed(() => navbarDemo.value && navbarMode.value === 'overlay');
const navbarSnippet = computed(() => navbarMode.value === 'overlay' ? '<MzNavbar immersive overlay />' : navbarMode.value === 'immersive' ? '<MzNavbar immersive />' : '<MzNavbar />');
const navbarModes = [{ value: 'standard', label: '普通导航' }, { value: 'immersive', label: '沉浸占位' }, { value: 'overlay', label: '沉浸浮层' }] as const;
const notice = ref('');
const popupOpen = ref(false);
const sheetOpen = ref(false);
const optionOpen = ref(false);
const dateOpen = ref(false);
const pathOpen = ref(false);
const calendarOpen = ref(false);
const filterOpen = ref(false);
const componentScroll = ref<MzScrollHandle>();
const componentScrollTop = ref(0);
const tipsOpen = ref(false);
const tipsMessage = ref('这是页面根层提示，不占用列表滚动空间。');
const fabVisible = ref(false);
const fabOpen = ref(false);
const fabActions = [{ value: 'tips', label: '显示顶部提示' }, { value: 'close', label: '收起浮动操作' }];
const dateRange = ref<MzCalendarValue>([]);
const filterValue = ref<MzDropdownValue>({});
const filterMenus = [{ key: 'target', label: '目标平台', options: [{ value: 'app', label: 'App' }, { value: 'web', label: 'H5' }, { value: 'mini', label: '小程序' }] }, { key: 'status', label: '状态', options: [{ value: 'ready', label: '可用' }, { value: 'pending', label: '待验证' }] }];
const option = ref<string | number | null>(null);
const date = ref('');
const selectionPath = ref<(string | number)[]>([]);
const modeOptions = [{ value: 'standard', label: '标准模式' }, { value: 'compact', label: '紧凑模式' }, { value: 'unavailable', label: '暂不可用', disabled: true }, ...Array.from({ length: 32 }, (_, index) => ({ value: 'mode-' + index, label: '显示方案 ' + String(index + 1).padStart(2, '0') }))];
const categoryOptions = [
  { value: 'content', label: '内容', children: [{ value: 'card', label: '卡片' }, { value: 'tag', label: '标签' }] },
  { value: 'form', label: '表单', children: [{ value: 'input', label: '输入框' }, { value: 'selection', label: '选择器', children: [{ value: 'date', label: '日期' }, { value: 'cascade', label: '级联' }] }] },
  { value: 'unavailable', label: '暂不可用', disabled: true },
  ...Array.from({ length: 32 }, (_, index) => ({ value: 'collection-' + index, label: '灵感分类 ' + String(index + 1).padStart(2, '0'), children: Array.from({ length: 32 }, (_, child) => ({ value: 'item-' + index + '-' + child, label: '分类 ' + (index + 1) + ' · 项目 ' + String(child + 1).padStart(2, '0') })) })),
];
type DemoCategory = { value: string; label: string; children?: DemoCategory[] };
const selectionSummary = computed(() => {
  let nodes: DemoCategory[] = categoryOptions;
  const labels: string[] = [];
  for (const value of selectionPath.value) {
    const item = nodes.find(node => node.value === value);
    if (!item) break;
    labels.push(item.label); nodes = item.children ?? [];
  }
  return { option: modeOptions.find(item => item.value === option.value)?.label ?? '', date: date.value, path: labels.join(' / '), range: Array.isArray(dateRange.value) ? dateRange.value.join(' 至 ') : dateRange.value,
    filter: filterMenus.map(menu => menu.options.find(item => item.value === filterValue.value[menu.key])?.label).filter(Boolean).join(' / ') };
});
function openSelection(kind: 'option' | 'date' | 'path' | 'range' | 'filter') {
  if (!active.value) return;
  optionOpen.value = kind === 'option'; dateOpen.value = kind === 'date'; pathOpen.value = kind === 'path';
  calendarOpen.value = kind === 'range'; filterOpen.value = kind === 'filter';
}
function closeOverlays() {
  popupOpen.value = false; sheetOpen.value = false; optionOpen.value = false; dateOpen.value = false; pathOpen.value = false;
  calendarOpen.value = false; filterOpen.value = false; tipsOpen.value = false; fabVisible.value = false; fabOpen.value = false;
}
const sheetActions = [{ value: 'save', label: '保存到本地', description: '演示选择事件，不会上传数据' }, { value: 'share', label: '分享示例', disabled: true }, ...Array.from({ length: 32 }, (_, index) => ({ value: 'action-' + index, label: '快捷操作 ' + String(index + 1).padStart(2, '0'), description: index === 31 ? '滑动到底，选择最后一项' : '只回显选择结果' }))];
onLoad(query => {
  const selected = resolveComponentExample(query.category, query.example);
  closeOverlays();
  category.value = selected.category;
  example.value = selected.id;
  navbarMode.value = 'immersive';
});
onShow(() => { active.value = true; });
onHide(() => { active.value = false; closeOverlays(); });
onUnload(() => { active.value = false; closeOverlays(); });
onUnmounted(closeOverlays);
async function back() {
  if (!active.value) return;
  closeOverlays();
  try { await mz.navigateBack({ delta: 1 }); }
  catch (error) { if (active.value) notice.value = error instanceof Error ? error.message : '暂时无法返回'; }
}
</script>
<template>
  <MzPage id="mizar-components-page" :class="{ 'components-page--navbar-demo': navbarDemo }">
    <MzNavbar navigation :title="currentExample.title" :safe-area="navbarImmersive" :immersive="navbarImmersive" :overlay="navbarOverlay" class="components-page__nav"><template #back><MzView class="components-page__back" role="button" aria-label="返回" :accessibility-element="true" accessibility-trait="button" accessibility-label="返回" @tap="back"><CapabilityIcon name="back" :size="22" /></MzView></template></MzNavbar>
    <MzScroll v-if="!currentExample.independentScroll" ref="componentScroll" scroll-id="demo-components-scroll" class="components-page__scroll" @scroll="componentScrollTop = readScrollTop($event)">
      <MzView v-if="navbarDemo" class="components-page__navbar-hero"><MzText class="components-page__navbar-eyebrow">沉浸式导航</MzText><MzText class="components-page__navbar-hero-title">让背景延伸，让内容自然排列。</MzText><MzText class="components-page__navbar-hero-caption">顶部按钮保留安全距离。</MzText></MzView>
      <MzView class="components-page__wrap"><MzView class="components-page__content">
        <MzView class="components-page__intro"><MzText class="components-page__title">{{ currentExample.title }}</MzText><MzText class="components-page__description">{{ describeComponentExample(currentExample) }}</MzText></MzView>
        <MzCard v-if="navbarDemo" class="components-page__navbar-controls"><MzView class="components-page__navbar-modes"><MzButton v-for="item in navbarModes" :key="item.value" :class="'components-page__navbar-mode--' + item.value" size="small" :variant="navbarMode === item.value ? 'primary' : 'outline'" @tap="navbarMode = item.value">{{ item.label }}</MzButton></MzView><MzText class="components-page__navbar-description">{{ navbarMode === 'overlay' ? '导航栏悬浮在背景上，正文从页面顶部开始。' : navbarMode === 'immersive' ? '导航栏透明并自动占位，正文无需 margin-top。' : '普通导航保留页面安全区，背景使用默认导航栏外观。' }}</MzText><MzText class="components-page__navbar-code">{{ navbarSnippet }}</MzText></MzCard>
        <MzText v-if="notice" class="components-page__notice" role="status" aria-live="polite">{{ notice }}</MzText>
        <QRCodePanel v-if="currentExample.panel === 'qrcode'" :key="example" />
        <VantCorePanel v-else-if="currentExample.panel === 'vant-core'" :key="example" :example="example" />
        <VantFormsNavigationPanel v-else-if="currentExample.panel === 'vant-forms'" :key="example" :example="example" />
        <VantFeedbackDisplayPanel v-else-if="currentExample.panel === 'vant-feedback'" :key="example" :example="example" :active="active" />
        <VantBusinessPanel v-else-if="currentExample.panel === 'vant-business'" :key="example" :example="example" />
        <VideoPanel v-else-if="active && currentExample.panel === 'video'" />
        <ComponentsPanel v-else-if="!currentExample.panel && example !== 'scroll' && example !== 'interaction'" :active="active" :initial-category="category" :example="example" :component-names="currentExample.components" :selection="selectionSummary" @open-selection="openSelection" @open-popup="popupOpen = true" @open-action-sheet="sheetOpen = true" @open-top-tips="tipsOpen = true" @open-floating="fabVisible = !fabVisible; fabOpen = false" />
        <InteractionControlsPanel v-if="active && example === 'interaction'" />
      </MzView></MzView>
    </MzScroll>
    <ScrollControlsPanel v-if="active && example === 'scroll'" class="components-page__standalone" />
    <VantFeedbackDisplayPanel v-if="currentExample.independentScroll && example !== 'scroll'" :key="example" :example="example" :active="active" class="components-page__standalone" />
    <MzPopup v-model="popupOpen" title="统一弹层"><MzText>弹层在页面滚动区域之外，返回和遮罩都可以关闭。</MzText><MzButton @tap="popupOpen = false">知道了</MzButton></MzPopup>
    <MzActionSheet v-model="sheetOpen" title="操作菜单" :actions="sheetActions" @select="item => { void mz.showToast({ title: '已选择：' + item.label }).catch(() => {}); }" />
    <MzPicker v-model="option" v-model:open="optionOpen" title="运行模式" :options="modeOptions" />
    <MzDatePicker v-model="date" v-model:open="dateOpen" title="计划日期" min="2024-01-01" max="2030-12-31" />
    <MzCascader v-model="selectionPath" v-model:open="pathOpen" title="组件分类" :options="categoryOptions" />
    <MzCalendar v-model="dateRange" v-model:open="calendarOpen" mode="range" title="选择日期范围" min="2024-01-01" max="2030-12-31" show-lunar festivals />
    <MzDropdown v-model="filterValue" v-model:open="filterOpen" :menus="filterMenus" title="能力筛选" anchor-id="mizar-filter-anchor" anchor-root-id="mizar-components-page" :panel-width="320" :max-height="440" @unavailable="error => { notice = '筛选定位暂不可用：' + String(error); }" />
    <MzBackTop v-if="active && !fabVisible && !currentExample.independentScroll" :scroll-top="componentScrollTop" :target="componentScroll" :bottom="24" @unavailable="tipsMessage = '当前平台没有可用的滚动目标'; tipsOpen = true" />
    <MzFab v-if="active && fabVisible" v-model="fabOpen" :actions="fabActions" :offset-y="24" draggable bounds-id="mizar-components-page" @select="item => { if (item.value === 'close') fabVisible = false; else tipsOpen = true; }" />
    <MzTopTips v-model="tipsOpen" :message="tipsMessage" :duration="3000" />
  </MzPage>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use '../components/demo/demo-surface' as demo;
.components-page__nav { flex-shrink: 0; border-bottom: 0; background-color: demo.$canvas; }
.components-page__nav .mz-navbar__row { min-height: 88rpx; }
.components-page__nav .mz-navbar__title { font-size: 28rpx; line-height: 40rpx; }
.components-page__back { display: flex; align-items: center; justify-content: center; width: 88rpx; height: 88rpx; flex-shrink: 0; }
.components-page__scroll { flex: 1; min-height: 0; width: 100%; background-color: demo.$canvas; }
.components-page__standalone { flex: 1; min-height: 0; width: 100%; background-color: demo.$canvas; padding: 24rpx 32rpx; box-sizing: border-box; }
.components-page__wrap { display: flex; flex-direction: column; align-items: center; width: 100%; }
.components-page__content { display: flex; flex-direction: column; width: 100%; max-width: 1720rpx; padding: 0 32rpx 48rpx; box-sizing: border-box; }
.components-page__intro { display: flex; flex-direction: column; margin-top: 32rpx; margin-bottom: 28rpx; }
.components-page__title { color: theme.$color-text; font-size: 40rpx; line-height: 56rpx; font-weight: 700; }
.components-page__description { margin-top: 10rpx; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 40rpx; }
.components-page__notice { color: theme.$color-danger; font-size: 24rpx; line-height: 40rpx; margin-top: 24rpx; }
</style>
