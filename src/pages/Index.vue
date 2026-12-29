<script setup lang="ts">
import HomePanel from '../components/demo/HomePanel.vue';
import ComponentCatalogPanel from '../components/demo/ComponentCatalogPanel.vue';
// Full component experiences have their own shared page/subpackage boundary.
import CapabilitiesPanel from '../components/demo/CapabilitiesPanel.vue';
import MyPanel from '../components/demo/MyPanel.vue';
import TabBarControlsPanel from '../components/demo/TabBarControlsPanel.vue';
import { readDemoCollection, recordRecent, recentStorageKey } from '../demo-data.ts';
import { componentExamples, resolveComponentExample } from '../component-catalog.ts';
import { capabilityEntryURL } from '../experience-sections.ts';
import type { MzCalendarValue } from '@mizar/ui';
const page = usePageContext();
const pageScope = usePageScope();
const resumedTab = mz.getBundleResumeState('demo.tab');
// MzTabHost synchronizes the configured initial selection after mounting.
const activeTab = ref<string | undefined>(undefined);
const mySection = ref<'favorites' | 'recent' | 'environment'>('environment');
const mySectionRequest = ref(0);
const recent = ref<string[]>([]);
const notice = ref('');
const dateRangeOpen = ref(false);
const dateRange = ref<string[]>([]);
const dateRangeText = computed(() => dateRange.value.length === 2 ? dateRange.value.join(' 至 ') : '');
const componentOpening = ref(false);
let capabilityOpening = false;
watch(activeTab, value => {
  mz.setBundleResumeState('demo.tab', value ?? null);
  if (value !== undefined && value !== 'home') dateRangeOpen.value = false;
});
onHide(() => { dateRangeOpen.value = false; });
function openDateRange() {
  if (page.visible && (activeTab.value === undefined || activeTab.value === 'home')) dateRangeOpen.value = true;
}
function confirmDateRange(value: MzCalendarValue) {
  if (Array.isArray(value) && value.length === 2) dateRange.value = [...value];
}
onReady(async () => {
  if (!resumedTab) return;
  try {
    const state = mz.getTabBarState({ url: page.path });
    if (state.tabId !== resumedTab && state.items.some(item => item.value === resumedTab && !item.disabled)) {
      await mz.switchTab({ url: state.url, tabId: resumedTab });
    }
  } catch (error) {
    if (!(error instanceof MizarError) || error.code !== 'CANCELLED') notice.value = '上次页面未恢复，可继续使用当前页面。';
  }
});
async function refreshRecent() {
  try { recent.value = await readDemoCollection(recentStorageKey); notice.value = ''; }
  catch { notice.value = '暂时无法读取最近浏览，可继续体验其他能力。'; }
}
onShow(refreshRecent);
function selectSection(value: string, section?: string) {
  let state;
  try { state = mz.getTabBarState({ url: page.path }); }
  catch { notice.value = '页面暂时无法切换'; return; }
  if (!state.items.some(item => item.value === value && !item.disabled)) return;
  if (section === 'favorites' || section === 'recent' || section === 'environment') { mySection.value = section; mySectionRequest.value++; }
  void mz.switchTab({ url: state.url, tabId: value }).catch(error => { notice.value = error instanceof Error ? error.message : '页面暂时无法切换'; });
}
async function openCapability(id: string) {
  if (capabilityOpening || componentOpening.value || !page.visible) return;
  capabilityOpening = true;
  const current = pageScope.capture();
  try {
    await mz.navigateTo({ url: capabilityEntryURL(id), sourceKey: page.key });
    void recordRecent(id).catch(() => { notice.value = '本次浏览记录未保存，请检查当前平台存储能力。'; });
  }
  catch (error) { if (current()) await mz.showToast({ title: error instanceof Error ? error.message : '页面暂时无法打开' }); }
  finally { capabilityOpening = false; }
}
async function openComponents(category: string, example?: string) {
  if (componentOpening.value || capabilityOpening || !page.visible) return;
  if (!componentExamples.some(item => item.id === example || item.id === category) && !['foundation', 'form', 'selection', 'feedback', 'display', 'navigation', 'business', 'extended'].includes(category)) return;
  const item = componentExamples.find(item => item.id === example || item.id === category) ?? resolveComponentExample(category, example);
  componentOpening.value = true;
  try { await mz.navigateTo({ url: '/pages/components?category=' + encodeURIComponent(item.category) + '&example=' + encodeURIComponent(item.id), sourceKey: page.key }); }
  catch (error) { notice.value = error instanceof Error ? error.message : '组件体验暂时无法打开'; }
  finally { componentOpening.value = false; }
}
async function about() {
  try { await mz.showModal({
    title: '关于 Mizar',
    content: '开阳 Mizar · v0.1 基础版\n这是一个功能体验 App：先选功能，看效果；需要接入自己的项目时，再展开开发详情。\n同一套 Vue 页面支持 App、网页与小程序。各端支持范围不同，不可用的功能会直接说明。',
    showCancel: false,
  }); } catch { /* The page may have been disposed while the dialog was open. */ }
}
</script>

<template>
  <MzPage class="demo-root">
    <MzTabHost id="mizar-demo-page" v-model="activeTab" panel-class="demo-panel">
      <template #home>
        <MzScroll class="demo-scroll demo-scroll--white"><MzView class="demo-content-wrap"><MzView class="demo-content demo-content--home"><HomePanel :active="activeTab === 'home' || activeTab === undefined" :recent="recent" :notice="notice" :date-range-text="dateRangeText" @date="openDateRange" @open="openCapability" @component="id => openComponents(id)" @section="selectSection" @about="about" /></MzView></MzView></MzScroll>
      </template>
      <template #components>
        <MzScroll class="demo-scroll demo-scroll--components"><MzView class="demo-content-wrap"><MzView class="demo-content"><ComponentCatalogPanel :busy="componentOpening" :notice="notice" @open="openComponents" /></MzView></MzView></MzScroll>
      </template>
      <template #capabilities>
        <MzScroll class="demo-scroll demo-scroll--white"><MzView class="demo-content-wrap"><MzView class="demo-content"><CapabilitiesPanel @open="openCapability" /></MzView></MzView></MzScroll>
      </template>
      <template #mine>
        <MzScroll class="demo-scroll demo-scroll--mine"><MzView class="demo-content-wrap"><MzView class="demo-content demo-content--mine"><MyPanel :active="activeTab === 'mine'" :initial-section="mySection" :section-request="mySectionRequest" @open="openCapability" @section="selectSection"><template #appearance><TabBarControlsPanel /></template></MyPanel></MzView></MzView></MzScroll>
      </template>
    </MzTabHost>
    <MzCalendar :model-value="dateRange" v-model:open="dateRangeOpen" mode="range" title="选择日期范围" confirm-text="选好了" @confirm="confirmDateRange" />
  </MzPage>
</template>

<style lang="scss">
@use '../components/demo/demo-surface' as demo;
.demo-body { display: flex; flex-direction: column; flex: 1; min-height: 0; width: 100%; }
.demo-panel {
  display: flex; flex-direction: column; flex: 1; min-height: 0; width: 100%;
  /* #ifndef APP-ANDROID */
  background-color: #ffffff;
  /* #endif */
}
/* #ifdef APP-ANDROID */
/* 路由壳已铺页面底色；各滚动区各自绘制一次，不在其下再画两张同尺寸背景。 */
.demo-root { background-color: transparent; }
.demo-scroll--white { background-color: #ffffff; }
/* #endif */
.demo-scroll { flex: 1; min-height: 0; width: 100%; }
.demo-scroll--components { background-color: demo.$canvas; }
.demo-scroll--mine { background-color: demo.$canvas; }
.demo-content-wrap { display: flex; flex-direction: column; align-items: center; width: 100%; }
.demo-content { display: flex; flex-direction: column; width: 100%; max-width: 1720rpx; padding: 0 36rpx 48rpx; box-sizing: border-box; }
.demo-content--home { padding: 0; }
.demo-content--mine { max-width: 1080rpx; padding: 0 32rpx 40rpx; }
</style>
