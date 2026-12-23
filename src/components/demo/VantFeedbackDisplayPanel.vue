<script setup lang="ts">
import type { MzBarrageItem, MzShareSheetOption } from '@mizar/ui';
import type { ManagedMedia } from '@mizar/core';
import logo from '../../assets/brand/mizar-mark.png';
import sculpture from '../../assets/brand/mizar-sculpture.png';
const props = withDefaults(defineProps<{ example: string; active?: boolean }>(), { active: true });
const previewFiles = shallowRef<ManagedMedia[]>([]), previewSource = ref<'brand' | 'local'>('brand'), previewChoosing = ref(false);
const previewSources = computed(() => previewSource.value === 'local' ? previewFiles.value.map(file => file.path) : [logo, sculpture]);
const previewFileIds = computed(() => previewSource.value === 'local' ? previewFiles.value.map(file => file.id) : []);
let previewSelection = 0;
function releasePreviewFiles() {
  previewSelection++; previewChoosing.value = false;
  const files = previewFiles.value; previewFiles.value = [];
  if (files.length) void mz.releaseFiles({ ids: files.map(file => file.id) }).catch(unavailable);
}
async function choosePreviewImages() {
  if (previewChoosing.value) return;
  const generation = ++previewSelection; previewChoosing.value = true;
  try {
    const chosen = await mz.chooseMedia({ sourceType: ['album'], mediaType: ['image'], count: 3 });
    if (generation !== previewSelection || !alive || !shown || !props.active) { await mz.releaseFiles({ ids: chosen.files.map(file => file.id) }); return; }
    const previous = previewFiles.value; previewFiles.value = chosen.files;
    if (previous.length) await mz.releaseFiles({ ids: previous.map(file => file.id) });
    if (generation !== previewSelection || !alive || !shown || !props.active) return;
    previewSource.value = 'local'; preview.value = chosen.files.length > 0;
  } catch (error) { if (generation === previewSelection && (error as { code?: string })?.code !== 'CANCELLED') unavailable(error); }
  finally { if (generation === previewSelection) previewChoosing.value = false; }
}
const result = ref(''), overlay = ref(false), sheet = ref(false), sheetRows = ref(false), preview = ref(false), popover = ref(false), darkPopover = ref(false), panel = ref(false), bubble = ref(false), freeBubble = ref(true), fullWatermark = ref(false);
const panelHeight = ref(160), bubbleOffset = ref({ x: 48, y: 220 }), refreshLoading = ref(false), refreshCount = ref(0), customRefresh = ref(false), listLoading = ref(false), listError = ref(false), failNext = ref(false), listItems = ref<number[]>([]), listFinished = ref(false);
const panelMode = ref<'basic' | 'anchors' | 'content'>('basic');
const panelAnchors = computed(() => panelMode.value === 'anchors' ? [120, 280, 480] : [160, 320, 520]);
const refreshEntries = [
  { title: '给周末留一点空白', description: '走出熟悉的街道，发现日常以外的风景。', tag: '城市漫步' },
  { title: '一杯手冲的时间', description: '把节奏慢下来，让香气唤醒清晨。', tag: '咖啡日常' },
  { title: '把喜欢的瞬间收藏', description: '记录一束光、一阵风和途中的小惊喜。', tag: '灵感手记' },
  { title: '开启轻装出发的一天', description: '带上好心情，去看一场日落。', tag: '周末计划' },
  { title: '让家多一点温度', description: '整理角落，也整理属于自己的生活。', tag: '居家好物' },
  { title: '一段属于自己的路', description: '不赶时间，沿着河岸再多走一会儿。', tag: '生活片刻' },
];
const barrage = ref<MzBarrageItem[]>([{ id: 1, text: '一份页面，连接多端' }, { id: 2, text: 'Hello Mizar' }, { id: 3, text: '开阳 · 跨端组件' }]);
const manualBarrage = ref<MzBarrageItem[]>([{ id: 4, text: '点开始播放' }, { id: 5, text: '暂停会保留位置' }]);
const barrageControl = ref<{ play(): void; pause(): void }>(), rollingControl = ref<{ start(): void; reset(): void }>(), manualPlaying = ref(false); let itemId = 10, timer: ReturnType<typeof setTimeout> | undefined, alive = true, shown = true;
const text = 'Mizar · 开阳，记录生活里的小美好。周末去逛一场市集，找一家喜欢的咖啡店，或是沿着海边走一走。让那些平凡的日子，也拥有值得收藏的片刻。';
const options = computed(() => sheetRows.value ? [[{ name: '微信', icon: 'wechat' }, { name: '朋友圈', icon: 'wechat-moments' }, { name: '微博', icon: 'weibo' }], [{ name: '复制链接', icon: 'link', description: '公开页面' }, { name: '分享海报', icon: 'poster' }, { name: '二维码', icon: 'qrcode', disabled: true }]] : [{ name: '微信', icon: 'wechat' }, { name: '复制链接', icon: 'link' }, { name: '海报', icon: 'poster' }]);
function share(option: MzShareSheetOption) { result.value = '已选择：' + option.name; sheet.value = false; }
function openPanel(mode: typeof panelMode.value) { panelMode.value = mode; panelHeight.value = mode === 'anchors' ? 120 : mode === 'content' ? 320 : 160; panel.value = true; }
function cleanup() { if (timer !== undefined) clearTimeout(timer); timer = undefined; barrageControl.value?.pause(); manualPlaying.value = false; overlay.value = sheet.value = preview.value = popover.value = darkPopover.value = panel.value = bubble.value = fullWatermark.value = false; refreshLoading.value = listLoading.value = false; }
function delay(work: () => void) { if (timer !== undefined) clearTimeout(timer); timer = setTimeout(() => { timer = undefined; if (alive && shown && props.active) work(); }, 600); }
function refresh() { delay(() => { refreshCount.value++; refreshLoading.value = false; result.value = '已刷新 ' + refreshCount.value + ' 次'; }); }
function load() { delay(() => { if (failNext.value) { failNext.value = false; listError.value = true; listLoading.value = false; return; } const count = listItems.value.length; listItems.value = [...listItems.value, ...Array.from({ length: 8 }, (_, i) => count + i + 1)]; listFinished.value = listItems.value.length >= 32; listLoading.value = false; }); }
function addBarrage(manual = false) { (manual ? manualBarrage : barrage).value.push({ id: ++itemId, text: 'Mizar 弹幕 ' + itemId }); }
function toggleBarrage() { manualPlaying.value = !manualPlaying.value; if (manualPlaying.value) barrageControl.value?.play(); else barrageControl.value?.pause(); }
function unavailable(error: unknown) { result.value = '当前能力不可用：' + ((error as { code?: string }).code || 'SYSTEM_ERROR'); }
watch(() => props.example, () => { cleanup(); result.value = ''; }); watch(() => props.active, value => { if (!value) cleanup(); }); onHide(() => { shown = false; cleanup(); }); onShow(() => { shown = true; }); onUnmounted(() => { alive = false; cleanup(); });
watch(() => [props.example, props.active], releasePreviewFiles);
onHide(releasePreviewFiles);
onUnmounted(releasePreviewFiles);
</script>
<template>
<MzView v-if="active" class="vant-feedback-demo" :class="{ 'vant-feedback-demo--scroll': example === 'pull-refresh' || example === 'list' }">
  <template v-if="example === 'pull-refresh'">
    <MzView class="vant-feedback-demo__refresh-toolbar"><MzText class="vant-feedback-demo__hint">提示样式</MzText><MzView class="vant-feedback-demo__refresh-modes"><MzButton size="small" :variant="!customRefresh ? 'primary' : 'outline'" @tap="customRefresh = false">默认</MzButton><MzButton size="small" :variant="customRefresh ? 'primary' : 'outline'" @tap="customRefresh = true">自定义</MzButton></MzView></MzView>
    <MzPullRefresh v-model="refreshLoading" class="vant-feedback-demo__owner" @refresh="refresh" @unavailable="unavailable">
      <template v-if="customRefresh" #pulling="{ distance }"><MzText class="vant-feedback-demo__hint">轻轻下拉 {{ Math.round(distance || 0) }}px</MzText></template>
      <template v-if="customRefresh" #loading><MzLoading type="dots">加载精选内容</MzLoading></template>
      <MzView class="vant-feedback-demo__refresh-content">
        <MzView class="vant-feedback-demo__refresh-intro"><MzView class="vant-feedback-demo__refresh-intro-copy"><MzText class="vant-feedback-demo__refresh-title">发现生活的小美好</MzText><MzText class="vant-feedback-demo__hint">向下拉动列表，松手更新灵感</MzText></MzView><MzView class="vant-feedback-demo__refresh-count"><MzText class="vant-feedback-demo__refresh-count-value">{{ String(refreshCount).padStart(2, '0') }}</MzText><MzText class="vant-feedback-demo__refresh-count-label">已刷新</MzText></MzView></MzView>
        <MzView v-for="(entry, index) in refreshEntries" :key="entry.title" class="vant-feedback-demo__refresh-entry"><MzView class="vant-feedback-demo__refresh-number"><MzText class="vant-feedback-demo__refresh-number-text">{{ String(index + 1).padStart(2, '0') }}</MzText></MzView><MzView class="vant-feedback-demo__refresh-entry-copy"><MzText class="vant-feedback-demo__list-name">{{ entry.title }}</MzText><MzText class="vant-feedback-demo__refresh-description">{{ entry.description }}</MzText><MzText class="vant-feedback-demo__refresh-tag">{{ entry.tag }}</MzText></MzView></MzView>
        <MzText class="vant-feedback-demo__refresh-footnote">慢慢发现，让灵感继续</MzText>
      </MzView>
    </MzPullRefresh>
  </template>
  <template v-else-if="example === 'list'"><MzView class="vant-feedback-demo__scroll-header"><MzText class="vant-feedback-demo__title">滚动加载 · 本地分页</MzText><MzButton size="small" variant="outline" :disabled="listFinished" @tap="failNext = !failNext">{{ failNext ? '下次模拟失败' : '演示失败重试' }}</MzButton></MzView><MzList v-model="listLoading" v-model:error="listError" :finished="listFinished" :offset="80" class="vant-feedback-demo__owner" @load="load" @unavailable="unavailable"><MzView v-for="item in listItems" :key="item" class="vant-feedback-demo__list-entry"><MzView class="vant-feedback-demo__list-number"><MzText class="vant-feedback-demo__list-number-text">{{ String(item).padStart(2, '0') }}</MzText></MzView><MzView class="vant-feedback-demo__list-copy"><MzText class="vant-feedback-demo__list-name">{{ ['周末灵感清单', '生活里的小美好', '城市漫游手记', '好物收藏夹'][(item - 1) % 4] }}</MzText><MzText class="vant-feedback-demo__hint">第 {{ item }} 条 · 向上滑动继续发现</MzText></MzView><MzTag :tone="item % 3 === 0 ? 'success' : 'neutral'">{{ item % 3 === 0 ? '已收藏' : '精选' }}</MzTag></MzView></MzList></template>
  <template v-else-if="example === 'barrage'"><MzText class="vant-feedback-demo__title">基础弹幕</MzText><MzBarrage v-model="barrage"><MzView class="vant-feedback-demo__video"><MzText class="vant-feedback-demo__video-title">Mizar · 开阳</MzText></MzView></MzBarrage><MzButton size="small" @tap="addBarrage()">发送弹幕</MzButton><MzText class="vant-feedback-demo__title">手动播放 / 暂停</MzText><MzBarrage ref="barrageControl" v-model="manualBarrage" :auto-play="false" :rows="2"><MzView class="vant-feedback-demo__video"><MzText class="vant-feedback-demo__video-title">可暂停的弹幕</MzText></MzView></MzBarrage><MzView class="vant-feedback-demo__row"><MzButton variant="outline" @tap="toggleBarrage">{{ manualPlaying ? '暂停' : '开始' }}</MzButton><MzButton :disabled="!manualPlaying" @tap="addBarrage(true)">发送</MzButton></MzView></template>
  <template v-else-if="example === 'floating-panel'"><MzText class="vant-feedback-demo__title">基础、锚点与自定义内容</MzText><MzView class="vant-feedback-demo__card"><MzView class="vant-feedback-demo__row"><MzButton size="small" @tap="openPanel('basic')">基础面板</MzButton><MzButton size="small" variant="outline" @tap="openPanel('anchors')">自定义锚点</MzButton><MzButton size="small" variant="outline" @tap="openPanel('content')">自定义内容</MzButton></MzView><MzText class="vant-feedback-demo__hint">拖动顶部把手展开，正文可独立滚动。</MzText><MzButton v-if="panel" size="small" variant="text" @tap="panel = false">关闭面板</MzButton></MzView><MzFloatingPanel v-if="panel" v-model:height="panelHeight" :anchors="panelAnchors" :content-draggable="false" @height-change="result = '当前高度 ' + Math.round($event.height) + 'px'" @unavailable="unavailable"><template v-if="panelMode === 'content'" #header><MzView class="vant-feedback-demo__panel-custom-header"><MzText class="vant-feedback-demo__panel-title">发现附近的美好</MzText><MzText class="vant-feedback-demo__hint">向上展开，获取更多灵感</MzText></MzView></template><MzView class="vant-feedback-demo__panel-content"><MzView class="vant-feedback-demo__panel-toolbar"><MzText class="vant-feedback-demo__panel-title">附近的生活灵感</MzText><MzButton size="small" variant="text" @tap="panel = false">关闭</MzButton></MzView><MzView v-for="i in 12" :key="i" class="vant-feedback-demo__list-row"><MzText class="vant-feedback-demo__list-name">{{ ['手冲咖啡与烘焙', '城市漫步与市集', '海边日落与微风'][(i - 1) % 3] }}</MzText><MzText class="vant-feedback-demo__hint">精选地点 {{ i }} · 记录生活的小美好</MzText></MzView></MzView></MzFloatingPanel></template>
  <template v-else-if="example === 'floating-bubble'"><MzText class="vant-feedback-demo__title">拖动与磁吸</MzText><MzView class="vant-feedback-demo__card"><MzView class="vant-feedback-demo__row"><MzButton size="small" @tap="freeBubble = false; bubble = !bubble">默认纵向拖拽</MzButton><MzButton size="small" variant="outline" @tap="freeBubble = true; bubble = true">自由拖拽与磁吸</MzButton></MzView><MzText class="vant-feedback-demo__hint">{{ freeBubble ? '两轴拖拽，松手后吸附到最近的左右边缘。' : '仅沿纵向拖拽；轻触气泡查看反馈。' }}</MzText><MzButton v-if="bubble" size="small" variant="text" @tap="bubble = false">关闭气泡</MzButton></MzView><MzFloatingBubble v-if="bubble" v-model:offset="bubbleOffset" :axis="freeBubble ? 'xy' : 'y'" :magnetic="freeBubble ? 'x' : undefined" @click="result = '点击了浮动气泡'" @offset-change="result = '位置 x=' + Math.round($event.x) + ' y=' + Math.round($event.y)" @unavailable="unavailable" /></template>
  <template v-else-if="example === 'overlay'"><MzText class="vant-feedback-demo__title">遮罩与自定义内容</MzText><MzView class="vant-feedback-demo__card"><MzButton @tap="overlay = true">显示遮罩层</MzButton><MzText class="vant-feedback-demo__hint">轻触遮罩关闭，内容区域保留独立交互。</MzText></MzView><MzOverlay v-model="overlay" @click="overlay = false" @unavailable="unavailable"><MzView class="vant-feedback-demo__overlay-card" :event-through="false"><MzIcon name="star" size="56rpx" /><MzText class="vant-feedback-demo__panel-title">给生活留一点惊喜</MzText><MzText class="vant-feedback-demo__copy">从一杯咖啡、一场漫步开始，发现属于自己的周末灵感。</MzText><MzButton @tap="overlay = false">继续探索</MzButton></MzView></MzOverlay></template>
  <template v-else-if="example === 'share-sheet'"><MzText class="vant-feedback-demo__title">分享选项</MzText><MzView class="vant-feedback-demo__card"><MzView class="vant-feedback-demo__row"><MzButton size="small" @tap="sheetRows = false; sheet = true">基础面板</MzButton><MzButton size="small" variant="outline" @tap="sheetRows = true; sheet = true">多行、描述与禁用</MzButton></MzView><MzText class="vant-feedback-demo__hint">选择渠道，查看交互反馈。</MzText></MzView><MzShareSheet v-model="sheet" :options="options" title="分享给朋友" description="选择分享方式" @select="share" @cancel="result = '取消分享'" @unavailable="unavailable" /></template>
  <template v-else-if="example === 'highlight'"><MzText class="vant-feedback-demo__title">单个关键字</MzText><MzView class="vant-feedback-demo__card"><MzHighlight :source-string="text" keywords="开发者" /></MzView><MzText class="vant-feedback-demo__title">多个关键字 / 忽略大小写</MzText><MzView class="vant-feedback-demo__card"><MzHighlight :source-string="text" :keywords="['Mizar', '统一', '组件']" /><MzHighlight source-string="Mizar / MIZAR / mizar" keywords="mizar" /></MzView></template>
  <template v-else-if="example === 'image-preview'"><MzText class="vant-feedback-demo__title">切换、缩放与保存图片</MzText><MzView class="vant-feedback-demo__card"><MzImage :src="logo" alt="Mizar 品牌标识" class="vant-feedback-demo__preview-thumb" /><MzButton @tap="previewSource = 'brand'; preview = true">预览示例图片</MzButton><MzButton variant="outline" :loading="previewChoosing" @tap="choosePreviewImages">选择手机图片预览</MzButton><MzText class="vant-feedback-demo__hint">横滑切换，双指缩放。在 App 中点击保存，可将当前图片存入系统相册。</MzText></MzView><MzImagePreview v-model="preview" :images="previewSources" :file-ids="previewFileIds" @change="result = '当前第 ' + ($event + 1) + ' 张'" @scale="result = '缩放 ' + $event.scale.toFixed(1) + ' 倍'" @save="result = '第 ' + ($event.index + 1) + ' 张已保存到相册'" @close="releasePreviewFiles" @unavailable="unavailable"><template #index="{ index, total }">图片 {{ index + 1 }} / {{ total }}</template></MzImagePreview></template>
  <template v-else-if="example === 'popover'"><MzText class="vant-feedback-demo__title">浅色 / 深色</MzText><MzView class="vant-feedback-demo__card"><MzPopover v-model="popover" :actions="[{ text: '复制', icon: 'copy' }, { text: '分享', icon: 'share' }, { text: '不可用', disabled: true }]" @select="result = $event.text" @unavailable="unavailable"><template #reference><MzButton>浅色气泡菜单</MzButton></template></MzPopover><MzPopover v-model="darkPopover" theme="dark" placement="top" :actions="[{ text: '收藏' }, { text: '删除', color: '#ff8078' }]" @select="result = $event.text" @unavailable="unavailable"><template #reference><MzButton variant="outline">深色气泡菜单</MzButton></template></MzPopover></MzView></template>
  <template v-else-if="example === 'rolling-text'"><MzText class="vant-feedback-demo__title">数字翻滚</MzText><MzView class="vant-feedback-demo__card"><MzRollingText :start-num="0" :target-num="12345" /><MzRollingText :start-num="12345" :target-num="54321" direction="up" stop-order="rtl" /></MzView><MzText class="vant-feedback-demo__title">文字 / 手动控制</MzText><MzView class="vant-feedback-demo__card"><MzRollingText :text-list="['AAAA', 'BBBB', 'MZUI']" :duration="1" /><MzRollingText ref="rollingControl" :target-num="9527" :auto-start="false" /><MzView class="vant-feedback-demo__row"><MzButton size="small" @tap="rollingControl?.start()">开始</MzButton><MzButton size="small" variant="outline" @tap="rollingControl?.reset()">重置</MzButton></MzView></MzView></template>
  <template v-else-if="example === 'text-ellipsis'"><MzText class="vant-feedback-demo__title">一行省略</MzText><MzView class="vant-feedback-demo__card"><MzTextEllipsis :content="text" @unavailable="unavailable" /></MzView><MzText class="vant-feedback-demo__title">多行 / 展开收起</MzText><MzView class="vant-feedback-demo__card"><MzTextEllipsis :content="text" :rows="3" expand-text="展开全文" collapse-text="收起" @unavailable="unavailable" /></MzView><MzText class="vant-feedback-demo__title">头部与中间省略</MzText><MzView class="vant-feedback-demo__card"><MzTextEllipsis :content="text" position="start" expand-text="展开" collapse-text="收起" @unavailable="unavailable" /><MzTextEllipsis :content="text" position="middle" expand-text="展开" collapse-text="收起" @unavailable="unavailable" /></MzView></template>
  <template v-else-if="example === 'watermark'"><MzText class="vant-feedback-demo__title">文字水印</MzText><MzWatermark content="Mizar · 开阳"><MzView class="vant-feedback-demo__watermark-content"><MzText class="vant-feedback-demo__panel-title">周末灵感手记</MzText><MzText class="vant-feedback-demo__copy">把旅途中的风景，写进值得收藏的篇章。</MzText></MzView></MzWatermark><MzText class="vant-feedback-demo__title">图片、间距与倾斜角度</MzText><MzWatermark :image="logo" :width="90" :height="44" :gap-x="24" :gap-y="28" :rotate="22" :opacity=".25"><MzView class="vant-feedback-demo__watermark-content"><MzText class="vant-feedback-demo__copy">轻量品牌水印</MzText></MzView></MzWatermark><MzButton variant="outline" @tap="fullWatermark = !fullWatermark">{{ fullWatermark ? '关闭全页水印' : '显示全页水印' }}</MzButton><MzWatermark v-if="fullWatermark" :full-page="true" content="Mizar" @unavailable="unavailable" /></template>
  <MzText v-if="result && example !== 'pull-refresh'" class="vant-feedback-demo__result">{{ result }}</MzText>
  <MzText v-if="example === 'pull-refresh' && result.startsWith('当前能力不可用')" class="vant-feedback-demo__result">{{ result }}</MzText>
</MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.vant-feedback-demo { display: flex; flex-direction: column; width: 100%; min-width: 0; padding-top: 0;
  &--scroll { flex: 1; height: 100%; min-height: 0; padding-top: 0; }
  &__title { @include demo.title; margin: 28rpx 0 16rpx; }
  &__card { @include demo.card; gap: 24rpx; }
  &__row { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 16rpx; }
  &__card > &__row { margin-top: 0; }
  &__row > .mz-button { width: auto; flex: 0 1 auto; }
  &__copy { font-size: 26rpx; line-height: 40rpx; color: theme.$color-text; }
  &__hint { @include demo.hint; }
  &__video { height: 280rpx; background-color: #303943; display: flex; justify-content: center; align-items: center; border-radius: 20rpx; }
  &__video-title { color: #ffffff; font-size: 32rpx; line-height: 48rpx; font-weight: 600; }
  &__overlay-card { @include demo.card; width: 560rpx; max-width: 90%; gap: 24rpx; pointer-events: auto; }
  &__preview-thumb { width: 100%; height: 220rpx; }
  &__watermark-content { min-height: 260rpx; padding: 32rpx; box-sizing: border-box; border-radius: 24rpx; background-color: theme.$color-surface; display: flex; flex-direction: column; justify-content: center; gap: 20rpx; }
  &__result { @include demo.hint; color: theme.$color-primary; padding: 20rpx 24rpx; margin-top: 28rpx; border-radius: 20rpx; background-color: theme.$color-primary-soft; }
  &__scroll-header { display: flex; flex-direction: row; align-items: center; justify-content: space-between; padding: 16rpx 32rpx; flex-shrink: 0; }
  &__owner { flex: 1; min-height: 0; }
  &__panel-content { padding: 0 32rpx 24rpx; display: flex; flex-direction: column; }
  &__panel-toolbar { display: flex; flex-direction: row; align-items: center; justify-content: space-between; }
  &__panel-toolbar > .mz-button { width: auto; flex-shrink: 0; }
  &__panel-title { @include demo.title; }
  &__panel-custom-header { display: flex; flex-direction: column; align-items: center; padding: 20rpx 24rpx; gap: 8rpx; }
  &__list-entry { display: flex; flex-direction: row; align-items: center; padding: 28rpx; gap: 20rpx; background-color: theme.$color-surface; border-bottom: 2rpx solid theme.$color-surface-border-soft; }
  &__list-number { width: 68rpx; height: 68rpx; border-radius: 20rpx; background-color: theme.$color-primary-soft; display: flex; align-items: center; justify-content: center; flex-shrink: 0; }
  &__list-number-text { color: theme.$color-primary; font-size: 26rpx; line-height: 40rpx; font-weight: 600; }
  &__list-copy { flex: 1; min-width: 0; display: flex; flex-direction: column; }
  &__list-name { font-size: 28rpx; line-height: 44rpx; color: theme.$color-text; font-weight: 600; }
  &__refresh-toolbar { display: flex; flex-direction: row; align-items: center; justify-content: space-between; padding: 16rpx 32rpx 20rpx; gap: 20rpx; flex-shrink: 0; }
  &__refresh-modes { display: flex; flex-direction: row; gap: 12rpx; }
  &__refresh-modes > .mz-button { width: 124rpx; flex-shrink: 0; }
  &__refresh-content { padding: 12rpx 32rpx 36rpx; display: flex; flex-direction: column; gap: 20rpx; }
  &__refresh-intro { display: flex; flex-direction: row; align-items: center; padding: 24rpx 0 12rpx; gap: 20rpx; }
  &__refresh-intro-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; gap: 8rpx; }
  &__refresh-title { font-size: 34rpx; line-height: 48rpx; font-weight: 600; color: theme.$color-text; }
  &__refresh-count { display: flex; flex-direction: column; align-items: center; justify-content: center; width: 100rpx; height: 104rpx; flex-shrink: 0; border-radius: 24rpx; background-color: theme.$color-primary-soft; }
  &__refresh-count-value { color: theme.$color-primary; font-size: 36rpx; line-height: 46rpx; font-weight: 600; }
  &__refresh-count-label { color: theme.$color-primary; font-size: 20rpx; line-height: 30rpx; }
  &__refresh-entry { display: flex; flex-direction: row; align-items: flex-start; padding: 28rpx; gap: 22rpx; border-radius: 24rpx; background-color: theme.$color-surface; }
  &__refresh-number { display: flex; align-items: center; justify-content: center; flex-shrink: 0; width: 64rpx; height: 64rpx; border-radius: 20rpx; background-color: theme.$color-surface-muted; }
  &__refresh-number-text { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 36rpx; font-weight: 500; }
  &__refresh-entry-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; gap: 8rpx; }
  &__refresh-description { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 38rpx; }
  &__refresh-tag { color: theme.$color-primary; font-size: 22rpx; line-height: 34rpx; margin-top: 4rpx; }
  &__refresh-footnote { color: theme.$color-text-muted; font-size: 22rpx; line-height: 36rpx; text-align: center; padding-top: 8rpx; }
  &__big { font-size: 80rpx; line-height: 120rpx; color: theme.$color-primary; text-align: center; }
  &__list-row { min-height: 100rpx; padding: 20rpx 24rpx; box-sizing: border-box; background-color: theme.$color-surface; border-bottom: 2rpx solid theme.$color-surface-border-soft; display: flex; flex-direction: column; justify-content: center; gap: 6rpx; }
}
</style>
