<script setup lang="ts">
import { MizarError } from '@mizar/core';
import type { ManagedFile, TaskHandle, TransferProgress, ResumableUploadContext, ResumableUploadCapabilities, SystemBackgroundDownloadCapabilities } from '@mizar/core';
declare const __MIZAR_DEMO_API__: string;
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
const fixtureBase = __MIZAR_DEMO_API__.replace(/\/api\/capability(?:\?.*)?$/, '/api/transfer');
const enabled = mz.getCapabilities().environment === 'development' && fixtureBase !== __MIZAR_DEMO_API__;
const file = ref<ManagedFile | null>(null);
const busy = ref(false);
const verificationNote = ref('');
let verifying = false, releaseAfterVerification = false;
function supportsVerification() {
  const { fileProcessing, operations } = mz.getCapabilities();
  return fileProcessing?.hashManagedFile === true && fileProcessing.transformManagedFile === true && operations.releaseFiles === true;
}
const canVerify = computed(() => !!file.value && supportsVerification());
const detailsOpen = ref(false);
const progress = ref<TransferProgress | null>(null);
const progressText = computed(() => progress.value ? `${progress.value.loaded} / ${progress.value.total ?? '?'} 字节` : '尚无传输进度');
const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
const owned = new Set<string>();
let releasing: Promise<void> | undefined;
let active: TaskHandle<unknown> | undefined;
let revision = 0; let retired = false;
let uploadContext: ResumableUploadContext | undefined, pausedOnce = false;
const uploadPaused = ref(false);
const uploadCapabilities = ref<ResumableUploadCapabilities | null>(null);
const systemBackgroundCapabilities = ref<SystemBackgroundDownloadCapabilities | null>(null);
const systemBackgroundUnavailable = ref(false);
function uploadLimit(bytes: number) { return bytes >= 1048576 ? `${bytes / 1048576} MiB` : bytes >= 1024 ? `${bytes / 1024} KiB` : `${bytes} 字节`; }
const uploadCapabilityNote = computed(() => {
  const capabilities = uploadCapabilities.value;
  if (!capabilities) return '查看本设备是否支持暂停后继续上传，以及文件大小限制。';
  const source = capabilities.source === 'owned-disk-snapshot' ? '受管磁盘快照' : '有界内存快照';
  const digest = capabilities.nativeStreamingHash ? '原生流式 SHA256' : '内存 SHA256';
  return `${capabilities.create ? '支持暂停后继续上传' : '本设备暂不支持暂停后继续上传'}。单文件上限 ${uploadLimit(capabilities.maxBytes)}，每次分块上限 ${uploadLimit(capabilities.maxChunkBytes)}。实现方式：${source}，${digest}。`;
});
const systemBackgroundNote = computed(() => {
  const capabilities = systemBackgroundCapabilities.value;
  if (!capabilities) return systemBackgroundUnavailable.value ? '暂未查到可用的系统后台下载支持，没有开始下载。' : '仅查看设备支持情况，不会开始下载。';
  const source = capabilities.source === 'ios-urlsession-background' ? 'iOS 系统后台会话' : 'Harmony 系统下载服务';
  const redirects = capabilities.redirects === 'os-follow' ? 'OS 自动跟随重定向' : '禁止重定向';
  return `${source}：${capabilities.start ? '支持主动开始下载' : '目前无法开始下载'}，系统会保存下载请求。完成后的文件上限 ${uploadLimit(capabilities.maxBytes)}，最多同时 ${capabilities.maxTasks} 个任务；${redirects}。离开页面后可查询，但应用进程被结束后不保证能取回文件。`;
});
async function releaseOwned(ids: string[]) {
  if (!ids.length || (verifying && queue.getStats().disposed)) return;
  while (releasing) await releasing;
  const pending = ids.filter(id => owned.has(id));
  if (!pending.length) return;
  releasing = mz.releaseFiles({ ids: pending });
  try { await releasing; }
  finally { releasing = undefined; }
  for (const id of pending) owned.delete(id);
  if (file.value && pending.includes(file.value.id)) { file.value = null; verificationNote.value = ''; }
}
async function release() {
  uploadContext?.close(); uploadContext = undefined; uploadPaused.value = false;
  await releaseOwned([...owned]);
}
function cancel() {
  revision++;
  if (verifying) { verificationNote.value = '已取消校验，正在清理临时文件…'; return; }
  active?.cancel(); active = undefined; uploadContext?.close(); uploadContext = undefined; uploadPaused.value = false; busy.value = false;
}
function cleanup() {
  cancel();
  if (verifying) { releaseAfterVerification = true; return; }
  void release().catch(() => { /* Adapter retains failed releases for a later cleanup attempt. */ });
  if (retired) queue.dispose();
}
onHide(cleanup);
function retire() { retired = true; cleanup(); }
onUnload(retire);
onUnmounted(retire);
async function verifyDownload() {
  const source = file.value;
  if (retired || busy.value || releasing || !enabled || !source || !supportsVerification()) return;
  const version = ++revision;
  const current = () => !retired && version === revision && !queue.getStats().disposed;
  // Native file jobs have no abort signal. Hold the borrowed source and busy lock
  // until the last in-flight call returns, even after cancellation or navigation.
  verifying = true; busy.value = true; verificationNote.value = '正在压缩、解压并校验…';
  const temporary: string[] = [];
  try {
    const original = await mz.hashManagedFile({ fileId: source.id });
    if (!current()) return;
    let compressedBytes: number;
    try {
      const compressed = await mz.transformManagedFile({ operation: 'gzip', fileIds: [source.id], maxBytes: 131072 });
      owned.add(compressed.id); temporary.push(compressed.id);
      if (!current()) return;
      compressedBytes = compressed.size;
      const restored = await mz.transformManagedFile({ operation: 'gunzip', fileIds: [compressed.id], maxBytes: 65536 });
      owned.add(restored.id); temporary.push(restored.id);
      if (!current()) return;
      const checked = await mz.hashManagedFile({ fileId: restored.id });
      if (!current()) return;
      if (source.size !== original.size || restored.size !== original.size || checked.size !== original.size ||
          original.sha256 !== checked.sha256 || original.crc32 !== checked.crc32) {
        throw new MizarError('MEDIA_ERROR', '解压后文件与原文件不一致', { operation: 'verifyDownload' });
      }
    } finally {
      await releaseOwned(temporary);
    }
    if (!current()) return;
    verificationNote.value = `校验通过：${source.size} 字节，压缩后 ${compressedBytes} 字节，解压后大小、SHA-256 和 CRC32 均一致。`;
    emit('result', { operation: 'verifyDownload', ...original, compressedBytes, verified: true });
  } catch (error) {
    if (current()) { verificationNote.value = '校验未完成，原文件已保留。'; emit('failure', error); }
  } finally {
    if (!current()) verificationNote.value = '';
    if (releaseAfterVerification) await release().catch(() => { /* Failed releases stay owned for the next cleanup. */ });
    releaseAfterVerification = false;
    verifying = false; busy.value = false;
    if (retired) queue.dispose();
  }
}
async function run(upload: boolean) {
  if (retired || busy.value || !enabled || (upload && !file.value)) return;
  const version = ++revision; busy.value = true; progress.value = null;
  try {
    active = queue.submit(async context => {
      const options = { timeout: 15000, signal: context.signal, allowInsecureLocalhost: true,
        onProgress: (value: TransferProgress) => { if (!retired && version === revision) progress.value = value; } };
      if (upload) return mz.uploadFile({ ...options, url: fixtureBase + '/upload', fileId: file.value!.id });
      await release(); context.throwIfCancelled();
      const result = await mz.downloadFile({ ...options, url: fixtureBase + '/download', maxBytes: 65536 });
      owned.add(result.file.id);
      if (retired || context.cancelled || version !== revision) { await release(); context.throwIfCancelled(); return result; }
      if (result.statusCode < 200 || result.statusCode >= 300) { await release(); return result; }
      file.value = result.file; return result;
    });
    const result = await active.result;
    if (!retired && version === revision) emit('result', result);
  } catch (error) { if (!retired && version === revision) emit('failure', error); }
  finally { if (version === revision) { busy.value = false; active = undefined; } }
}
async function releaseFromButton() {
  if (retired || busy.value || !file.value) return;
  const version = ++revision; busy.value = true;
  try { await release(); if (!retired && version === revision) emit('result', { released: true }); }
  catch (error) { if (!retired && version === revision) emit('failure', error); }
  finally { if (version === revision) busy.value = false; }
}
async function readCheckpoints() {
  if (retired || busy.value) return;
  const version = ++revision; busy.value = true;
  try {
    active = queue.submit(context => mz.getDownloadCheckpointCapabilities({ timeout: 5000, signal: context.signal }));
    const capabilities = await active.result;
    if (!retired && version === revision) emit('result', { operation: 'getDownloadCheckpointCapabilities', capabilities });
  } catch (error) { if (!retired && version === revision) emit('failure', error); }
  finally { if (version === revision) { busy.value = false; active = undefined; } }
}
async function readBackgroundCapabilities() {
  if (retired || busy.value) return;
  const version = ++revision; busy.value = true;
  try {
    active = queue.submit(() => mz.getBackgroundDownloadCapabilities());
    const capabilities = await active.result;
    if (!retired && version === revision) emit('result', { operation: 'getBackgroundDownloadCapabilities', capabilities });
  } catch (error) { if (!retired && version === revision) emit('failure', error); }
  finally { if (version === revision) { busy.value = false; active = undefined; } }
}
async function readSystemBackgroundCapabilities() {
  if (retired || busy.value) return;
  const version = ++revision; busy.value = true;
  try {
    const query = queue.submit(() => mz.getSystemBackgroundDownloadCapabilities());
    active = query;
    const capabilities = await query.result;
    if (!retired && version === revision) { systemBackgroundCapabilities.value = capabilities; systemBackgroundUnavailable.value = false; emit('result', { operation: 'getSystemBackgroundDownloadCapabilities', capabilities }); }
  } catch (error) { if (!retired && version === revision) { systemBackgroundCapabilities.value = null; systemBackgroundUnavailable.value = true; emit('failure', error); } }
  finally { if (version === revision) { busy.value = false; active = undefined; } }
}
function readUploadCapabilities() { try { const capabilities = mz.getResumableUploadCapabilities(); uploadCapabilities.value = capabilities; emit('result', capabilities); } catch (error) { uploadCapabilities.value = null; emit('failure', error); } }
async function runResumable(resume: boolean) {
  if (retired || busy.value || !enabled || !file.value || (resume && !uploadContext)) return;
  const version = ++revision; busy.value = true;
  try {
    if (!resume) {
      uploadContext?.close(); pausedOnce = false; uploadPaused.value = false;
      const created = await mz.createResumableUpload({ url: fixtureBase + '/resumable', fileId: file.value.id, bindingId: 'demo:upload:' + Date.now().toString(36), chunkBytes: 16, timeout: 15000, allowInsecureLocalhost: true,
        onProgress(value) { if (retired || uploadContext !== created) return; progress.value = value; if (value.loaded === 16 && !pausedOnce) { pausedOnce = true; created.pause(); } },
      });
      if (retired || version !== revision) { created.close(); return; }
      uploadContext = created;
    }
    const task = uploadContext!;
    try { const result = await (resume ? task.resume() : task.start()); if (!retired && version === revision) { uploadPaused.value = false; emit('result', result); task.close(); uploadContext = undefined; } }
    catch (error) { if (!retired && version === revision && task.getState().state === 'paused') { uploadPaused.value = true; emit('result', { operation: 'resumableUpload', state: task.getState(), note: '已上传第一块，继续时会先确认服务已收到的进度' }); } else throw error; }
  } catch (error) { if (!retired && version === revision) emit('failure', error); }
  finally { if (version === revision) busy.value = false; }
}
</script>
<template>
  <MzView class="file-transfer-panel">
    <MzText class="file-transfer-panel__title">文件下载与上传</MzText>
    <MzText class="file-transfer-panel__note">先下载一份示例文本，再将它传回服务。不会选择或上传您的个人文件。</MzText>
    <MzText v-if="!enabled" class="file-transfer-panel__note">此体验需要开发版和本机示例服务；正式版不会连接本地服务。</MzText>
    <MzView class="file-transfer-panel__actions">
      <MzButton :disabled="busy || !enabled" @tap="run(false)">下载示例文件</MzButton>
      <MzButton variant="outline" :disabled="busy || !enabled || !file" @tap="run(true)">上传示例文件</MzButton>
    </MzView>
    <MzProgress v-if="progress?.progress != null" :percentage="progress.progress" />
    <MzText class="file-transfer-panel__note" role="status">{{ progressText }}</MzText>
    <MzText v-if="file" class="file-transfer-panel__note">已下载示例文件：{{ file.size }} 字节</MzText>
    <MzView v-if="file">
      <MzView class="file-transfer-panel__actions">
        <MzButton variant="outline" :disabled="busy || !canVerify" @tap="verifyDownload">压缩并校验示例文件</MzButton>
      </MzView>
      <MzText class="file-transfer-panel__note" role="status">{{ verificationNote || (canVerify ? '在本机压缩、解压并比对摘要，保留原文件，不上传。' : '当前环境不支持校验，请使用已启用文件处理的 App 基座。') }}</MzText>
    </MzView>
    <MzText class="file-transfer-panel__section">暂停后继续</MzText>
    <MzText class="file-transfer-panel__note">分块上传会在第一个 16 字节传完后暂停。继续时会向服务确认进度，不会自动重试上传。</MzText>
    <MzView class="file-transfer-panel__actions file-transfer-panel__tools">
      <MzButton variant="text" :disabled="busy || !enabled || !file || uploadPaused" @tap="runResumable(false)">开始分块上传</MzButton>
      <MzButton variant="text" :disabled="busy || !enabled || !uploadPaused" @tap="runResumable(true)">继续上传</MzButton>
    </MzView>
    <MzText class="file-transfer-panel__note">清理只删除本次下载的临时副本，不会删除其他文件。</MzText>
    <MzView class="file-transfer-panel__actions">
      <MzButton variant="text" :disabled="!busy" @tap="cancel">取消传输</MzButton>
      <MzButton variant="text" :disabled="busy || !file" @tap="releaseFromButton">清理示例文件</MzButton>
    </MzView>
    <MzButton class="file-transfer-panel__details-toggle" variant="text" :disabled="false" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起支持情况与说明' : '查看支持情况与说明' }}</MzButton>
    <MzView v-if="detailsOpen" class="file-transfer-panel__details">
      <MzText class="file-transfer-panel__note">以下按钮只查询支持情况，不开始下载或上传，也不申请权限。</MzText>
      <MzView class="file-transfer-panel__actions file-transfer-panel__tools">
        <MzButton variant="text" :disabled="busy" @tap="readUploadCapabilities">查看上传支持</MzButton>
        <MzButton variant="text" :disabled="busy" @tap="readCheckpoints">查看下载续传支持</MzButton>
      </MzView>
      <MzText class="file-transfer-panel__note" role="status">{{ uploadCapabilityNote }}</MzText>
      <MzText class="file-transfer-panel__note">暂停续传需要服务器实现对应协议，不是后台上传。</MzText>
      <MzText class="file-transfer-panel__note">检查进度保存与恢复支持，不自动恢复任务。未支持的平台可能返回空结果。</MzText>
      <MzView class="file-transfer-panel__actions file-transfer-panel__tools">
        <MzButton variant="text" :disabled="busy" @tap="readBackgroundCapabilities">查看后台下载支持</MzButton>
        <MzButton variant="text" :disabled="busy" @tap="readSystemBackgroundCapabilities">查看系统下载支持</MzButton>
      </MzView>
      <MzText class="file-transfer-panel__note">Android 14 及以上的后台下载需主动开始，并显示系统通知。离开页面可以继续，系统停止或进程结束后不会自动重新下载。</MzText>
      <MzText class="file-transfer-panel__note" role="status">{{ systemBackgroundNote }}</MzText>
      <MzText class="file-transfer-panel__note">iOS / Harmony 的系统下载与普通下载分开，需接受系统保存请求、重定向与下载结束后才检查文件大小的限制。</MzText>
      <MzText class="file-transfer-panel__note">开发版先启动 demo:api；接口支持正式 HTTPS 服务，本面板不开放正式版的本地 HTTP 传输。</MzText>
      <MzText class="file-transfer-panel__endpoint">{{ fixtureBase }}</MzText>
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.file-transfer-panel { display: flex; flex-direction: column; margin-top: 36rpx; }
.file-transfer-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; margin-top: 20rpx; }
.file-transfer-panel__actions > .mz-button { width: auto; min-width: 0; max-width: 100%; flex-grow: 1; flex-basis: 224rpx; min-height: 88rpx; padding: 20rpx 16rpx; font-size: 28rpx; }
.file-transfer-panel__tools > .mz-button { background-color: theme.$color-surface-muted; }
.file-transfer-panel__details-toggle.mz-button { width: auto; min-height: 88rpx; font-size: 28rpx; align-self: flex-start; margin-top: 8rpx; }
.file-transfer-panel__title { color: theme.$color-text; font-size: 32rpx; font-weight: 600; line-height: 50rpx; }
.file-transfer-panel__section { color: theme.$color-text; font-size: 28rpx; font-weight: 600; line-height: 46rpx; margin-top: 36rpx; }
.file-transfer-panel__details { display: flex; flex-direction: column; min-width: 0; padding: 24rpx; margin-top: 16rpx; border-radius: 24rpx; background-color: theme.$color-surface-muted; }
.file-transfer-panel__note { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 44rpx; margin-top: 16rpx; }
.file-transfer-panel__endpoint { color: theme.$color-text; font-family: monospace; font-size: 24rpx; line-height: 42rpx; word-break: break-all; margin-top: 16rpx; }
</style>
