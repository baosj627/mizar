<script setup lang="ts">
import type { HapticCapabilities, VibrationCapabilities, Logger, SystemOperation } from '@mizar/core';
import { describeDetailError } from '../../detail-result.ts';
import DemoResult from './DemoResult.vue';

const props = defineProps<{ kind: 'interaction' | 'device' | 'storage' | 'logging'; disabled?: boolean }>();
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown]; busy: [value: boolean] }>();
const capabilities = ref(mz.getCapabilities());
const busy = ref(false);
const visible = ref(true);
const detailsOpen = ref(false);
const status = ref('仅点击后执行；下方显示当前平台的真实返回。');
const output = ref<unknown>(null);
const json = computed(() => output.value === null ? '' : JSON.stringify(output.value, null, 2));
const haptics = ref<HapticCapabilities | null>(null);
const patternCapabilities = ref<VibrationCapabilities | null>(null);
const brightnessRequested = ref(false);
const loggerReady = ref(false);
const paths = ref<{ source: string; copy: string; moved: string } | null>(null);
const fileState = ref({ source: false, copy: false, moved: false });
const fileFeedback = ref('先准备一份笔记，再体验复制与移动。');
const fileCards = computed(() => [
  { key: 'source', title: '原文件', description: '保存在本地的笔记', exists: fileState.value.source },
  { key: 'copy', title: '文件副本', description: '复制后，原文件仍保留', exists: fileState.value.copy },
  { key: 'moved', title: '归档文件', description: '移动后，副本的位置会改变', exists: fileState.value.moved },
]);
const pathRecordKey = 'demo.base-file-ops.v1';
const fileFixture = '出行清单\n证件 · 充电器 · 雨伞\n';
const lifetime = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
let currentLogger: Logger | undefined;
let retired = false, revision = 0, brightnessPending = false, brightnessSettling = false, brightnessCompletion = 0;
let restoring: Promise<void> | undefined;
const alive = () => !retired && !lifetime.getStats().disposed;
const blocked = computed(() => !!props.disabled || busy.value || !visible.value || !alive());
const supported = (operation: SystemOperation) => capabilities.value.operations[operation] === true;
function refresh() { if (alive()) capabilities.value = mz.getCapabilities(); }
function current(token: number) { return alive() && visible.value && revision === token; }
function check(token: number) { if (!current(token)) throw new MizarError('CANCELLED', '示例已离页或运行实例已更换'); }

async function run(operation: string, work: (token: number) => unknown | Promise<unknown>) {
  if (!alive() || blocked.value) return;
  const token = ++revision;
  busy.value = true; status.value = '正在等待真实结果…'; emit('busy', true);
  try {
    const value = await work(token);
    if (current(token)) {
      output.value = { operation, result: value ?? null };
      status.value = props.kind === 'storage' ? '文件状态已更新。' : '操作已返回；系统确认不等于已观察到硬件效果。';
      emit('result', output.value);
    }
  } catch (error) {
    if (current(token)) { output.value = { operation, error: describeDetailError(error) }; status.value = '操作未完成，保留真实错误。'; if (props.kind === 'storage') fileFeedback.value = '操作未完成。可先刷新文件状态，再决定下一步。'; emit('failure', error); }
  } finally {
    if (!retired) { busy.value = false; if (current(token)) { refresh(); emit('busy', false); } }
  }
}
function actionSheet() {
  if (!capabilities.value.interactions.actionSheet) return;
  return run('showActionSheet', () => mz.showActionSheet({ title: '选择一个演示选项', itemList: ['珊瑚', '开阳', 'Mizar'], cancelText: '取消' }));
}
function prompt() {
  if (!capabilities.value.interactions.prompt) return;
  return run('showPrompt', () => mz.showPrompt({ title: '输入演示文字', content: '请勿输入密码或其他敏感信息；不保存或上传输入。', value: 'Mizar', maxlength: 64, placeholder: '仅示例文字' }));
}
function readHaptics() { if (supported('getHapticCapabilities')) return run('getHapticCapabilities', async token => { const value = await mz.getHapticCapabilities(); check(token); haptics.value = value; return value; }); }
function shortVibration() { if (supported('vibrateShort') && haptics.value?.vibrateShort && haptics.value.shortTypes.includes('medium')) return run('vibrateShort', () => mz.vibrateShort({ type: 'medium' })); }
function longVibration() { if (supported('vibrateLong') && haptics.value?.vibrateLong) return run('vibrateLong', () => mz.vibrateLong()); }
function durationVibration() { if (supported('vibrate') && haptics.value?.hardware === true) return run('vibrate', () => mz.vibrate({ duration: 300 })); }
function readVibrationPattern() { if (capabilities.value.vibration?.read) return run('getVibrationCapabilities', async token => { const value = await mz.getVibrationCapabilities(); check(token); patternCapabilities.value = value; return value; }); }
function patternVibration() { if (patternCapabilities.value?.pattern) return run('vibratePattern', () => mz.vibratePattern({ segments: [{ duration: 80 }, { duration: 80, intensity: 0 }, { duration: 120 }] })); }
function intensityVibration() { if (patternCapabilities.value?.intensity) return run('vibratePattern.intensity', () => mz.vibratePattern({ segments: [{ duration: 80, intensity: .3 }, { duration: 80, intensity: 0 }, { duration: 120, intensity: .7 }] })); }
function readBrightness() { if (supported('getScreenBrightness')) return run('getScreenBrightness', () => mz.getScreenBrightness()); }
function closeLifetimeWhenIdle() {
  // An unmounted panel can still owe cleanup after an acknowledged-late set.
  // Keep the creating-runtime fence until that tail and its restore both end.
  if (retired && !brightnessSettling && !restoring) lifetime.dispose();
}
async function releaseBrightness(afterCompletion = false): Promise<void> {
  if (!brightnessRequested.value) return;
  // This queue belongs to the creating runtime. Never release through stable mz
  // after replacement; that would accidentally clear the new runtime's lease.
  if (lifetime.getStats().disposed) { brightnessRequested.value = false; return; }
  if (restoring) {
    await restoring;
    if (afterCompletion && brightnessRequested.value && !lifetime.getStats().disposed) await releaseBrightness();
    return;
  }
  const completed = brightnessCompletion;
  const pending = mz.restoreScreenBrightness().then(() => {
    if (!brightnessPending && completed === brightnessCompletion) brightnessRequested.value = false;
  });
  restoring = pending;
  try { await pending; } finally { if (restoring === pending) restoring = undefined; closeLifetimeWhenIdle(); }
}
function setBrightness() {
  if (!supported('setScreenBrightness') || !supported('restoreScreenBrightness')) return;
  return run('setScreenBrightness', async token => {
    brightnessRequested.value = true; brightnessPending = true; brightnessSettling = true;
    try { await mz.setScreenBrightness({ value: 0.65 }); }
    finally {
      brightnessPending = false; brightnessCompletion++;
      if (!current(token)) await releaseBrightness(true).catch(() => {});
      brightnessSettling = false; closeLifetimeWhenIdle();
    }
    return { requestedValue: 0.65, note: '当前运行实例的亮度请求，不是系统持久设置或实测亮度。' };
  });
}
function restoreBrightness() {
  if (!brightnessRequested.value || !supported('restoreScreenBrightness')) return;
  return run('restoreScreenBrightness', async () => { await releaseBrightness(); return { released: !brightnessRequested.value }; });
}
function recordLog() {
  return run('createLogger', () => {
    currentLogger ??= mz.createLogger({ tag: 'demo', minLevel: 'debug', includeDetails: true, maxEntries: 32, maxEntryBytes: 2048, maxBytes: 16384 });
    loggerReady.value = true;
    currentLogger.debug('固定虚构示例开始');
    currentLogger.info('虚构凭据脱敏演示', { account: 'demo-only', password: 'not-a-real-password', token: 'not-a-real-token', url: 'https://fixture.invalid/?token=not-a-real-query&view=demo' });
    currentLogger.warn('仅保留有界内存日志，不自动持久化');
    currentLogger.error('固定错误级别示例，不代表真实故障', { code: 'DEMO_ONLY' });
    return { entries: currentLogger.getEntries(), exportedJson: JSON.parse(currentLogger.export('json')), note: '只有固定虚构数据；JSON 导出是文本，不是系统文件。' };
  });
}
function clearLog() {
  if (!currentLogger) return;
  return run('clearLogger', () => { currentLogger!.clear(); return { entries: currentLogger!.getEntries(), exportedJson: JSON.parse(currentLogger!.export('json')) }; });
}
function preparePaths() {
  if (capabilities.value.storage !== 'persistent' || !supported('fileExists') || !supported('writeFile')) return;
  return run('prepareFilePaths', async token => {
    const saved = await mz.getStorage<unknown>(pathRecordKey); check(token);
    const record = saved as { version?: unknown; token?: unknown } | null;
    if (record !== null && (!record || record.version !== 1 || typeof record.token !== 'string' || !/^[a-z0-9]{8,16}-[a-z0-9]{16}$/.test(record.token))) throw new MizarError('STORAGE_ERROR', '本示例路径记录无效；未覆盖记录或操作任何文件');
    const value = record ?? { version: 1, token: `${Date.now().toString(36)}-${Array.from({ length: 16 }, () => Math.floor(Math.random() * 36).toString(36)).join('')}` };
    if (saved === null) { await mz.setStorage(pathRecordKey, value); check(token); }
    const prefix = `demo-base-ops/${value.token}`;
    paths.value = { source: `${prefix}/source.txt`, copy: `${prefix}/copy.txt`, moved: `${prefix}/moved.txt` };
    const existing = await mz.fileExists({ path: paths.value.source }); check(token);
    if (existing.exists && existing.type !== 'file') throw new MizarError('STORAGE_ERROR', '示例位置不是文件，未覆盖');
    if (!existing.exists) { await mz.writeFile({ path: paths.value.source, data: fileFixture }); check(token); }
    const files = await inspectOwnedFiles(token);
    fileFeedback.value = existing.exists ? '已找回这份示例笔记，可以继续复制或移动。' : '示例笔记已准备。点击“复制一份”，看看原文件和副本同时保留。';
    return { paths: { ...paths.value }, restored: saved !== null, files };
  });
}
async function inspectOwnedFiles(token: number) {
  if (!paths.value) return [];
  const receipts = [];
  const next = { source: false, copy: false, moved: false };
  for (const key of ['source', 'copy', 'moved'] as const) {
    check(token); const path = paths.value[key]; const value = await mz.fileExists({ path }); check(token);
    next[key] = value.exists && value.type === 'file'; receipts.push({ path, ...value });
  }
  fileState.value = next;
  return receipts;
}
function transferFile(operation: 'copyFile' | 'renameFile') {
  if (!paths.value || !supported(operation) || !supported('fileExists')
    || (operation === 'copyFile' ? !fileState.value.source || fileState.value.copy : !fileState.value.copy || fileState.value.moved)) return;
  const value = { ...paths.value };
  return run(operation, async token => {
    const receipt = operation === 'copyFile'
      ? await mz.copyFile({ sourcePath: value.source, destinationPath: value.copy, overwrite: false })
      : await mz.renameFile({ sourcePath: value.copy, destinationPath: value.moved, overwrite: false });
    check(token); const files = await inspectOwnedFiles(token);
    fileFeedback.value = operation === 'copyFile' ? '复制好了：原文件和副本同时存在。接着可以把副本移动到归档。' : '移动好了：副本进入归档，原来的副本位置已空出；原文件不受影响。';
    return { receipt, files };
  });
}
function queryFiles() {
  if (!paths.value || !supported('fileExists')) return;
  return run('fileExists', async token => {
    const files = await inspectOwnedFiles(token); fileFeedback.value = `已确认：原文件${fileState.value.source ? '在' : '不在'}、副本${fileState.value.copy ? '在' : '不在'}、归档${fileState.value.moved ? '在' : '不在'}。`;
    return { files };
  });
}
function cleanFiles() {
  if (!paths.value || !supported('fileExists') || !supported('removeFile')) return;
  const owned = Object.values(paths.value);
  return run('removeFile', async token => {
    const receipts = [];
    for (const path of owned) {
      check(token); const existing = await mz.fileExists({ path }); check(token);
      if (existing.exists && existing.type !== 'file') throw new MizarError('STORAGE_ERROR', '本示例路径不是文件，未删除目录');
      const removed = existing.exists ? await mz.removeFile({ path }) : { removed: false }; check(token);
      receipts.push({ path, ...removed });
    }
    await inspectOwnedFiles(token); fileFeedback.value = '这三份示例文件已清理。可以重新准备，再体验一次。';
    return { files: receipts, note: '仅清理这三个自有文件；保留路径记录供刷新后恢复。' };
  });
}
function stopFileWait() { if (props.kind === 'storage' && busy.value) { revision++; emit('busy', false); fileFeedback.value = '已停止等待。文件操作可能已完成，请等待处理结束后刷新状态确认。'; } }
function hide() {
  visible.value = false; revision++; emit('busy', false);
  currentLogger?.dispose(); currentLogger = undefined; loggerReady.value = false;
  void releaseBrightness().catch(() => { /* Preserve requested state for an explicit retry; runtime disposal is final cleanup. */ });
  status.value = '页面已隐藏，迟到结果不回写；文件不自动删除。';
}
function dispose() { if (retired) return; hide(); retired = true; closeLifetimeWhenIdle(); }
onHide(hide); onShow(() => { if (alive()) { visible.value = true; refresh(); } });
onUnload(dispose); onUnmounted(dispose);
</script>

<template>
  <MzView class="base-capabilities-panel">
    <MzText class="base-capabilities-panel__title">{{ kind === 'interaction' ? '选择与输入' : kind === 'device' ? '振动与屏幕亮度' : kind === 'storage' ? '文件复制与移动' : '日志与隐私保护' }}</MzText>
    <MzView v-if="kind === 'interaction'" class="base-capabilities-panel__section">
      <MzText class="base-capabilities-panel__note">选择一个选项，或输入一段示例文字，结果会显示在下方。请勿输入密码或其他敏感信息。</MzText>
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__sheet" :disabled="blocked || !capabilities.interactions.actionSheet" @tap="actionSheet">打开选择面板</MzButton>
        <MzButton class="base-capabilities-panel__prompt" variant="outline" :disabled="blocked || !capabilities.interactions.prompt" @tap="prompt">打开文字输入</MzButton>
      </MzView>
    </MzView>
    <MzView v-else-if="kind === 'device'" class="base-capabilities-panel__section">
      <MzText class="base-capabilities-panel__note">先查看支持情况，再体验振动。查询按钮不会振动，振动按钮会产生触感；模拟器可能感觉不到。</MzText>
      <MzText class="base-capabilities-panel__section-title">体验振动</MzText>
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__haptics" :disabled="blocked || !supported('getHapticCapabilities')" @tap="readHaptics">查看触感支持</MzButton>
        <MzButton class="base-capabilities-panel__short" variant="outline" :disabled="blocked || !supported('vibrateShort') || !haptics?.vibrateShort || !haptics.shortTypes.includes('medium')" @tap="shortVibration">短振动</MzButton>
        <MzButton class="base-capabilities-panel__long" variant="outline" :disabled="blocked || !supported('vibrateLong') || !haptics?.vibrateLong" @tap="longVibration">长振动</MzButton>
        <MzButton class="base-capabilities-panel__duration" variant="outline" :disabled="blocked || !supported('vibrate') || haptics?.hardware !== true" @tap="durationVibration">振动0.3秒</MzButton>
      </MzView>
      <MzText class="base-capabilities-panel__section-title">节奏与强度</MzText>
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__pattern-query" variant="outline" :disabled="blocked || !capabilities.vibration?.read" @tap="readVibrationPattern">查看模式与强度</MzButton>
        <MzButton class="base-capabilities-panel__pattern" variant="outline" :disabled="blocked || !patternCapabilities?.pattern" @tap="patternVibration">振动两下</MzButton>
        <MzButton class="base-capabilities-panel__intensity" variant="outline" :disabled="blocked || !patternCapabilities?.intensity" @tap="intensityVibration">体验轻重变化</MzButton>
      </MzView>
      <MzText class="base-capabilities-panel__section-title">屏幕亮度</MzText>
      <MzText class="base-capabilities-panel__note">只调整本应用的亮度请求，不改系统永久设置。离开页面会尝试恢复；尚未恢复时可再次点击恢复。</MzText>
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__set-brightness" variant="outline" :disabled="blocked || !supported('setScreenBrightness') || !supported('restoreScreenBrightness')" @tap="setBrightness">调到65%亮度</MzButton>
        <MzButton class="base-capabilities-panel__restore-brightness" variant="text" :disabled="blocked || !brightnessRequested || !supported('restoreScreenBrightness')" @tap="restoreBrightness">恢复原亮度</MzButton>
      </MzView>
      <MzText class="base-capabilities-panel__note">{{ brightnessRequested ? '本示例仍有亮度请求，可再次恢复。' : '本示例未持有亮度请求。' }}</MzText>
    </MzView>
    <MzView v-else-if="kind === 'storage'" class="base-capabilities-panel__section">
      <MzText class="base-capabilities-panel__note">复制会多保留一份，移动会更换文件位置。用一份示例笔记，直接看看两者的区别。</MzText>
      <MzView class="base-capabilities-panel__file-board">
        <MzView v-for="(file, index) in fileCards" :key="file.key" class="base-capabilities-panel__file-card" :class="{ 'base-capabilities-panel__file-card--present': file.exists }">
          <MzView class="base-capabilities-panel__file-card-heading">
            <MzText class="base-capabilities-panel__file-number">{{ index + 1 }}</MzText>
            <MzText class="base-capabilities-panel__file-title">{{ file.title }}</MzText>
            <MzText class="base-capabilities-panel__file-badge">{{ file.exists ? '已存在' : '还没有' }}</MzText>
          </MzView>
          <MzText class="base-capabilities-panel__file-description">{{ file.description }}</MzText>
        </MzView>
      </MzView>
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__prepare" :disabled="blocked || capabilities.storage !== 'persistent' || !supported('writeFile') || !supported('fileExists')" @tap="preparePaths">{{ paths ? '找回或准备示例' : '准备示例笔记' }}</MzButton>
        <MzButton class="base-capabilities-panel__exists" variant="text" :disabled="blocked || !paths || !supported('fileExists')" @tap="queryFiles">刷新文件状态</MzButton>
      </MzView>
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__copy base-capabilities-panel__file-action" variant="outline" :disabled="blocked || !paths || !fileState.source || fileState.copy || !supported('copyFile') || !supported('fileExists')" @tap="transferFile('copyFile')">复制一份</MzButton>
        <MzButton class="base-capabilities-panel__rename base-capabilities-panel__file-action" variant="outline" :disabled="blocked || !paths || !fileState.copy || fileState.moved || !supported('renameFile') || !supported('fileExists')" @tap="transferFile('renameFile')">移动副本到归档</MzButton>
      </MzView>
      <MzText class="base-capabilities-panel__file-feedback" role="status" aria-live="polite">{{ fileFeedback }}</MzText>
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__clean" size="small" variant="text" :disabled="blocked || !paths || !supported('fileExists') || !supported('removeFile')" @tap="cleanFiles">清理这几份示例</MzButton>
        <MzButton v-if="busy" class="base-capabilities-panel__cancel-files" size="small" variant="text" @tap="stopFileWait">停止等待</MzButton>
      </MzView>
    </MzView>
    <MzView v-else class="base-capabilities-panel__section">
      <MzText class="base-capabilities-panel__note">记录几条虚构日志，看看密码和凭据如何被隐藏。不读取真实账号，不保存到文件或上传。</MzText>
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__record" :disabled="blocked" @tap="recordLog">体验隐私保护</MzButton>
        <MzButton class="base-capabilities-panel__clear" variant="text" :disabled="blocked || !loggerReady" @tap="clearLog">清空示例日志</MzButton>
      </MzView>
    </MzView>
    <MzText v-if="kind !== 'storage'" class="base-capabilities-panel__note" role="status" aria-live="polite">{{ status }}</MzText>
    <DemoResult v-if="json && kind !== 'storage'" class="base-capabilities-panel__json" :value="output" />
    <MzButton class="base-capabilities-panel__details-toggle" variant="text" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ kind === 'storage' ? detailsOpen ? '收起开发详情' : '开发详情' : detailsOpen ? '收起更多选项' : '更多选项与说明' }}</MzButton>
    <MzView v-if="detailsOpen" class="base-capabilities-panel__details">
      <MzView class="base-capabilities-panel__actions">
        <MzButton class="base-capabilities-panel__refresh" variant="text" :disabled="blocked" @tap="refresh">刷新可用功能</MzButton>
        <MzButton v-if="kind === 'device'" class="base-capabilities-panel__brightness" variant="outline" :disabled="blocked || !supported('getScreenBrightness')" @tap="readBrightness">查看屏幕亮度</MzButton>
      </MzView>
      <MzText v-if="kind === 'interaction'" class="base-capabilities-panel__note">取消也是实际结果，取消输入不会返回草稿；输入内容不保存或上传。</MzText>
      <MzText v-else-if="kind === 'device'" class="base-capabilities-panel__note">系统确认不保证物理振感。短振动使用 medium；自定义时长为一次300ms前台请求。模式接口最多16段、总计1000ms，包含静默间隔，不循环；强度是系统参数，不是物理测量。各类型须真实声明支持才能执行。亮度只属于创建时的运行实例，晚完成仍由原实例清理。</MzText>
      <MzText v-else-if="kind === 'storage'" class="base-capabilities-panel__note">复制使用 mz.copyFile，移动使用 mz.renameFile，默认不覆盖。只操作这三份示例，离开页面后保留。文件位置由应用安排，无需手工输入路径。</MzText>
      <MzText v-else class="base-capabilities-panel__note">日志使用递归脱敏和有界内存缓冲，默认不输出 console 或持久保存；JSON 导出是文本，不是系统文件。</MzText>
      <MzText v-if="kind === 'storage' && paths" class="base-capabilities-panel__json" :selectable="true">{{ JSON.stringify(paths, null, 2) }}</MzText>
      <DemoResult v-if="json && kind === 'storage'" class="base-capabilities-panel__json" :value="output" title="接口返回" />
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
.base-capabilities-panel { display: flex; flex-direction: column; min-width: 0; margin-top: 40rpx; }
.base-capabilities-panel__title { color: theme.$color-text; font-size: 32rpx; line-height: 50rpx; font-weight: 600; }
.base-capabilities-panel__section-title { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; font-weight: 600; margin-top: 32rpx; }
.base-capabilities-panel__section { display: flex; flex-direction: column; min-width: 0; }
.base-capabilities-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; min-width: 0; margin-top: 20rpx; }
.base-capabilities-panel .mz-button { width: auto; max-width: 100%; min-width: 0; min-height: 88rpx; padding: 20rpx 28rpx; align-self: flex-start; flex-shrink: 1; font-size: 28rpx; line-height: 44rpx; }
.base-capabilities-panel .mz-button__label { font-size: 28rpx; line-height: 44rpx; }
.base-capabilities-panel__details-toggle { margin-top: 16rpx; }
.base-capabilities-panel__details { display: flex; flex-direction: column; min-width: 0; padding: 8rpx 24rpx 24rpx; background-color: theme.$color-surface-muted; border-radius: 24rpx; }
.base-capabilities-panel__note { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 44rpx; margin-top: 16rpx; }
.base-capabilities-panel__json { color: theme.$color-text-secondary; font-family: monospace; font-size: 22rpx; line-height: 40rpx; margin-top: 20rpx; white-space: pre-wrap; word-break: break-all; }
.base-capabilities-panel__file-board { display: flex; flex-direction: column; min-width: 0; margin-top: 24rpx; }
.base-capabilities-panel__file-card { display: flex; flex-direction: column; min-width: 0; padding: 24rpx; border-radius: 24rpx; margin-top: 12rpx; background-color: theme.$color-surface-muted; }
.base-capabilities-panel__file-card--present { background-color: theme.$color-primary-soft; }
.base-capabilities-panel__file-card-heading { display: flex; flex-direction: row; align-items: center; min-width: 0; }
.base-capabilities-panel__file-number { display: flex; color: theme.$color-text-secondary; font-size: 24rpx; line-height: 36rpx; margin-right: 16rpx; }
.base-capabilities-panel__file-title { flex: 1; min-width: 0; color: theme.$color-text; font-size: 28rpx; line-height: 42rpx; font-weight: 600; }
.base-capabilities-panel__file-badge { color: theme.$color-text-secondary; background-color: theme.$color-surface; border-radius: 14rpx; padding: 4rpx 14rpx; font-size: 22rpx; line-height: 32rpx; margin-left: 12rpx; }
.base-capabilities-panel__file-card--present .base-capabilities-panel__file-badge { color: theme.$color-primary; }
.base-capabilities-panel__file-description { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 38rpx; margin-top: 12rpx; }
.base-capabilities-panel .base-capabilities-panel__file-action { background-color: theme.$color-primary-soft; border-radius: 44rpx; }
.base-capabilities-panel__file-feedback { color: theme.$color-text; font-size: 24rpx; line-height: 42rpx; margin-top: 24rpx; }
</style>
