<script setup lang="ts">
import type { MizarCapabilities, MizarTarget } from '@mizar/core';
import CapabilityIcon from '../CapabilityIcon.vue';
import brandMark from '../../assets/brand/mizar-mark.png';
import { favoritesStorageKey, findCapability } from '../../capability-catalog.ts';
import { readDemoCollection, recentStorageKey } from '../../demo-data.ts';

type MySection = 'favorites' | 'recent' | 'environment';
interface AppInfoSnapshot {
  appId: string;
  environment: string;
  target: MizarTarget;
  capabilities: MizarCapabilities;
}
const props = withDefaults(defineProps<{ active: boolean; initialSection?: MySection; sectionRequest?: number }>(), { initialSection: 'environment', sectionRequest: 0 });
const emit = defineEmits<{ open: [id: string]; section: [id: 'capabilities'] }>();
const section = ref<MySection>(props.initialSection);
const favoriteIds = ref<string[]>([]);
const recentIds = ref<string[]>([]);
const favoriteError = ref('');
const recentError = ref('');
const info = ref<AppInfoSnapshot | null>(null);
const infoError = ref('');
const busy = ref(false);
const clearing = ref(false);
const toolBusy = ref(false);
const notice = ref('');
const noticeError = ref(false);
let alive = true;
const items = computed(() => (section.value === 'favorites' ? favoriteIds.value : recentIds.value).map(findCapability));
const collectionError = computed(() => section.value === 'favorites' ? favoriteError.value : recentError.value);
const platformName = computed(() => {
  if (!info.value) return busy.value ? '读取中…' : '未取得';
  return ({ 'web': 'Lynx Web', 'lynx': 'Lynx App', 'taro': 'Taro 小程序', 'unknown': '未识别' })[info.value.target];
});

function errorMessage(error: unknown): string { return error instanceof Error ? error.message : String(error); }
function settled<T>(promise: Promise<T>): Promise<PromiseSettledResult<T>> {
  return promise.then(value => ({ status: 'fulfilled' as const, value }), reason => ({ status: 'rejected' as const, reason }));
}
function showNotice(message: string, error = false) {
  if (!alive) return;
  notice.value = message;
  noticeError.value = error;
}
async function refresh() {
  if (busy.value || !props.active) return;
  busy.value = true;
  try {
  const results = await Promise.all([
    settled(readDemoCollection(favoritesStorageKey)),
    settled(readDemoCollection(recentStorageKey)),
    settled(mz.callPlugin<AppInfoSnapshot>('app-info', 'getInfo')),
  ]);
  if (!alive) return;
  const [favorites, recent, application] = results;
  if (favorites.status === 'fulfilled') {
    favoriteIds.value = favorites.value;
    favoriteError.value = '';
  } else { favoriteError.value = `收藏读取未完成：${errorMessage(favorites.reason)}`; }
  if (recent.status === 'fulfilled') {
    recentIds.value = recent.value;
    recentError.value = '';
  } else { recentError.value = `浏览记录读取未完成：${errorMessage(recent.reason)}`; }
  if (application.status === 'fulfilled') {
    info.value = application.value;
    infoError.value = '';
  } else {
    info.value = null;
    infoError.value = `环境读取未完成：${errorMessage(application.reason)}`;
  }
  } catch (error) {
    if (alive) infoError.value = '环境读取未完成：' + errorMessage(error);
  } finally { if (alive) busy.value = false; }
}

function selectCollection(next: 'favorites' | 'recent') {
  section.value = section.value === next ? 'environment' : next;
}
async function showSnapshot() {
  if (toolBusy.value || !props.active) return;
  toolBusy.value = true;
  try {
    const snapshot: MizarCapabilities = mz.getCapabilities();
    await mz.showModal({ title: '当前能力快照', content: JSON.stringify(snapshot, null, 2), showCancel: false });
  } catch (error) { if ((error as { code?: string } | null)?.code !== 'CANCELLED') showNotice(`快照未完成：${errorMessage(error)}`, true); }
  finally { if (alive) toolBusy.value = false; }
}
async function clearFavorites() {
  if (clearing.value || busy.value || !props.active) return;
  clearing.value = true;
  try {
    const result = await mz.showModal({ title: '清理演示收藏', content: '只清除当前应用与环境内的演示收藏，保留最近浏览、表单和其他本地数据。是否继续？', showCancel: true }).catch((error: unknown) => {
      if ((error as { code?: string } | null)?.code === 'CANCELLED') return undefined;
      throw error;
    });
    if (!result) return;
    if (!result.confirm) { showNotice('已取消清理，收藏保持不变。'); return; }
    await mz.removeStorage(favoritesStorageKey);
    if (alive) favoriteIds.value = [];
    showNotice('演示收藏已清理，其他数据未改动。');
    await refresh();
  } catch (error) { showNotice(`清理未完成：${errorMessage(error)}`, true); }
  finally { if (alive) clearing.value = false; }
}
async function showAbout() {
  if (toolBusy.value || !props.active) return;
  toolBusy.value = true;
  try {
    await mz.showModal({ title: '关于 Mizar · 开阳', content: '这是 Mizar 基础框架的本地体验项目，共用一份 Vue 业务页面。Lynx 承载 App 与 H5，Taro 承载小程序。当前包含请求、导航、JSON 存储、窗口、弹层和 app-info 插件示例，不包含账号登录、支付或商业后台；原生 SDK 需逐端接入与验证。', showCancel: false });
  } catch (error) { if ((error as { code?: string } | null)?.code !== 'CANCELLED') showNotice(`说明未打开：${errorMessage(error)}`, true); }
  finally { if (alive) toolBusy.value = false; }
}

watch(() => props.active, active => { if (active) void refresh(); }, { immediate: true });
watch(() => props.sectionRequest, () => { section.value = props.initialSection; }, { immediate: true });
onShow(() => { if (props.active) void refresh(); });
onUnmounted(() => { alive = false; });
</script>

<template>
  <MzView class="my-panel">
    <MzText class="my-panel__title">我的</MzText>
    <MzView class="my-panel__identity">
      <MzView class="my-panel__avatar"><MzImage :src="brandMark" mode="aspectFit" alt="Mizar 开阳" class="my-panel__logo" /></MzView>
      <MzView class="my-panel__identity-copy"><MzText class="my-panel__name">Mizar 开发者</MzText><MzText class="my-panel__subtitle">探索组件，收藏灵感</MzText></MzView>
    </MzView>
    <MzView class="my-panel__shortcuts">
      <MzView class="my-panel__shortcut" :class="{ 'my-panel__shortcut--selected': section === 'favorites' }" role="button" aria-label="我的收藏" :aria-pressed="section === 'favorites' ? 'true' : 'false'" :aria-expanded="section === 'favorites' ? 'true' : 'false'" :accessibility-element="true" accessibility-trait="button" :accessibility-label="'我的收藏' + (section === 'favorites' ? '，已展开' : '，已收起')" @tap="selectCollection('favorites')"><MzView class="my-panel__shortcut-icon my-panel__shortcut-icon--amber"><CapabilityIcon name="star" :size="25" /></MzView><MzView class="my-panel__shortcut-copy"><MzText class="my-panel__shortcut-title">我的收藏</MzText><MzText class="my-panel__shortcut-count" :class="{ 'my-panel__shortcut-count--status': favoriteError || busy }">{{ favoriteError ? '读取失败' : busy ? '读取中…' : favoriteIds.length }}</MzText></MzView></MzView>
      <MzView class="my-panel__shortcut-gap" />
      <MzView class="my-panel__shortcut" :class="{ 'my-panel__shortcut--selected': section === 'recent' }" role="button" aria-label="最近浏览" :aria-pressed="section === 'recent' ? 'true' : 'false'" :aria-expanded="section === 'recent' ? 'true' : 'false'" :accessibility-element="true" accessibility-trait="button" :accessibility-label="'最近浏览' + (section === 'recent' ? '，已展开' : '，已收起')" @tap="selectCollection('recent')"><MzView class="my-panel__shortcut-icon my-panel__shortcut-icon--violet"><CapabilityIcon name="history" :size="25" /></MzView><MzView class="my-panel__shortcut-copy"><MzText class="my-panel__shortcut-title">最近浏览</MzText><MzText class="my-panel__shortcut-count" :class="{ 'my-panel__shortcut-count--status': recentError || busy }">{{ recentError ? '读取失败' : busy ? '读取中…' : recentIds.length }}</MzText></MzView></MzView>
    </MzView>

    <MzView v-if="section !== 'environment'" class="my-panel__card">
      <MzView class="my-panel__card-heading"><MzText class="my-panel__section-title">{{ section === 'favorites' ? '我的收藏' : '最近浏览' }}</MzText><MzButton variant="text" class="my-panel__collapse" accessibility-label="收起列表" @tap="section = 'environment'">收起</MzButton></MzView>
      <MzView v-if="collectionError" class="my-panel__error"><MzText class="my-panel__error-text">{{ collectionError }}</MzText></MzView>
      <MzView v-else-if="busy && !items.length" class="my-panel__empty"><MzText class="my-panel__empty-title">正在读取本地记录…</MzText></MzView>
      <MzView v-else-if="!items.length" class="my-panel__empty"><MzText class="my-panel__empty-title">{{ section === 'favorites' ? '还没有收藏' : '还没有浏览记录' }}</MzText><MzText class="my-panel__hint">{{ section === 'favorites' ? '打开任意能力页，点击「收藏」即可加入这里。' : '从首页或能力页打开示例，最近浏览会自动记录。' }}</MzText><MzButton variant="outline" size="small" class="my-panel__browse" accessibility-label="去能力中心" @tap="emit('section', 'capabilities')">去能力中心</MzButton></MzView>
      <MzView v-else class="my-panel__collection"><MzView v-for="(item, index) in items" :key="item.id" class="my-panel__collection-row" :class="{ 'my-panel__collection-row--last': index === items.length - 1 }" role="button" :accessibility-element="true" accessibility-trait="button" :accessibility-label="item.title" @tap="emit('open', item.id)"><MzView class="my-panel__item-icon"><CapabilityIcon :name="item.id" :size="24" /></MzView><MzView class="my-panel__item-copy"><MzText class="my-panel__row-title">{{ item.title }}</MzText><MzText class="my-panel__item-api">{{ item.api }}</MzText></MzView><CapabilityIcon name="chevron" :size="16" /></MzView></MzView>
    </MzView>

    <MzView class="my-panel__card">
      <MzView class="my-panel__card-heading my-panel__card-heading--environment"><MzText class="my-panel__section-title">运行环境</MzText></MzView>
      <MzView class="my-panel__info-row"><MzText class="my-panel__info-label">运行平台</MzText><MzText class="my-panel__info-value">{{ platformName }}</MzText></MzView>
      <MzView class="my-panel__info-row"><MzText class="my-panel__info-label">应用标识</MzText><MzText class="my-panel__info-value">{{ info?.appId ?? (busy ? '读取中…' : '未取得') }}</MzText></MzView>
      <MzView class="my-panel__info-row my-panel__info-row--last"><MzText class="my-panel__info-label">环境</MzText><MzText class="my-panel__info-value">{{ info?.environment ?? (busy ? '读取中…' : '未取得') }}</MzText></MzView>
      <MzView class="my-panel__environment-actions"><MzButton variant="outline" class="my-panel__snapshot" :disabled="toolBusy" accessibility-label="查看能力快照" @tap="showSnapshot">查看能力快照</MzButton><MzView class="my-panel__action-gap" /><MzButton variant="outline" class="my-panel__refresh" :disabled="busy" accessibility-label="刷新运行环境" @tap="refresh">{{ busy ? '读取中…' : '刷新环境' }}</MzButton></MzView>
      <MzView v-if="infoError" class="my-panel__error"><MzText class="my-panel__error-text">{{ infoError }}</MzText></MzView>
      <MzView v-else class="my-panel__environment-note"><CapabilityIcon name="info" :size="16" /><MzText class="my-panel__environment-note-text">查看当前设备可用的框架能力</MzText></MzView>
    </MzView>

    <MzView class="my-panel__card">
      <MzText class="my-panel__section-title my-panel__tools-title">工具与说明</MzText>
      <MzView class="my-panel__tool-row" :class="{ 'my-panel__tool-row--disabled': clearing || busy }" role="button" :aria-disabled="clearing || busy ? 'true' : undefined" :accessibility-element="true" accessibility-trait="button" accessibility-label="清理演示收藏" @tap="clearFavorites"><CapabilityIcon name="trash" :size="24" /><MzText class="my-panel__tool-label">{{ clearing ? '正在处理收藏…' : '清理演示收藏' }}</MzText><CapabilityIcon name="chevron" :size="16" /></MzView>
      <MzView class="my-panel__tool-row my-panel__tool-row--last" :class="{ 'my-panel__tool-row--disabled': toolBusy }" role="button" :accessibility-element="true" accessibility-trait="button" accessibility-label="关于 Mizar" @tap="showAbout"><CapabilityIcon name="info" :size="24" /><MzText class="my-panel__tool-label">关于 Mizar</MzText><CapabilityIcon name="chevron" :size="16" /></MzView>
      <MzView class="my-panel__local-note"><MzText class="my-panel__hint">清理操作仅影响本应用的演示收藏。</MzText></MzView>
      <MzView v-if="notice" class="my-panel__notice" :class="{ 'my-panel__error': noticeError }"><MzText class="my-panel__notice-text" :class="{ 'my-panel__error-text': noticeError }">{{ notice }}</MzText></MzView>
    </MzView>
    <slot name="appearance" />
    <MzView class="my-panel__footer"><MzView class="my-panel__footer-brand"><CapabilityIcon name="sparkle" :size="18" /><MzText class="my-panel__footer-name">Mizar·开阳</MzText></MzView><MzText class="my-panel__footer-note">让更多想法，成为真实的应用。</MzText></MzView>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.my-panel { display: flex; flex-direction: column; width: 100%; min-width: 0; padding: 28rpx 0 12rpx; box-sizing: border-box; }
.my-panel__title { color: theme.$color-text; font-size: 34rpx; line-height: 52rpx; font-weight: 600; text-align: center; }
.my-panel__identity { display: flex; flex-direction: column; align-items: center; padding: 32rpx 16rpx 8rpx; }
.my-panel__avatar { display: flex; align-items: center; justify-content: center; width: 120rpx; height: 120rpx; flex-shrink: 0; border-radius: 36rpx; background-color: #ffffff; box-sizing: border-box; }
.my-panel__logo { width: 84rpx; height: 54rpx; }
.my-panel__identity-copy { display: flex; flex-direction: column; align-items: center; min-width: 0; margin-top: 20rpx; }
.my-panel__name { color: theme.$color-text; font-size: 32rpx; line-height: 48rpx; font-weight: 600; text-align: center; }
.my-panel__subtitle { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 4rpx; text-align: center; }
.my-panel__shortcuts { display: flex; flex-direction: row; margin-top: 32rpx; }
.my-panel__shortcut { display: flex; flex-direction: row; align-items: center; flex: 1; min-width: 0; min-height: 136rpx; padding: 20rpx; box-sizing: border-box; border: 2rpx solid transparent; border-radius: 24rpx; background-color: theme.$color-surface; }
.my-panel__shortcut--selected { border-color: theme.$color-primary; background-color: theme.$color-primary-soft; }
.my-panel__shortcut-icon { display: flex; align-items: center; justify-content: center; width: 84rpx; height: 88rpx; flex-shrink: 0; border-radius: 24rpx; }
.my-panel__shortcut-icon--amber { background-color: #fff7e8; }
.my-panel__shortcut-icon--violet { background-color: #f4efff; }
.my-panel__shortcut-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; margin-left: 20rpx; }
.my-panel__shortcut-title { max-width: 100%; color: theme.$color-text; font-size: 26rpx; line-height: 42rpx; font-weight: 500; }
.my-panel__shortcut-count { max-width: 100%; color: theme.$color-text; font-size: 34rpx; line-height: 48rpx; margin-top: 4rpx; }
.my-panel__shortcut-count--status { color: theme.$color-text-secondary; font-size: 24rpx; }
.my-panel__shortcut-gap { width: 20rpx; flex-shrink: 0; }
.my-panel__card { display: flex; flex-direction: column; min-width: 0; margin-top: 24rpx; padding: 28rpx; border-radius: 24rpx; background-color: theme.$color-surface; box-sizing: border-box; }
.my-panel__card-heading { display: flex; flex-direction: row; align-items: center; justify-content: space-between; min-height: 68rpx; margin-bottom: 12rpx; }
.my-panel__card-heading--environment { padding-bottom: 16rpx; margin-bottom: 0; }
.my-panel__section-title { color: theme.$color-text; font-size: 30rpx; line-height: 44rpx; font-weight: 600; }
.my-panel__environment-actions { display: flex; flex-direction: row; margin-top: 16rpx; }
.my-panel__snapshot.mz-button, .my-panel__refresh.mz-button { flex: 1; width: 0; min-width: 0; min-height: 88rpx; padding: 16rpx 10rpx; font-size: 26rpx; line-height: 44rpx; }
.my-panel__snapshot .mz-button__label, .my-panel__refresh .mz-button__label { max-width: 100%; font-size: 26rpx; line-height: 44rpx; text-align: center; }
.my-panel__refresh.mz-button { color: theme.$color-text-secondary; border-color: theme.$color-border; }
.my-panel__refresh .mz-button__label { color: theme.$color-text-secondary; }
.my-panel__action-gap { width: 20rpx; flex-shrink: 0; }
.my-panel__collapse.mz-button { width: 120rpx; min-height: 88rpx; padding: 16rpx; flex-shrink: 0; font-size: 26rpx; line-height: 40rpx; }
.my-panel__collapse .mz-button__label { font-size: 26rpx; line-height: 40rpx; }
.my-panel__info-row { display: flex; flex-direction: row; align-items: flex-start; min-height: 80rpx; padding: 16rpx 0; box-sizing: border-box; }
.my-panel__info-row--last { border-bottom: 0; }
.my-panel__info-label { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; width: 144rpx; margin-right: 16rpx; flex-shrink: 0; }
.my-panel__info-value { flex: 1; min-width: 0; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; text-align: right; word-break: break-all; }
.my-panel__environment-note { display: flex; flex-direction: row; align-items: center; margin-top: 24rpx; }
.my-panel__environment-note-text { flex: 1; min-width: 0; margin-left: 14rpx; color: theme.$color-text-secondary; font-size: 22rpx; line-height: 36rpx; }
.my-panel__tools-title { padding-bottom: 16rpx; }
.my-panel__tool-row { display: flex; flex-direction: row; align-items: center; min-height: 96rpx; padding: 20rpx 0; box-sizing: border-box; }
.my-panel__tool-row--last { border-bottom: 0; }
.my-panel__tool-row--disabled { opacity: .5; }
.my-panel__tool-label { flex: 1; min-width: 0; color: theme.$color-text; font-size: 26rpx; line-height: 44rpx; margin-left: 20rpx; }
.my-panel__local-note { display: flex; flex-direction: column; margin-top: 12rpx; }
.my-panel__hint { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.my-panel__collection { display: flex; flex-direction: column; }
.my-panel__collection-row { display: flex; flex-direction: row; align-items: center; min-height: 128rpx; padding: 20rpx 0; box-sizing: border-box; }
.my-panel__collection-row--last { border-bottom: 0; }
.my-panel__item-icon { display: flex; align-items: center; justify-content: center; width: 80rpx; height: 80rpx; border-radius: 24rpx; background-color: theme.$color-primary-soft; margin-right: 20rpx; flex-shrink: 0; }
.my-panel__item-copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.my-panel__row-title { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 600; }
.my-panel__item-api { max-width: 100%; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; word-break: break-all; }
.my-panel__empty { display: flex; flex-direction: column; padding: 28rpx 0 16rpx; }
.my-panel__empty-title { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; margin-bottom: 12rpx; }
.my-panel__browse.mz-button { width: 272rpx; max-width: 100%; margin-top: 28rpx; font-size: 26rpx; line-height: 40rpx; }
.my-panel__notice { display: flex; flex-direction: column; padding: 20rpx 24rpx; margin-top: 24rpx; border-radius: 20rpx; background-color: theme.$color-success-soft; }
.my-panel__notice-text { max-width: 100%; color: theme.$color-success; font-size: 24rpx; line-height: 40rpx; word-break: break-all; }
.my-panel__error { display: flex; flex-direction: column; padding: 20rpx 24rpx; margin-top: 20rpx; border-radius: 20rpx; background-color: theme.$color-primary-soft; }
.my-panel__error-text { max-width: 100%; color: theme.$color-danger; font-size: 24rpx; line-height: 40rpx; word-break: break-all; }
.my-panel__footer { display: flex; flex-direction: column; align-items: center; padding: 44rpx 0 0; }
.my-panel__footer-brand { display: flex; flex-direction: row; align-items: center; }
.my-panel__footer-name { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 44rpx; font-weight: 500; margin-left: 12rpx; }
.my-panel__footer-note { color: theme.$color-text-muted; font-size: 22rpx; line-height: 36rpx; margin-top: 8rpx; }
</style>
