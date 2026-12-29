<script setup lang="ts">
import type { ManagedMedia, PermissionName, RequestLoadingState, NetworkInfo, LocationInfo, TaskHandle } from '@mizar/core';
import CapabilityIcon from '../components/CapabilityIcon.vue';
import { runCalculationDemo } from '../calculation-demo.js';
import FileTransferPanel from '../components/demo/FileTransferPanel.vue';
import DocumentPickerPanel from '../components/demo/DocumentPickerPanel.vue';
import ImageProcessingPanel from '../components/demo/ImageProcessingPanel.vue';
import ImageActionsPanel from '../components/demo/ImageActionsPanel.vue';
import ImageCompositionPanel from '../components/demo/ImageCompositionPanel.vue';
import CameraPreviewPanel from '../components/demo/CameraPreviewPanel.vue';
import CommonMediaPanel from '../components/demo/CommonMediaPanel.vue';
import SvgaPanel from '../components/demo/SvgaPanel.vue';
import MapPanel from '../components/demo/MapPanel.vue';
import StorageAdvancedPanel from '../components/demo/StorageAdvancedPanel.vue';
import DatabaseMigrationPanel from '../components/demo/DatabaseMigrationPanel.vue';
import AccessibilityPanel from '../components/demo/AccessibilityPanel.vue';
import CryptoPanel from '../components/demo/CryptoPanel.vue';
import SecureStoragePanel from '../components/demo/SecureStoragePanel.vue';
import UpdatePanel from '../components/demo/UpdatePanel.vue';
import SandboxFilesPanel from '../components/demo/SandboxFilesPanel.vue';
import ManagedDocumentsPanel from '../components/demo/ManagedDocumentsPanel.vue';
import LaunchScreenPanel from '../components/demo/LaunchScreenPanel.vue';
import SystemActionsPanel from '../components/demo/SystemActionsPanel.vue';
import BaseCapabilitiesPanel from '../components/demo/BaseCapabilitiesPanel.vue';
import SocketPanel from '../components/demo/SocketPanel.vue';
import SystemPreferencesPanel from '../components/demo/SystemPreferencesPanel.vue';
import PageNavigationControlsPanel from '../components/demo/PageNavigationControlsPanel.vue';
import WindowControlsPanel from '../components/demo/WindowControlsPanel.vue';
import FoundationClosurePanel from '../components/demo/FoundationClosurePanel.vue';
import ViewportCapturePanel from '../components/demo/ViewportCapturePanel.vue';
import CanvasContextPanel from '../components/demo/CanvasContextPanel.vue';
import MapContextPanel from '../components/demo/MapContextPanel.vue';
import WifiPanel from '../components/demo/WifiPanel.vue';
import WebViewContextPanel from '../components/demo/WebViewContextPanel.vue';
import EditorContextPanel from '../components/demo/EditorContextPanel.vue';
import ImageCachePanel from '../components/demo/ImageCachePanel.vue';
import DiagnosticsPanel from '../components/demo/DiagnosticsPanel.vue';
import ImageWorkbenchPanel from '../components/demo/ImageWorkbenchPanel.vue';
import PerformanceContextPanel from '../components/demo/PerformanceContextPanel.vue';
import DemoResult from '../components/demo/DemoResult.vue';
import DemoPageActions from '../components/demo/DemoPageActions.vue';
import StorageColorPanel from '../components/demo/StorageColorPanel.vue';
import { getExperienceSections, mediaAlbumExperiences, resolveExperienceSection, resolveMediaAlbumExperience } from '../experience-sections.ts';
import type { MediaAlbumExperience } from '../experience-sections.ts';
import { favoritesStorageKey, findCapability } from '../capabilities.ts';
import { readDemoCollection } from '../demo-data.ts';
import { canCopyDetailResult, copyDetailResult, describeDetailError, serializeDetailResult } from '../detail-result.ts';
import type { DetailRunState } from '../detail-result.ts';
declare const __MIZAR_DEMO_API__: string;
const exampleId = ref('request');
const example = computed(() => findCapability(exampleId.value));
const activeDemo = ref('main');
const mediaExperience = ref<MediaAlbumExperience>('selection');
const demoItems = computed(() => getExperienceSections(example.value.id));
const demoLabel = computed(() => demoItems.value.find(item => item.id === activeDemo.value)?.label ?? example.value.title);
const showsDemo = (id: string) => activeDemo.value === id;
const pageTitle = computed(() => demoItems.value.length ? demoLabel.value : example.value.id === 'request' ? '网络请求' : example.value.title);
const heading = computed(() => example.value.id === 'request' ? '发起请求，看到真实结果。' : example.value.heading);
const summary = computed(() => example.value.id === 'request' ? '发送一次示例请求，看看服务返回了什么。不会访问你的业务账号。' : example.value.summary);
const panelOnly = computed(() => ['drawing', 'performance', 'webview', 'editor', 'tools', 'system', 'haptics', 'accessibility', 'animation', 'updates'].includes(example.value.id));
const ownActions = computed(() => panelOnly.value || ['storage', 'location'].includes(example.value.id) || demoItems.value.length > 0 && !['info', 'status', 'watch'].includes(activeDemo.value));
const primaryAction = computed(() => ownActions.value ? '返回功能目录' : example.value.action);
const explanationOpen = ref(false);
const result = ref<unknown>(null);
const resultSource = ref('primary');
const panelResults = ref<Record<string, { value: unknown }>>({});
function showPanelResult(key: string, value: unknown, failed = false) {
  result.value = value;
  resultSource.value = key;
  runState.value = failed ? 'error' : 'success';
  panelResults.value = { ...panelResults.value, [key]: { value } };
}
function resetImageResult() {
  const { image, ...rest } = panelResults.value;
  panelResults.value = rest;
  if (resultSource.value === 'image') { result.value = null; runState.value = 'ready'; }
}
const serializedResult = computed(() => serializeDetailResult(result.value));
const copyBusy = ref(false);
const copyFeedback = ref<{ success: boolean; message: string } | null>(null);
let copyRevision = 0;
const busy = ref(false);
const runState = ref<DetailRunState>('ready');
const hasJsonResult = computed(() => canCopyDetailResult({ state: runState.value, text: serializedResult.value.text }));
const runStateLabel = computed(() => ({ ready: '待运行', running: '运行中', success: '已返回', error: '未完成' })[runState.value]);
const favorite = ref(false);
const favoriteBusy = ref(false);
const page = usePageContext();
const pageScope = usePageScope();
const keyboard = useKeyboardInset();
const selectedPermission = ref<PermissionName>('camera');
const permissionItems: { name: PermissionName; label: string }[] = [{ name: 'camera', label: '相机' }, { name: 'microphone', label: '麦克风' }, { name: 'photos', label: '相册' }, { name: 'location', label: '位置' }, { name: 'notifications', label: '通知' }];
const clipboardText = ref('你好，Mizar 开阳');
const keyboardText = ref('');
const media = ref<ManagedMedia[]>([]);
const networkListening = ref(false);
const networkStarting = ref(false);
const networkEvents = ref(0);
const networkSnapshot = ref<NetworkInfo | null>(null);
let networkRevision = 0;
let stopNetworkSubscription: (() => void) | undefined;
const locationStarting = ref(false);
const locationListening = ref(false);
const locationGetting = ref(false);
const locationSnapshot = ref<LocationInfo | null>(null);
let locationRevision = 0;
let locationGetTask: TaskHandle<LocationInfo> | undefined;
let locationStartTask: TaskHandle<() => void> | undefined;
let stopLocationSubscription: (() => void) | undefined;
let retired = false;
const requestLoading = ref<RequestLoadingState>({ pending: 0, loading: false, slow: false });
// This anonymous local fixture has no login state. Real apps must include account/session revision.
const requests = mz.createRequestClient({
  getScope: () => `demo-anonymous:${__MIZAR_DEMO_API__}`,
  onLoadingChange: (_owner, state) => { if (!retired) requestLoading.value = state; },
});
const tasks = mz.createTaskQueue({ concurrency: 2, maxPending: 8 });
// An OS/native capture UI can cover the Lynx page without leaving this route.
// Keep its separate owner through hide; unload/dispose still cancels everything.
// Real app background teardown is enforced by the capture backend itself.
const captureOwner = `${page.key}:capture`;
onUnload(() => { retired = true; copyRevision += 1; stopNetwork(); stopLocation(); requests.dispose(); tasks.dispose(); void releaseMedia().catch(() => {}); });
onHide(() => { copyRevision += 1; copyFeedback.value = null; stopNetwork(); stopLocation(); requests.releaseOwner(page.key); tasks.releaseOwner(page.key); });
function stopLocation() {
  locationRevision += 1;
  locationGetTask?.cancel(); locationGetTask = undefined;
  locationStartTask?.cancel(); locationStartTask = undefined;
  stopLocationSubscription?.(); stopLocationSubscription = undefined;
  if (locationGetting.value) { busy.value = false; if (runState.value === 'running') runState.value = 'ready'; }
  locationGetting.value = false;
  locationStarting.value = false; locationListening.value = false;
}
async function getCurrentLocation() {
  if (busy.value || locationStarting.value || locationListening.value || retired || !page.visible) return;
  const revision = ++locationRevision;
  locationGetting.value = true; busy.value = true; locationSnapshot.value = null;
  copyRevision += 1; copyFeedback.value = null; resultSource.value = 'primary'; runState.value = 'running';
  try {
    locationGetTask = tasks.submit(context => mz.getLocation({ timeout: 15000, signal: context.signal }), { owner: page.key });
    const value = await locationGetTask.result;
    if (retired || !page.visible || revision !== locationRevision) return;
    locationSnapshot.value = value; result.value = value; runState.value = 'success';
  } catch (error) {
    if (!retired && page.visible && revision === locationRevision) { result.value = describeDetailError(error); runState.value = 'error'; }
  } finally {
    if (revision === locationRevision) { locationGetTask = undefined; locationGetting.value = false; busy.value = false; }
  }
}
async function startLocation() {
  if (busy.value || locationStarting.value || locationListening.value || retired || !page.visible) return;
  const revision = ++locationRevision;
  locationStarting.value = true; locationSnapshot.value = null;
  runState.value = 'ready'; result.value = null;
  const fail = (error: unknown) => {
    if (retired || !page.visible || revision !== locationRevision) return;
    result.value = describeDetailError(error); resultSource.value = 'primary'; runState.value = 'error';
    stopLocation();
  };
  try {
    locationStartTask = tasks.submit(async context => {
      const stop = await mz.watchLocation(info => {
        if (!retired && page.visible && revision === locationRevision) locationSnapshot.value = info;
      }, { timeout: 15000, signal: context.signal, onError: fail });
      if (context.cancelled || retired || !page.visible || revision !== locationRevision) stop();
      context.throwIfCancelled();
      return stop;
    }, { owner: page.key });
    const stop = await locationStartTask.result;
    if (retired || !page.visible || revision !== locationRevision) { stop(); return; }
    locationStartTask = undefined;
    stopLocationSubscription = stop; locationListening.value = true;
  } catch (error) { fail(error); }
  finally { if (revision === locationRevision) locationStarting.value = false; }
}
async function runQueue() {
  const work = [2, 3, 4].map(value => tasks.submit(context => {
    context.throwIfCancelled();
    return { input: value, square: value * value };
  }, { owner: page.key }));
  const results = await Promise.all(work.map(task => task.result));
  return { backend: 'javascript', results, note: '本地 JS 并发队列；不是原生后台线程，也没有发送请求。' };
}
function stopNetwork() {
  networkRevision += 1;
  stopNetworkSubscription?.(); stopNetworkSubscription = undefined;
  networkListening.value = false; networkStarting.value = false;
}
async function startNetwork() {
  if (networkStarting.value || networkListening.value || retired || !page.visible) return;
  const revision = ++networkRevision;
  networkStarting.value = true; networkEvents.value = 0; networkSnapshot.value = null;
  try {
    const stop = await mz.onNetworkStatusChange(info => {
      if (retired || !page.visible || revision !== networkRevision) return;
      networkEvents.value += 1; networkSnapshot.value = info;
    });
    if (retired || !page.visible || revision !== networkRevision) { stop(); return; }
    stopNetworkSubscription = stop; networkListening.value = true;
  } catch (error) {
    if (!retired && page.visible && revision === networkRevision) {
      result.value = describeDetailError(error); resultSource.value = 'primary'; runState.value = 'error';
    }
  } finally { if (revision === networkRevision) networkStarting.value = false; }
}
async function releaseMedia() {
  const ids = media.value.map(file => file.id);
  if (ids.length) { await mz.releaseMedia({ ids }); media.value = media.value.filter(file => !ids.includes(file.id)); }
}
async function chooseMedia(mediaType: ('image' | 'video')[] = ['image'], camera = false) {
  const selection = await tasks.submit(context => mz.chooseMedia({ count: camera ? 1 : 3, mediaType, sourceType: [camera ? 'camera' : 'album'], signal: context.signal }), { owner: captureOwner }).result;
  if (retired) { await mz.releaseMedia({ ids: selection.files.map(file => file.id) }); return { cancelled: true }; }
  try { await releaseMedia(); }
  catch (error) { await mz.releaseMedia({ ids: selection.files.map(file => file.id) }).catch(() => {}); throw error; }
  if (retired) { await mz.releaseMedia({ ids: selection.files.map(file => file.id) }); return { cancelled: true }; }
  media.value = selection.files;
  return { files: selection.files, note: '文件只在本地，尚未上传；离开本页释放临时资源。' };
}
async function showDemoModal(options: Parameters<typeof mz.showModal>[0]) {
  try { return await mz.showModal(options); }
  catch (error) { if ((error as { code?: string } | null)?.code === 'CANCELLED') return { dismissed: true }; throw error; }
}
async function runOperation(operation: () => Promise<unknown>) {
  if (busy.value || retired) return;
  copyRevision += 1; copyFeedback.value = null; resultSource.value = 'primary';
  busy.value = true; runState.value = 'running';
  try { const value = await operation(); if (!retired) { result.value = value; runState.value = 'success'; } }
  catch (error) {
    if (!retired) { result.value = describeDetailError(error); runState.value = 'error'; }
  } finally { if (!retired) busy.value = false; }
}
async function copyJson() {
  if (copyBusy.value || busy.value || retired || !page.visible || !hasJsonResult.value) return;
  const revision = copyRevision;
  const source = { state: runState.value, text: serializedResult.value.text };
  copyBusy.value = true; copyFeedback.value = null;
  const outcome = await copyDetailResult(source, mz, () => !retired && page.visible && revision === copyRevision);
  if (retired) return;
  copyBusy.value = false;
  if (outcome.status === 'ignored') return;
  copyFeedback.value = outcome.status === 'copied'
    ? { success: true, message: '完整 JSON 已复制。' }
    : { success: false, message: outcome.message };
}
async function previewSelected() {
  const urls = media.value.filter(file => file.type === 'image').map(file => file.path);
  if (!urls.length) return { note: '请先选择图片，视频不在图片预览内。' };
  await mz.previewImage({ urls }); return { preview: 'opened' };
}
onLoad(query => {
  exampleId.value = findCapability(query.id).id;
  const requested = query.demo ?? query.section;
  activeDemo.value = resolveExperienceSection(exampleId.value, requested);
  if (exampleId.value === 'media') mediaExperience.value = resolveMediaAlbumExperience(requested, query.mode);
  void readDemoCollection(favoritesStorageKey).then(values => { if (!retired) favorite.value = values.includes(exampleId.value); }).catch(() => {});
});
watch(mediaExperience, () => {
  resetImageResult(); result.value = null; resultSource.value = 'primary'; runState.value = 'ready';
  copyRevision += 1; copyFeedback.value = null;
});
async function feedback(error: unknown) { await mz.showToast({ title: error instanceof Error ? error.message : '操作未完成' }); }
async function back() {
  const current = pageScope.capture();
  try { await mz.navigateBack({ delta: 1 }); } catch (error) { if (current()) await feedback(error); }
}
async function openDirectory() {
  if (!page.visible || retired || busy.value) return;
  const current = pageScope.capture();
  if (demoItems.value.length < 2) return back();
  try {
    const pages = mz.getCurrentPages(), previous = pages[pages.length - 2];
    if (previous?.path === '/pages/feature-list' && previous.query.id === example.value.id) await mz.navigateBack({ delta: 1 });
    else await mz.redirectTo({ url: '/pages/feature-list?id=' + encodeURIComponent(example.value.id), sourceKey: page.key });
  } catch (error) { if (current()) await feedback(error); }
}
async function runExample() {
  if (ownActions.value) return openDirectory();
  if (example.value.id === 'transfer') return runOperation(async () => { const operations = mz.getCapabilities().operations; return { downloadFile: operations.downloadFile, uploadFile: operations.uploadFile, releaseFiles: operations.releaseFiles }; });
  if (example.value.id === 'device') return runOperation(() => mz.getSystemInfo());
  if (example.value.id === 'network') return runOperation(() => mz.getNetworkType());
  if (example.value.id === 'permission') return runOperation(() => mz.getAppAuthorizeSetting());
  if (example.value.id === 'media') return runOperation(() => chooseMedia());
  if (example.value.id === 'scan') return runOperation(() => tasks.submit(context => mz.scanCode({ signal: context.signal }), { owner: captureOwner }).result);
  if (example.value.id === 'clipboard') return runOperation(() => mz.getClipboardData());
  if (example.value.id === 'keyboard') return runOperation(() => mz.getKeyboardInfo());
  return runOperation(async () => {
    if (example.value.id === 'request') {
      const current = pageScope.capture();
      const response = await requests.request({ url: __MIZAR_DEMO_API__, timeout: 10000, effect: 'read', owner: page.key, cacheTtl: 10000, dedupe: true, retries: 1 });
      if (current()) await showDemoModal({ title: '请求完成', content: `已收到示例响应，HTTP ${response.statusCode}。`, showCancel: false });
      return response.data;
    }
    if (example.value.id === 'window') return mz.getWindowInfo();
    if (example.value.id === 'storage') return { favorites: await mz.getStorage<string[]>(favoritesStorageKey) ?? [] };
    if (example.value.id === 'navigation') return { path: page.path, query: page.query, pages: mz.getCurrentPages() };
    if (example.value.id === 'plugin') return mz.callPlugin('app-info', 'getInfo');
    return showDemoModal({ title: '这是一个确认弹窗', content: '试试确认或取消，看看页面返回的结果有什么不同。' });
  });
}
async function toggleFavorite() {
  if (favoriteBusy.value) return;
  const current = pageScope.capture();
  favoriteBusy.value = true;
  try {
    const values = await readDemoCollection(favoritesStorageKey);
    const next = values.includes(example.value.id) ? values.filter(value => value !== example.value.id) : [...values, example.value.id];
    await mz.setStorage(favoritesStorageKey, next);
    favorite.value = next.includes(example.value.id);
    if (current()) await mz.showToast({ title: favorite.value ? '已收藏' : '已取消收藏' });
  } catch (error) { if (current()) await feedback(error); }
  finally { favoriteBusy.value = false; }
}
</script>

<template>
  <MzPage>
    <MzView class="detail-viewport" :style="keyboard.style.value">
    <MzNavbar navigation :title="pageTitle" title-class="detail-nav__title" :safe-area="false" class="detail-nav"><template #back><MzView class="detail-back" role="button" aria-label="返回" :accessibility-element="true" accessibility-trait="button" accessibility-label="返回" @tap="back"><CapabilityIcon name="back" :size="22" /></MzView></template></MzNavbar>
    <MzScroll class="detail-scroll">
      <MzView class="detail-scroll-content">
      <MzView class="detail-content">
        <StorageColorPanel v-if="example.id === 'storage' && showsDemo('color')" />
        <MzView v-if="!demoItems.length && !panelOnly" class="detail-intro">
          <MzView class="detail-intro__icon"><CapabilityIcon :name="example.id" :size="28" /></MzView>
          <MzView class="detail-intro__copy"><MzText class="detail-api">这页可以做什么</MzText><MzText class="detail-heading">{{ heading }}</MzText><MzText class="detail-summary">{{ summary }}</MzText></MzView>
        </MzView>
        <MzView v-if="!demoItems.length && !panelOnly" class="detail-interface"><MzText class="detail-interface__label">{{ panelOnly ? '从下面选一个动作，按提示看看效果。' : '点击底部“' + example.action + '”开始，也可以试试下面的其他操作。' }}</MzText></MzView>
        <MzView v-if="example.id === 'location' && showsDemo('current')" class="detail-tools detail-location">
          <MzText class="detail-heading">获取你的当前位置</MzText>
          <MzText class="detail-summary">获取系统坐标和定位精度，无需地图 Key。位置仅在本页显示。</MzText>
          <MzView class="detail-action-row"><MzButton :disabled="busy" :loading="locationGetting" @tap="getCurrentLocation">获取当前位置</MzButton><MzButton variant="outline" :disabled="!locationGetting" @tap="stopLocation">取消定位</MzButton></MzView>
          <MzText class="detail-tools__label" role="status" aria-live="polite">{{ locationGetting ? '正在获取位置，可随时取消' : locationSnapshot ? '已获取当前位置，可再次定位' : '点击获取当前位置开始定位' }}</MzText>
          <MzText class="detail-location-hint">其他定位功能可返回功能目录选择。</MzText>
        </MzView>
        <MzView v-if="example.id === 'location' && showsDemo('watch')" class="detail-tools detail-location">
          <MzText class="detail-heading">持续定位</MzText>
          <MzText class="detail-summary">仅在前台监听位置，离页自动停止；返回后需重新开启。</MzText>
          <MzView class="detail-action-row"><MzButton :disabled="busy || locationStarting || locationListening" :loading="locationStarting" @tap="startLocation">监听前台位置</MzButton><MzButton variant="outline" :disabled="!locationStarting && !locationListening" @tap="stopLocation">停止监听</MzButton></MzView>
          <MzText class="detail-tools__label" role="status">{{ locationListening ? '正在监听前台位置' : locationStarting ? '等待首次定位，可随时停止' : '位置监听未启动' }}</MzText>
          <DemoResult v-if="locationSnapshot" class="detail-location-live-result" :value="locationSnapshot" title="最新位置" summary="系统返回的当前位置" />
        </MzView>
        <MzView v-if="runState !== 'ready' && resultSource === 'primary'" class="detail-results" :class="{ 'detail-location-result': example.id === 'location' }">
          <MzView v-if="example.id !== 'location'" class="detail-result-card__header"><MzText class="detail-section-title">运行结果</MzText><MzView class="detail-status" :class="'detail-status--' + runState" role="status" aria-live="polite"><MzView class="detail-status__dot" :class="'detail-status__dot--' + runState" /><MzText class="detail-status__text" :class="'detail-status__text--' + runState">{{ runStateLabel }}</MzText></MzView></MzView>
          <MzView class="detail-response" :class="{ 'detail-response--placeholder': busy }" :data-state="runState">
            <MzLoadingState v-if="busy" :title="requestLoading.slow ? '仍在加载，请稍候' : '正在等待结果'" />
            <DemoResult v-else :value="result" :title="example.id === 'location' && runState === 'success' ? '定位结果' : undefined" :summary="example.id === 'location' && runState === 'success' ? '系统返回的当前位置' : undefined"><template #details><MzButton v-if="hasJsonResult" class="detail-copy-json" variant="outline" size="small" :disabled="copyBusy" :loading="copyBusy" aria-label="复制完整 JSON" accessibility-label="复制完整 JSON" @tap="copyJson">复制完整数据</MzButton><MzText v-if="copyFeedback" class="detail-copy-feedback" :class="{ 'detail-copy-feedback--error': !copyFeedback.success }" role="status" aria-live="polite">{{ copyFeedback.message }}</MzText></template></DemoResult>
          </MzView>
        </MzView>
        <MzView v-if="example.id === 'permission'" class="detail-tools">
          <MzText class="detail-tools__label">选择权限</MzText>
          <MzView class="detail-tools__row"><MzButton v-for="item in permissionItems" :key="item.name" size="small" class="detail-permission-choice" :variant="selectedPermission === item.name ? 'primary' : 'outline'" :accessibility-label="item.label + (selectedPermission === item.name ? '，已选中' : '')" @tap="selectedPermission = item.name">{{ item.label }}</MzButton></MzView>
          <MzView class="detail-action-row"><MzButton :disabled="busy" @tap="runOperation(() => mz.checkPermission({ name: selectedPermission }))">查询权限</MzButton>
          <MzButton variant="outline" :disabled="busy" @tap="runOperation(() => mz.requestPermission({ name: selectedPermission }))">申请权限</MzButton></MzView>
          <MzButton variant="text" :disabled="busy" @tap="runOperation(() => mz.openAppSettings())">打开应用授权设置</MzButton>
        </MzView>
        <MzView v-if="example.id === 'device' && showsDemo('info')" class="detail-tools"><MzView class="detail-action-row"><MzButton variant="outline" :disabled="busy" @tap="runOperation(() => mz.getAppBaseInfo())">应用信息</MzButton><MzButton variant="text" :disabled="busy" @tap="runOperation(async () => mz.getCapabilities())">支持的功能</MzButton></MzView></MzView>
        <PageNavigationControlsPanel v-if="example.id === 'window' && showsDemo('navigation')" :title="pageTitle" />
        <WindowControlsPanel v-if="example.id === 'window' && showsDemo('controls')" />
        <MzView v-if="example.id === 'system' && showsDemo('actions')" class="detail-operation-group"><SystemActionsPanel :disabled="busy" @busy="busy = $event; runState = $event ? 'running' : runState === 'running' ? 'ready' : runState" @result="showPanelResult('system', $event)" @failure="showPanelResult('system', describeDetailError($event), true)" @focus="keyboard.onFocus" @blur="keyboard.onBlur" /><DemoResult v-if="panelResults.system" :value="panelResults.system.value" /></MzView>
        <CommonMediaPanel v-if="example.id === 'system' && (showsDemo('share') || showsDemo('notification'))" :key="activeDemo" :mode="showsDemo('share') ? 'share' : 'notification'" />
        <CommonMediaPanel v-if="example.id === 'media' && (showsDemo('audio') || showsDemo('video'))" :key="activeDemo" :mode="showsDemo('audio') ? 'audio' : 'video'" />
        <CommonMediaPanel v-if="example.id === 'transfer' && showsDemo('preview')" key="document-preview" mode="document" />
        <MzView v-if="['haptics', 'overlay', 'storage', 'plugin'].includes(example.id) && (!demoItems.length || showsDemo('base'))" class="detail-operation-group"><BaseCapabilitiesPanel :kind="example.id === 'haptics' ? 'device' : example.id === 'overlay' ? 'interaction' : example.id === 'storage' ? 'storage' : 'logging'" :disabled="busy" @busy="busy = $event; runState = $event ? 'running' : runState === 'running' ? 'ready' : runState" @result="showPanelResult('base', $event)" @failure="showPanelResult('base', describeDetailError($event), true)" /></MzView>
        <SocketPanel v-if="example.id === 'network' && showsDemo('socket')" />
        <SystemPreferencesPanel v-if="example.id === 'device' && showsDemo('preferences')" />
        <FoundationClosurePanel v-if="example.id === 'tools' && showsDemo('foundation')" />
        <CanvasContextPanel v-if="example.id === 'drawing' && showsDemo('canvas')" :preview-on-mount="true" :disabled="busy" />
        <ImageWorkbenchPanel v-if="example.id === 'drawing' && showsDemo('workbench')" :disabled="busy" />
        <ViewportCapturePanel v-if="example.id === 'drawing' && showsDemo('capture')" :disabled="busy" />
        <ImageCachePanel v-if="example.id === 'drawing' && showsDemo('cache')" />
        <DiagnosticsPanel v-if="example.id === 'performance' && showsDemo('diagnostics')" :disabled="busy" />
        <PerformanceContextPanel v-if="example.id === 'performance' && showsDemo('performance')" />
        <MzView v-if="example.id === 'accessibility'" class="detail-operation-group"><AccessibilityPanel @result="showPanelResult('accessibility', $event)" @failure="showPanelResult('accessibility', describeDetailError($event), true)" /><DemoResult v-if="panelResults.accessibility" :value="panelResults.accessibility.value" /></MzView>
        <MzView v-if="example.id === 'tools' && showsDemo('crypto')" class="detail-operation-group"><CryptoPanel @result="showPanelResult('crypto', $event)" @failure="showPanelResult('crypto', describeDetailError($event), true)" /><DemoResult v-if="panelResults.crypto" :value="panelResults.crypto.value" /></MzView>
        <MzView v-if="example.id === 'tools' && showsDemo('queue')" class="detail-tools"><MzText class="detail-tools__label">同时算三个数字的平方。只使用本地示例数据，不联网。</MzText><MzButton variant="outline" :disabled="busy" @tap="runOperation(runQueue)">计算示例数据</MzButton><MzButton variant="text" :disabled="busy" @tap="runOperation(async () => tasks.getStats())">查看任务状态</MzButton>
          <MzText class="detail-tools__label">用 128 笔金额和 512 个模拟轨迹点核对计算结果，分别显示 Rust 或 JS。不读取定位。</MzText>
          <MzButton variant="outline" :disabled="busy" @tap="runOperation(() => runCalculationDemo(mz))">校验批量计算</MzButton>
        </MzView>
        <MzView v-if="example.id === 'animation'" class="detail-operation-group"><SvgaPanel @result="showPanelResult('animation', $event)" @failure="showPanelResult('animation', describeDetailError($event), true)" /><DemoResult v-if="panelResults.animation" :value="panelResults.animation.value" /></MzView>
        <MzView v-if="example.id === 'updates'" class="detail-operation-group"><UpdatePanel @result="showPanelResult('updates', $event)" @failure="showPanelResult('updates', describeDetailError($event), true)" /><DemoResult v-if="panelResults.updates" :value="panelResults.updates.value" /></MzView>
        <MzView v-if="example.id === 'location' && showsDemo('map')" class="detail-operation-group"><MapPanel @result="showPanelResult('map', $event)" @failure="showPanelResult('map', describeDetailError($event), true)" /><DemoResult v-if="panelResults.map" :value="panelResults.map.value" /></MzView>
        <MapContextPanel v-if="example.id === 'location' && showsDemo('mapContext')" />
        <WifiPanel v-if="example.id === 'network' && showsDemo('wifi')" />
        <WebViewContextPanel v-if="example.id === 'webview'" />
        <EditorContextPanel v-if="example.id === 'editor'" />
        <MzView v-if="example.id === 'storage' && showsDemo('advanced')" class="detail-operation-group"><StorageAdvancedPanel @result="showPanelResult('storage', $event)" @failure="showPanelResult('storage', describeDetailError($event), true)" @focus="keyboard.onFocus" @blur="keyboard.onBlur" /></MzView>
        <MzView v-if="example.id === 'storage' && showsDemo('database')" class="detail-operation-group"><DatabaseMigrationPanel @result="showPanelResult('database', $event)" @failure="showPanelResult('database', describeDetailError($event), true)" /><DemoResult v-if="panelResults.database" :value="panelResults.database.value" /></MzView>
        <MzView v-if="example.id === 'storage' && showsDemo('secure')" class="detail-operation-group"><SecureStoragePanel @result="showPanelResult('secure', $event)" @failure="showPanelResult('secure', describeDetailError($event), true)" /><DemoResult v-if="panelResults.secure" :value="panelResults.secure.value" /></MzView>
        <MzView v-if="example.id === 'transfer' && showsDemo('transfer')" class="detail-operation-group"><FileTransferPanel @result="showPanelResult('transfer', $event)" @failure="showPanelResult('transfer', describeDetailError($event), true)" /><DemoResult v-if="panelResults.transfer" :value="panelResults.transfer.value" /></MzView>
        <DocumentPickerPanel v-if="example.id === 'transfer' && showsDemo('document')" :disabled="busy" @result="showPanelResult('document', $event)" @failure="showPanelResult('document', describeDetailError($event), true)" />
        <SandboxFilesPanel v-if="example.id === 'storage' && showsDemo('sandbox')" :disabled="busy" @result="showPanelResult('sandbox', $event)" @focus="keyboard.onFocus" @blur="keyboard.onBlur" />
        <ManagedDocumentsPanel v-if="example.id === 'storage' && showsDemo('documents')" :disabled="busy" />
        <MzView v-if="example.id === 'network' && showsDemo('watch')" class="detail-tools">
          <MzText class="detail-tools__label">看看网络状态什么时候变化。离开本页会停止，不会切换网络。</MzText>
          <MzView class="detail-action-row"><MzButton :disabled="networkStarting || networkListening" :loading="networkStarting" @tap="startNetwork">开始监听网络</MzButton>
          <MzButton variant="text" :disabled="!networkStarting && !networkListening" @tap="stopNetwork">停止监听</MzButton></MzView>
          <MzText class="detail-tools__label" role="status">{{ networkListening ? '监听中' : networkStarting ? '正在订阅' : '未监听' }} · 已接收 {{ networkEvents }} 次</MzText>
          <DemoResult v-if="networkSnapshot" :value="networkSnapshot" />
          <MzText class="detail-tools__label">首次返回连接快照，后续只通知状态变化。不会修改设备网络开关，也不代表业务服务可达。</MzText>
        </MzView>
        <MzView v-if="example.id === 'media'" class="detail-tools"><MzView v-if="showsDemo('album')" class="detail-operation-group">
          <MzTabs v-model="mediaExperience" :items="mediaAlbumExperiences" variant="segment" :swipeable="false" :disabled="busy" label="相册与拍摄体验" class="detail-media-tabs" />
          <MzView v-if="mediaExperience === 'selection'" class="detail-media-selection">
          <MzView class="detail-media-source"><MzView class="detail-media-source__icon"><CapabilityIcon name="media" :size="44" /></MzView><MzText class="detail-media-source__title">从相册挑一张，或拍点新鲜的</MzText><MzButton class="detail-media-source__choose" :disabled="busy" @tap="runOperation(() => chooseMedia(['image', 'video']))">选择图片或视频</MzButton></MzView>
          <MzView class="detail-action-row detail-action-row--center"><MzButton variant="outline" :disabled="busy" @tap="runOperation(() => chooseMedia(['image'], true))">拍照片</MzButton>
          <MzButton variant="outline" :disabled="busy" @tap="runOperation(() => chooseMedia(['video'], true))">录视频</MzButton></MzView>
          <MzText class="detail-tools__label">点击后才开启相机；录像默认最多10秒，平台处理相机与麦克风访问。文件只保留本地，不上传；不是嵌入式相机。</MzText>
          <MzView class="detail-tools__row"><MzImage v-for="file in media.filter(value => value.type === 'image')" :key="file.id" :src="file.path" mode="aspectFill" class="detail-thumbnail" /></MzView>
          <MzView v-if="media.length" class="detail-action-row"><MzButton variant="outline" :disabled="busy || !media.length" @tap="runOperation(previewSelected)">预览图片</MzButton><MzButton variant="text" :disabled="busy || !media.length" @tap="runOperation(releaseMedia)">清除所选</MzButton></MzView>
          <MzView class="detail-action-row"><MzButton variant="text" :disabled="busy" @tap="runOperation(async () => mz.getCaptureCapabilities())">查看相机支持</MzButton></MzView>
          </MzView>
          <ImageProcessingPanel v-if="mediaExperience === 'image'" @result="showPanelResult('image', $event)" @failure="showPanelResult('image', describeDetailError($event), true)" @reset="resetImageResult" @focus="keyboard.onFocus" @blur="keyboard.onBlur" />
          </MzView><MzView v-if="showsDemo('camera')" class="detail-operation-group"><CameraPreviewPanel @result="showPanelResult('camera', $event)" @failure="showPanelResult('camera', describeDetailError($event), true)" /><DemoResult v-if="panelResults.camera" :value="panelResults.camera.value" /></MzView>
          <MzView v-if="showsDemo('imageActions')" class="detail-operation-group"><ImageActionsPanel :disabled="busy" @result="showPanelResult('imageActions', $event)" /><DemoResult v-if="panelResults.imageActions" :value="panelResults.imageActions.value" /></MzView>
          <MzView v-if="showsDemo('composition')" class="detail-operation-group"><ImageCompositionPanel :disabled="busy" @result="showPanelResult('composition', $event)" /><DemoResult v-if="panelResults.composition" :value="panelResults.composition.value" /></MzView>
        </MzView>
        <MzView v-if="example.id === 'scan'" class="detail-tools"><MzText class="detail-tools__label">二维码可能包含不可信链接。此页面只显示文本，不会自动跳转或执行。</MzText></MzView>
        <MzView v-if="example.id === 'overlay' && showsDemo('launchScreen')" class="detail-operation-group"><LaunchScreenPanel @result="showPanelResult('launchScreen', $event)" @failure="showPanelResult('launchScreen', describeDetailError($event), true)" /><DemoResult v-if="panelResults.launchScreen" :value="panelResults.launchScreen.value" /></MzView>
        <MzView v-if="example.id === 'clipboard'" class="detail-tools"><MzInput v-model="clipboardText" placeholder="输入要复制的文字" @focus="keyboard.onFocus" @blur="keyboard.onBlur" /><MzView class="detail-action-row"><MzButton :disabled="busy" @tap="runOperation(() => mz.setClipboardData({ data: clipboardText }))">复制文字</MzButton><MzButton variant="text" :disabled="busy" @tap="runOperation(() => mz.getClipboardTypes())">查看内容类型</MzButton></MzView></MzView>
        <MzView v-if="example.id === 'keyboard'" class="detail-tools"><MzTextarea v-model="keyboardText" placeholder="点击这里调起键盘" @focus="keyboard.onFocus" @blur="keyboard.onBlur" /><MzButton variant="outline" @tap="runOperation(() => mz.hideKeyboard())">隐藏键盘</MzButton></MzView>
        <MzView class="detail-about">
          <MzView class="detail-about__toggle" role="button" :aria-expanded="explanationOpen ? 'true' : 'false'" :aria-label="explanationOpen ? '收起开发说明' : '展开开发说明'" :accessibility-element="true" accessibility-trait="button" :accessibility-label="explanationOpen ? '收起开发说明' : '展开开发说明'" @tap="explanationOpen = !explanationOpen"><MzText class="detail-about__title">开发说明</MzText><MzView class="detail-about__chevron" :class="{ 'detail-about__chevron--open': explanationOpen }"><CapabilityIcon name="chevron" :size="17" /></MzView></MzView>
          <MzView v-if="explanationOpen" class="detail-about__details"><MzText class="detail-api">{{ example.api }}</MzText><MzText class="detail-about__description">{{ example.description }}</MzText></MzView>
        </MzView>
      </MzView>
      </MzView>
    </MzScroll>
    <MzView class="detail-actions">
      <MzView class="detail-actions__inner">
        <DemoPageActions :primary-label="primaryAction" :directory="ownActions" :busy="busy" :favorite="favorite" :favorite-busy="favoriteBusy" @primary="runExample" @favorite="toggleFavorite" />
      </MzView>
    </MzView>
    </MzView>
  </MzPage>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.detail-viewport { display: flex; flex-direction: column; flex: 1; min-height: 0; width: 100%; box-sizing: border-box; }
.detail-nav { display: flex; flex-direction: column; align-items: center; height: 108rpx; flex-shrink: 0; background-color: theme.$color-background; border-bottom: 0; }
.detail-nav .mz-navbar__row { width: 100%; max-width: 1720rpx; min-height: 108rpx; height: 108rpx; padding: 0 32rpx; box-sizing: border-box; }
.detail-nav .mz-navbar__side { width: 80rpx; height: 88rpx; }
.detail-nav .mz-navbar__center { flex-direction: row; justify-content: center; padding: 0; }
.detail-nav .mz-navbar__title { font-size: 36rpx; line-height: 56rpx; }
.detail-nav__inner { display: flex; flex-direction: row; align-items: center; justify-content: space-between; width: 100%; max-width: 1720rpx; height: 108rpx; padding: 0 32rpx; box-sizing: border-box; }
.detail-nav__title { color: theme.$color-text; font-size: 36rpx; line-height: 56rpx; font-weight: 600; }
.detail-back { display: flex; align-items: center; justify-content: center; width: 80rpx; height: 88rpx; flex-shrink: 0; }
.detail-scroll { flex: 1; }
.detail-scroll-content { display: flex; flex-direction: column; align-items: center; width: 100%; }
.detail-content { display: flex; flex-direction: column; width: 100%; max-width: 1720rpx; align-self: center; padding: 40rpx 32rpx 56rpx; box-sizing: border-box; }
.detail-content .mz-button { min-height: 88rpx; border-radius: 999rpx; font-size: 28rpx; line-height: 44rpx; }
.detail-content .mz-button__label { font-size: 28rpx; line-height: 44rpx; }
.detail-intro { display: flex; flex-direction: row; align-items: flex-start; }
.detail-intro__icon { display: flex; justify-content: center; align-items: center; width: 88rpx; height: 88rpx; border-radius: 24rpx; background-color: theme.$color-primary-soft; flex-shrink: 0; margin-right: 28rpx; }
.detail-intro__copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.detail-api { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.detail-heading { color: theme.$color-text; font-size: 38rpx; line-height: 56rpx; font-weight: 700; margin-top: 8rpx; }
.detail-summary { margin-top: 12rpx; color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; }
.detail-interface { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; margin-top: 44rpx; padding: 18rpx 24rpx; box-sizing: border-box; border-radius: 20rpx; background-color: theme.$color-surface-muted; }
.detail-interface__method { display: flex; justify-content: center; align-items: center; flex-shrink: 0; min-width: 84rpx; height: 52rpx; padding: 0 16rpx; box-sizing: border-box; border-radius: 16rpx; background-color: theme.$color-primary-soft; }
.detail-interface__method-label { color: theme.$color-primary; font-size: 24rpx; line-height: 36rpx; font-weight: 600; }
.detail-interface__label { flex: 1; min-width: 0; margin-left: 20rpx; color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; }
.detail-tools { display: flex; flex-direction: column; margin-top: 36rpx; }
.detail-tools__label { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; margin-bottom: 16rpx; }
.detail-tools > .mz-button { margin-top: 20rpx; width: auto; max-width: 100%; align-self: flex-start; padding: 20rpx 32rpx; }
.detail-action-row { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin: 24rpx 0; }
.detail-action-row > .mz-button { width: auto; min-width: 192rpx; max-width: 100%; padding: 20rpx 32rpx; }
.detail-action-row--center { justify-content: center; }
.detail-media-source { display: flex; flex-direction: column; align-items: center; padding: 44rpx 32rpx; border-radius: 36rpx; background-color: #fff7f5; }
.detail-media-selection { display: flex; flex-direction: column; min-width: 0; }
.detail-media-tabs { margin-bottom: 24rpx; }
.detail-media-source__icon { display: flex; justify-content: center; align-items: center; width: 144rpx; height: 144rpx; border-radius: 44rpx; background-color: theme.$color-surface; }
.detail-media-source__title { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; margin-top: 24rpx; }
.detail-media-source__choose.mz-button { width: 352rpx; margin-top: 36rpx; }
.detail-tools__row { display: flex; flex-direction: row; flex-wrap: wrap; }
.detail-permission-choice.mz-button { width: 160rpx; flex-shrink: 0; margin-right: 16rpx; margin-bottom: 16rpx; padding: 16rpx; min-height: 88rpx; border-radius: 999rpx; }
.detail-thumbnail { width: 152rpx; height: 152rpx; margin: 24rpx 16rpx 0 0; border-radius: 16rpx; }
.detail-results { display: flex; flex-direction: column; margin-top: 44rpx; }
.detail-result-card__header { display: flex; flex-direction: row; align-items: center; justify-content: space-between; margin-bottom: 24rpx; }
.detail-section-title { color: theme.$color-text; font-size: 36rpx; line-height: 56rpx; font-weight: 700; }
.detail-status { display: flex; flex-direction: row; align-items: center; flex-shrink: 0; }
.detail-status__dot { width: 12rpx; height: 12rpx; border-radius: 6rpx; background-color: theme.$color-text-muted; margin-right: 12rpx; }
.detail-status__dot--running { background-color: theme.$color-primary; }
.detail-status__dot--success { background-color: theme.$color-success; }
.detail-status__dot--error { background-color: theme.$color-danger; }
.detail-status__text { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.detail-status__text--running { color: theme.$color-primary; }
.detail-status__text--success { color: theme.$color-success; }
.detail-status__text--error { color: theme.$color-danger; }
.detail-response-tools { display: flex; flex-direction: row; align-items: center; margin-bottom: 20rpx; }
.detail-response-meta { flex: 1; min-width: 0; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; }
.detail-copy-json.mz-button { width: 224rpx; flex-shrink: 0; min-height: 88rpx; padding: 18rpx 16rpx; border-radius: 999rpx; margin-left: 8rpx; }
.detail-result-expand.mz-button { width: 112rpx; flex-shrink: 0; min-height: 88rpx; padding: 18rpx 8rpx; }
.detail-copy-feedback { color: theme.$color-success; font-size: 24rpx; line-height: 40rpx; margin-bottom: 20rpx; }
.detail-copy-feedback--error { color: theme.$color-danger; }
.detail-response { display: flex; flex-direction: column; width: 100%; padding: 0; box-sizing: border-box; }
.detail-response .demo-result { margin-top: 0; }
.detail-operation-group,.detail-about__details { display: flex; flex-direction: column; min-width: 0; }
.detail-location.detail-tools { margin-top: 0; }
.detail-location .detail-heading { margin-top: 0; font-size: 34rpx; line-height: 48rpx; }
.detail-location .detail-summary { margin-top: 16rpx; font-size: 24rpx; line-height: 40rpx; }
.detail-location .detail-action-row { margin-top: 28rpx; margin-bottom: 24rpx; gap: 20rpx; }
.detail-location .detail-action-row > .mz-button { min-width: 0; padding: 18rpx 28rpx; min-height: 88rpx; }
.detail-location .detail-tools__label { margin-bottom: 0; font-size: 24rpx; line-height: 40rpx; }
.detail-location-hint { margin-top: 20rpx; color: theme.$color-text-muted; font-size: 22rpx; line-height: 36rpx; }
.detail-location-result.detail-results { margin-top: 32rpx; }
.detail-location-result .demo-result__summary { margin-top: 8rpx; }
.detail-location-result .demo-result__row { gap: 20rpx; }
.detail-location-result .demo-result__value { min-width: 0; flex-shrink: 1; }
.detail-response--placeholder { justify-content: center; align-items: center; }
.detail-response__empty { display: flex; flex-direction: column; align-items: center; padding: 32rpx 0; }
.detail-response__icon { display: flex; align-items: center; justify-content: center; margin-bottom: 32rpx; opacity: .4; }
.detail-response__empty-title { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 48rpx; font-weight: 500; }
.detail-response__empty-description { color: theme.$color-text-muted; font-size: 24rpx; line-height: 40rpx; margin-top: 8rpx; }
.detail-response__text { color: theme.$color-text; font-size: 24rpx; line-height: 42rpx; font-family: monospace; white-space: pre-wrap; word-break: break-all; }
.detail-result-hint { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 20rpx; }
.detail-result-hint--error { color: theme.$color-danger; }
.detail-result-truncated { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: 16rpx; }
.detail-about { display: flex; flex-direction: column; margin-top: 32rpx; padding: 12rpx 28rpx 24rpx; border-radius: 28rpx; background-color: theme.$color-surface; }
.detail-about__toggle { display: flex; flex-direction: row; align-items: center; justify-content: space-between; min-height: 80rpx; }
.detail-about__title { color: theme.$color-text; font-size: 30rpx; line-height: 48rpx; font-weight: 600; }
.detail-about__chevron { display: flex; align-items: center; justify-content: center; width: 48rpx; height: 48rpx; transform: rotate(90deg); }
.detail-about__chevron--open { transform: rotate(-90deg); }
.detail-about__text { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 42rpx; }
.detail-about__description { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 46rpx; margin-top: 20rpx; }
.detail-actions { display: flex; flex-direction: column; align-items: center; flex-shrink: 0; background-color: theme.$color-surface; }
.detail-actions__inner { display: flex; flex-direction: column; width: 100%; max-width: 1720rpx; padding: 20rpx 32rpx; box-sizing: border-box; }
</style>
