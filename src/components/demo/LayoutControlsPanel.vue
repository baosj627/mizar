<script setup lang="ts">
import ThemeCoveragePanel from './ThemeCoveragePanel.vue';
const showAlert = ref(true);
const feedback = ref('点击图标、链接或分组中的项目');
const tiles = [{ key: '组件', height: 108 }, { key: '统一 API', height: 154 }, { key: '共享页面', height: 140 }, { key: '按需插件', height: 94 }];
const autoTiles = [{ key: '自然内容 A', lines: 2 }, { key: '自然内容 B', lines: 4 }, { key: '自然内容 C', lines: 3 }, { key: '自然内容 D', lines: 1 }].map(item => ({ key: item.key, data: item.lines }));
const waterfallExpanded = ref(false);
const waterfallState = ref('等待自然内容测量');
const currentGroup = ref<string | number>('a');
const groups = [{ value: 'a', label: 'A 组件' }, { value: 'b', label: 'B 能力' }, { value: 'c', label: 'C 插件' }];
const extended = ref(false);
const indexList = ref<{ refresh(): Promise<boolean> } | null>(null);
const indexFeedback = ref('点击分组，快速定位内容');
const pageOverlay = ref(false);
const appOverlay = ref(false);
const darkTheme = ref(false), alternateCoral = ref(false), sideIndex = ref(false);
function indexUnavailable(error: unknown) { indexFeedback.value = '测量暂不可用：' + (error instanceof Error ? error.message : String(error)); }
async function changeContent() { extended.value = !extended.value; if (await indexList.value?.refresh()) indexFeedback.value = '内容高度变化后已重新测量。'; }
</script>
<template>
  <MzView class="layout-controls">
    <MzCard><MzText class="layout-controls__heading">导航栏</MzText><MzNavbar title="示例页面" show-back action-text="更多" @back="feedback = '返回事件已触发'" @action="feedback = '更多操作已触发'" /><MzText class="layout-controls__hint">点击返回或更多，查看交互反馈。</MzText></MzCard>
    <MzCard><MzText class="layout-controls__heading">内容覆盖层</MzText><MzText class="layout-controls__hint">分别查看页面级与应用级内容层。</MzText><MzButton variant="outline" @tap="pageOverlay = true">打开页面内容层</MzButton><MzText class="layout-controls__hint">{{ feedback }}</MzText></MzCard>
    <MzCard><MzSection title="布局组合" description="12 栏栅格，保持统一间距" action-text="恢复提示" @action="showAlert = true"><MzRow :gutter="12"><MzCol :span="6"><MzView class="layout-controls__tile"><MzIcon name="check" label="已准备" /><MzText>左半栏</MzText></MzView></MzCol><MzCol :span="6"><MzView class="layout-controls__tile"><MzIcon name="info" label="查看示例信息" clickable @tap="feedback = '信息图标已响应'" /><MzText>右半栏</MzText></MzView></MzCol></MzRow><MzGap :height="16" /><MzAlert v-model:show="showAlert" type="success" title="组件可组合" description="关闭只改变本地演示状态。" closable /></MzSection></MzCard>
    <MzCard><MzCellGroup title="分组列表"><MzCell title="共享页面" description="点击查看交互反馈" clickable arrow @tap="feedback = '共享页面项目已响应'" /><MzCell title="统一 API" value="mz.xxx" /></MzCellGroup><MzGap height="24rpx" /><MzLink href="/pages/detail?id=window" text="查看链接触发值" @activate="feedback = '链接事件：' + $event" /></MzCard>
    <MzCard><MzSection title="常用字体图标" description="适合导航、操作与状态展示"><MzRow :gutter="12"><MzCol :span="4"><MzView class="layout-controls__tile"><MzIcon name="home" size="48rpx" label="首页字体图标" /><MzText>首页</MzText></MzView></MzCol><MzCol :span="4"><MzView class="layout-controls__tile"><MzIcon name="camera" size="48rpx" label="相机字体图标" /><MzText>相机</MzText></MzView></MzCol><MzCol :span="4"><MzView class="layout-controls__tile"><MzIcon name="font:star" size="48rpx" label="星形字体图标" /><MzText>星形</MzText></MzView></MzCol></MzRow></MzSection></MzCard>
    <MzCard><MzSection title="主题与控件状态" description="体验深浅主题与禁用状态"><MzButton variant="text" @tap="darkTheme = !darkTheme">{{ darkTheme ? '恢复浅色' : '切换深色' }}</MzButton><MzButton variant="text" @tap="alternateCoral = !alternateCoral">{{ alternateCoral ? '恢复默认珊瑚' : '切换暖珊瑚' }}</MzButton><MzConfigProvider disabled button-size="small" :color-mode="darkTheme ? 'dark' : 'light'" :theme="alternateCoral ? { primary: '#b94236', primarySoft: '#fff1eb', onPrimary: '#ffffff' } : undefined"><template #default="{ config }"><MzText :style="{ color: config.theme.text, padding: '24rpx' }">跟随主题的文字</MzText><MzButton @tap="feedback = '不应触发'">继承禁用状态</MzButton><MzGap :height="12" /><MzButton :disabled="false" variant="outline" @tap="feedback = '此按钮保持可用'">显式保持可用</MzButton><ThemeCoveragePanel /></template></MzConfigProvider></MzSection><MzText class="layout-controls__hint">深浅主题与珊瑚色均可切换，已有表单状态保持不变。</MzText></MzCard>
    <MzCard><MzSection title="瀑布流排列" description="高低错落的内容，保持舒适间距"><MzWaterfall :items="tiles"><template #item="{ item }"><MzView class="layout-controls__tile layout-controls__waterfall"><MzText>{{ item.key }}</MzText></MzView></template></MzWaterfall></MzSection></MzCard>
    <MzCard><MzSection title="自动测高瀑布流" description="内容变化后重新排列"><MzButton variant="outline" @tap="waterfallExpanded = !waterfallExpanded">{{ waterfallExpanded ? '恢复自然内容' : '增加首项内容' }}</MzButton><MzText class="layout-controls__hint">{{ waterfallState }}</MzText><MzWaterfall height-mode="auto" :items="autoTiles" @layout="waterfallState = '已排列 ' + $event.items.length + ' 项内容'" @unavailable="waterfallState = '暂时无法排列内容'"><template #item="{ item, index }"><MzView class="layout-controls__auto-tile"><MzText class="layout-controls__heading">{{ item.key }}</MzText><MzText v-for="line in (Number(item.data) + (index === 0 && waterfallExpanded ? 5 : 0))" :key="line" class="layout-controls__hint">第 {{ line }} 段 · 把生活里的小美好收集起来。</MzText></MzView></template></MzWaterfall></MzSection></MzCard>
    <MzText class="layout-controls__feedback" role="status">{{ feedback }}</MzText>
    <MzCard><MzText class="layout-controls__heading">索引列表与吸顶</MzText><MzText class="layout-controls__hint">顶部点按或侧边拖动，快速定位分组。</MzText><MzButton variant="text" @tap="sideIndex = !sideIndex">{{ sideIndex ? '切换顶部索引' : '切换侧边拖动索引' }}</MzButton><MzButton variant="outline" @tap="changeContent">{{ extended ? '恢复分组内容' : '增加首组内容' }}</MzButton><MzText class="layout-controls__hint">当前分组：{{ currentGroup }} · {{ indexFeedback }}</MzText></MzCard>
    <MzIndexList ref="indexList" v-model="currentGroup" :groups="groups" :position="sideIndex ? 'side' : 'top'" :animated="false" @select="indexFeedback = '已派发跳转：' + $event" @unavailable="indexUnavailable">
      <template #section="{ group, index }"><MzView class="layout-controls__index-content"><MzText v-for="row in (index === 0 ? (extended ? 8 : 3) : index === 1 ? 5 : 4)" :key="row" class="layout-controls__index-row">{{ group.label }} · 本地演示 {{ row }}{{ index === 1 ? '：这组包含较长的文字，让布局根据内容自然换行。' : '' }}</MzText></MzView></template>
    </MzIndexList>
    <MzFullScreen v-model="pageOverlay" title="页面内容层" @close="feedback = '页面内容层已关闭：' + $event" @unavailable="feedback = '当前覆盖能力受限：' + String($event)"><MzView class="layout-controls__overlay-copy"><MzText class="layout-controls__heading">页面内容层</MzText><MzText class="layout-controls__hint">关闭后继续浏览，下方页面保留当前状态。</MzText><MzButton @tap="appOverlay = true">再打开应用内容层</MzButton><MzButton variant="outline" @tap="pageOverlay = false">返回组件演示</MzButton></MzView></MzFullScreen>
    <MzFullScreen v-model="appOverlay" scope="app" title="应用内容层" @unavailable="feedback = '当前覆盖能力受限：' + String($event)"><MzView class="layout-controls__overlay-copy"><MzText class="layout-controls__heading">应用内容层</MzText><MzText class="layout-controls__hint">关闭上层后，页面内容层仍然保留。</MzText><MzButton @tap="appOverlay = false">关闭上层</MzButton></MzView></MzFullScreen>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.layout-controls { display: flex; flex-direction: column; gap: demo.$section-gap; min-width: 0; }
.layout-controls > .mz-card { @include demo.card; }
.layout-controls__tile { display: flex; flex-direction: column; align-items: center; justify-content: center; min-height: 160rpx; gap: 12rpx; border-radius: 20rpx; background-color: theme.$color-primary-soft; }
.layout-controls__tile text { font-size: 26rpx; line-height: 40rpx; }
.layout-controls__waterfall { height: 100%; min-height: 0; }
.layout-controls__auto-tile { display: flex; flex-direction: column; padding: 24rpx; border-radius: 20rpx; background-color: theme.$color-primary-soft; }
.layout-controls__heading { @include demo.title; }
.layout-controls__hint, .layout-controls__feedback { @include demo.hint; margin-top: 16rpx; }
.layout-controls__index-content { display: flex; flex-direction: column; background-color: theme.$color-surface; border-radius: 24rpx; padding: 24rpx; }
.layout-controls__index-row { color: theme.$color-text; font-size: 26rpx; line-height: 40rpx; padding: 24rpx 0; }
.layout-controls__overlay-copy { display: flex; flex-direction: column; padding: 32rpx; }
.layout-controls__overlay-copy .mz-button { margin-top: 24rpx; }
</style>
