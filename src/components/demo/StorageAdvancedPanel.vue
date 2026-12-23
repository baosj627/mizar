<script setup lang="ts">
import type { EncryptedStorage } from '@mizar/core';
import { createEncryptedStorageBackupExperience } from './encrypted-storage-backup-experience.ts';
import { runEncryptedStorageRotationDemo } from './encrypted-storage-rotation-demo.ts';
import type { RotationDemoStep } from './encrypted-storage-rotation-demo.ts';
import DemoResult from './DemoResult.vue';
import { describeDetailError } from '../../detail-result.ts';
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown]; focus: []; blur: [] }>();
const page = usePageContext(), text = ref('今天也要把喜欢的事情做好。'), changedText = ref('这是修改后的内容。');
const busy = ref(false), readText = ref<string | null>(null), storageStatus = ref('');
const backupStatus = ref(''), rotationStatus = ref(''), detailsOpen = ref(false), output = ref<unknown>(null);
const capabilityReady = ref(false), rotationStep = ref<RotationDemoStep | ''>('');
const rotatedText = ref(''), originalText = ref(''), rotationLocked = ref(false);
let retired = false, activeStore: EncryptedStorage | undefined, initializing: Promise<void> | undefined;
// Public non-secret key, only for this isolated demonstration slot.
const demoId = 'mizar_demo_readwrite_v1', demoKey = 'MizarDemoKey1234', owner = 'Mizar non-secret readable encryption demo v1';
const active = () => { if (retired || !page.visible || page.unloaded) throw new MizarError('CANCELLED', 'The storage experience has left its page'); };
const backup = createEncryptedStorageBackupExperience(mz, active), backupState = ref(backup.getState());
const backupAvailable = computed(() => !!backupState.value.capabilities);
const rotationAvailable = computed(() => backupState.value.capabilities?.keyRotation === true);
const operationBlocked = computed(() => busy.value || backupState.value.locked || backupState.value.blockedByExistingBackup);
const rotationStages: { id: RotationDemoStep; label: string }[] = [
  { id: 'prepared', label: '原密钥读取' }, { id: 'backed-up', label: '备份原内容' },
  { id: 'rotated', label: '换成新密钥' }, { id: 'verified', label: '新密钥读取' }, { id: 'restored', label: '恢复演示初始状态' },
];
const rotationIndex = computed(() => rotationStages.findIndex(item => item.id === rotationStep.value));
function displayFailure(error: unknown) {
  const { code } = describeDetailError(error);
  return code === 'UNSUPPORTED' ? '当前环境暂不支持这项操作。' : code === 'RESOURCE_EXHAUSTED' ? '本机的示例体验次数已用完。'
    : code === 'TIMEOUT' ? '操作结果尚未确认，暂时保留当前示例。' : code === 'CANCELLED' ? '操作已停止。'
    : '这次操作未完成，可以展开开发详情查看原因。';
}
async function opened<T>(body: (store: EncryptedStorage) => Promise<T>): Promise<T> {
  active(); const store = await mz.createEncryptedStorage({ id: demoId, key: demoKey }); activeStore = store;
  try {
    active(); const marker = await store.getStorage('owner'), keys = await store.getStorageKeys(); active();
    if (marker !== null && marker !== owner || marker !== owner && keys.keys.length || keys.keys.some(key => !['owner', 'value'].includes(key))) throw new MizarError('STORAGE_ERROR', 'The demonstration slot contains other data');
    return await body(store);
  } finally { await store.dispose(); if (activeStore === store) activeStore = undefined; }
}
async function perform(action: 'save' | 'read' | 'prepare' | 'backup' | 'modify' | 'restore' | 'restorePrevious' | 'checkBackup' | 'rotation' | 'stats', token?: string) {
  if (busy.value || retired || !page.visible) return;
  busy.value = true;
  const status = action === 'save' || action === 'read' ? storageStatus : action === 'rotation' ? rotationStatus : backupStatus;
  status.value = '处理中…';
  try {
    let result: unknown;
    if (action === 'save') {
      const input = text.value; if (!input.trim()) throw new MizarError('INVALID_ARGUMENT', 'Enter some text first');
      await opened(async store => { await store.setStorage('owner', owner); active(); await store.setStorage('value', input); });
      active(); readText.value = null; storageStatus.value = '已加密保存。点“解密读取”看看原文。'; result = { operation: 'encrypted.setStorage', saved: true };
    } else if (action === 'read') {
      const value = await opened(store => store.getStorage<string>('value')); active();
      if (value !== null && typeof value !== 'string') throw new MizarError('STORAGE_ERROR', 'Invalid sample text');
      readText.value = value; storageStatus.value = value === null ? '还没有保存内容。' : '已用同一密钥还原保存的文字。'; result = { operation: 'encrypted.getStorage', value };
    } else if (action === 'rotation') {
      rotationStep.value = ''; originalText.value = ''; rotatedText.value = '';
      result = await runEncryptedStorageRotationDemo(mz, active, (step, value) => {
        active(); rotationStep.value = step; const message = (value as { message?: string } | undefined)?.message;
        if (step === 'prepared' && message) originalText.value = message;
        if (step === 'verified' && message) rotatedText.value = message;
        rotationStatus.value = rotationStages.find(item => item.id === step)!.label + '完成';
      });
      active(); rotationStatus.value = '新密钥读到了同样的内容。演示已恢复初始状态，可以再次体验。';
    } else if (action === 'restorePrevious') {
      if (!token) throw new MizarError('INVALID_ARGUMENT', 'Select a sample backup first');
      result = await backup.restorePrevious(token); active(); backupState.value = backup.getState();
      backupStatus.value = '已恢复所选的示例备份，可以继续体验。';
    } else if (action === 'checkBackup') {
      await backup.initialize(); result = await backup.read(); active(); backupState.value = backup.getState();
      backupStatus.value = backupState.value.locked || backupState.value.blockedByExistingBackup
        ? '已读取当前示例。上次操作尚未确认，继续保留已有内容。' : '当前示例状态已更新。';
    } else if (action === 'stats') {
      result = { logical: await mz.getStorageInfo(), physical: await mz.getStorageBackendInfo() }; active(); status.value = '';
    } else {
      result = action === 'prepare' ? await backup.prepare(text.value) : action === 'backup' ? await backup.backup()
        : action === 'modify' ? await backup.modify(changedText.value) : await backup.restore();
      active(); backupState.value = backup.getState();
      backupStatus.value = action === 'prepare' ? '原内容已准备好。下一步创建备份。' : action === 'backup' ? '备份已保存。现在可以修改当前内容。'
        : action === 'modify' ? '当前内容已改变，备份里仍是原内容。' : '已恢复为备份时的内容。';
    }
    active(); output.value = result; emit('result', result);
  } catch (error) {
    if (!retired && page.visible) {
      if (action === 'rotation' && ['TIMEOUT', 'CANCELLED'].includes(describeDetailError(error).code ?? '')) rotationLocked.value = true;
      status.value = displayFailure(error); output.value = describeDetailError(error); emit('failure', error);
    }
  } finally { backupState.value = backup.getState(); busy.value = false; }
}
function initialize() {
  if (retired || initializing || capabilityReady.value || !page.visible) return;
  initializing = backup.initialize().then(() => {
    if (retired || !page.visible) return; backupState.value = backup.getState(); capabilityReady.value = true;
    if (backupState.value.blockedByExistingBackup) backupStatus.value = '找到了上次的示例备份，可以先恢复它。';
  }).catch(error => {
    if (!retired && page.visible) { backupStatus.value = displayFailure(error); output.value = describeDetailError(error); capabilityReady.value = true; }
  }).finally(() => { initializing = undefined; });
}
function dispose() { if (retired) return; retired = true; void activeStore?.dispose().catch(() => {}); void backup.dispose().catch(() => {}); }
onShow(initialize); onUnload(dispose); onUnmounted(dispose);
</script>
<template>
  <MzView class="storage-advanced">
    <MzText class="storage-advanced__title">把内容安全地留在本机</MzText>
    <MzText class="storage-advanced__note">先保存一段文字，再读回来；备份用来找回修改前的内容。下面只使用独立的示例数据。</MzText>
    <MzView class="storage-advanced__card">
      <MzText class="storage-advanced__eyebrow">01 / 加密保存与读取</MzText><MzText class="storage-advanced__section">写一段你想保存的话</MzText>
      <MzInput v-model="text" placeholder="内容不限 16 个字，试试一句中文" :maxlength="240" :disabled="busy" @focus="emit('focus')" @blur="emit('blur')" />
      <MzView class="storage-advanced__actions"><MzButton :disabled="busy || !text.trim()" @tap="perform('save')">加密保存</MzButton><MzButton variant="outline" :disabled="busy" @tap="perform('read')">解密读取</MzButton></MzView>
      <MzText class="storage-advanced__status" role="status">{{ storageStatus || '密钥已自动准备，直接输入内容就能体验。' }}</MzText>
      <MzView v-if="readText !== null" class="storage-advanced__value storage-advanced__value--success"><MzText class="storage-advanced__label">读取到的原文</MzText><MzText class="storage-advanced__content" :selectable="true">{{ readText }}</MzText></MzView>
    </MzView>
    <MzView class="storage-advanced__card">
      <MzText class="storage-advanced__eyebrow">02 / 备份与恢复</MzText><MzText class="storage-advanced__section">改过的内容，也能找回来</MzText>
      <MzText class="storage-advanced__note">按顺序操作：准备原文 → 创建备份 → 修改内容 → 恢复原文。</MzText>
      <MzText v-if="!capabilityReady" class="storage-advanced__status">正在准备…</MzText>
      <MzText v-else-if="!backupAvailable" class="storage-advanced__notice">本机备份体验请在 Android、iOS 或 Harmony App 中打开。</MzText>
      <MzView v-else class="storage-advanced__flow">
        <MzView v-if="backupState.blockedByExistingBackup" class="storage-advanced__value">
          <MzText class="storage-advanced__label">上次留下的示例备份</MzText>
          <MzView v-for="(item, index) in backupState.existingBackups" :key="item.token" class="storage-advanced__previous">
            <MzText class="storage-advanced__note">备份 {{ index + 1 }} · {{ new Date(item.createdAt).toLocaleString() }}</MzText>
            <MzButton size="small" variant="outline" :disabled="busy || backupState.locked || backupState.remainingRestores === 0" @tap="perform('restorePrevious', item.token)">恢复这份示例</MzButton>
          </MzView>
        </MzView>
        <MzView class="storage-advanced__actions"><MzButton :disabled="operationBlocked || backupState.backupAvailable || backupState.remainingRestores === 0 || !text.trim()" @tap="perform('prepare')">1. 准备原文</MzButton><MzButton variant="outline" :disabled="operationBlocked || !backupState.prepared || backupState.backedUp" @tap="perform('backup')">2. 创建备份</MzButton></MzView>
        <MzView class="storage-advanced__compare"><MzView class="storage-advanced__value"><MzText class="storage-advanced__label">当前内容</MzText><MzText class="storage-advanced__content">{{ backupState.value ?? '等待准备原文' }}</MzText></MzView><MzView class="storage-advanced__value"><MzText class="storage-advanced__label">备份里的内容</MzText><MzText class="storage-advanced__content">{{ backupState.backupValue ?? '尚未创建备份' }}</MzText></MzView></MzView>
        <MzInput v-model="changedText" placeholder="输入修改后的内容" :maxlength="240" :disabled="operationBlocked || !backupState.backupAvailable || backupState.modified" @focus="emit('focus')" @blur="emit('blur')" />
        <MzView class="storage-advanced__actions"><MzButton variant="outline" :disabled="operationBlocked || !backupState.backupAvailable || backupState.modified || !changedText.trim() || changedText === backupState.backupValue" @tap="perform('modify')">3. 修改内容</MzButton><MzButton :disabled="operationBlocked || !backupState.backupAvailable || !backupState.modified" @tap="perform('restore')">4. 恢复原文</MzButton></MzView>
        <MzText v-if="backupState.remainingRestores === 0" class="storage-advanced__notice">本机恢复体验次数已用完，已保存的文字仍可读取。</MzText>
        <MzButton v-if="backupState.locked || backupState.blockedByExistingBackup || backupState.remainingRestores === 0" variant="text" size="small" :disabled="busy" @tap="perform('checkBackup')">查看当前示例状态</MzButton>
      </MzView>
      <MzText v-if="backupStatus" class="storage-advanced__status" role="status">{{ backupStatus }}</MzText>
    </MzView>
    <MzView class="storage-advanced__card">
      <MzText class="storage-advanced__eyebrow">03 / 更换密钥</MzText><MzText class="storage-advanced__section">换把钥匙，内容保持不变</MzText>
      <MzText class="storage-advanced__note">数据不变，只更换保护它的密钥。点一次，看看原密钥和新密钥读到的内容是否相同。</MzText>
      <MzText v-if="capabilityReady && !rotationAvailable" class="storage-advanced__notice">更换密钥体验请在支持此能力的 App 中打开。</MzText><MzButton v-else :disabled="busy || !capabilityReady || rotationLocked" @tap="perform('rotation')">体验更换密钥</MzButton>
      <MzView v-if="rotationStep" class="storage-advanced__steps"><MzView v-for="(item, index) in rotationStages" :key="item.id" class="storage-advanced__step"><MzView class="storage-advanced__step-dot" :class="{ 'storage-advanced__step-dot--done': index <= rotationIndex }"><MzText class="storage-advanced__step-number">{{ index + 1 }}</MzText></MzView><MzText class="storage-advanced__step-label">{{ item.label }}</MzText><MzText v-if="index <= rotationIndex" class="storage-advanced__step-done">完成</MzText></MzView></MzView>
      <MzView v-if="originalText" class="storage-advanced__compare"><MzView class="storage-advanced__value"><MzText class="storage-advanced__label">原密钥读到</MzText><MzText class="storage-advanced__content">{{ originalText }}</MzText></MzView><MzView class="storage-advanced__value storage-advanced__value--success"><MzText class="storage-advanced__label">新密钥读到</MzText><MzText class="storage-advanced__content">{{ rotatedText || '等待更换并读取' }}</MzText></MzView></MzView>
      <MzText v-if="rotationStatus" class="storage-advanced__status" role="status">{{ rotationStatus }}</MzText>
    </MzView>
    <MzButton variant="text" size="small" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起原理与开发详情' : '为什么密钥有长度要求？' }}</MzButton>
    <MzView v-if="detailsOpen" class="storage-advanced__details">
      <MzText class="storage-advanced__section">内容和密钥是两回事</MzText><MzText class="storage-advanced__note">文字可以是中文，也不需要凑够 16 个字。当前加密存储 API 的密钥要求 16 个可打印 ASCII 字符；演示已自动提供。</MzText>
      <MzText class="storage-advanced__note">这里展示的是加密存储：写入时保护数据，读取时还原原文。它不返回一段可复制的密文，也不是通用文本加解密工具。</MzText>
      <MzText class="storage-advanced__note">备份用于本次安装内的本机恢复。每次恢复和换钥会保留数据版本，演示次数有上限；结束后不会清除其他数据。</MzText>
      <MzButton variant="outline" size="small" :disabled="busy" @tap="perform('stats')">查看存储占用</MzButton><DemoResult v-if="output !== null" :value="output" />
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.storage-advanced { display: flex; flex-direction: column; gap: 24rpx; min-width: 0; margin-top: 24rpx; }
.storage-advanced__flow { display: flex; flex-direction: column; gap: 18rpx; min-width: 0; }
.storage-advanced__title { font-size: 32rpx; font-weight: 600; color: theme.$color-text; line-height: 46rpx; }
.storage-advanced__card { display: flex; flex-direction: column; gap: 20rpx; min-width: 0; padding: 28rpx; border-radius: 32rpx; background-color: theme.$color-surface; }
.storage-advanced__eyebrow { color: theme.$color-primary; font-size: 22rpx; line-height: 34rpx; font-weight: 600; }
.storage-advanced__section { font-size: 28rpx; font-weight: 600; line-height: 42rpx; color: theme.$color-text; }
.storage-advanced__note, .storage-advanced__status { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
.storage-advanced__status { min-height: 38rpx; }
.storage-advanced__notice { font-size: 24rpx; line-height: 38rpx; padding: 20rpx 24rpx; border-radius: 24rpx; color: theme.$color-warning; background: theme.$color-warning-soft; }
.storage-advanced__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; min-width: 0; }
.storage-advanced .mz-button { width: auto; max-width: 100%; min-width: 0; align-self: flex-start; flex-shrink: 1; }
.storage-advanced__compare { display: flex; flex-direction: column; gap: 12rpx; min-width: 0; }
.storage-advanced__previous { display: flex; flex-direction: column; gap: 12rpx; }
.storage-advanced__value { display: flex; flex-direction: column; gap: 10rpx; min-width: 0; padding: 24rpx; border-radius: 24rpx; background: theme.$color-surface-muted; }
.storage-advanced__value--success { background: theme.$color-success-soft; }
.storage-advanced__label { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 34rpx; }
.storage-advanced__content { color: theme.$color-text; font-size: 26rpx; line-height: 42rpx; word-break: break-all; }
.storage-advanced__steps { display: flex; flex-direction: column; gap: 16rpx; }
.storage-advanced__step { display: flex; flex-direction: row; align-items: center; gap: 16rpx; }
.storage-advanced__step-dot { display: flex; align-items: center; justify-content: center; width: 40rpx; height: 40rpx; border-radius: 24rpx; background: theme.$color-surface-muted; }
.storage-advanced__step-dot--done { background: theme.$color-success-soft; }
.storage-advanced__step-number { font-size: 22rpx; color: theme.$color-text-secondary; }
.storage-advanced__step-label { flex: 1; font-size: 24rpx; line-height: 36rpx; color: theme.$color-text; }
.storage-advanced__step-done { font-size: 22rpx; color: theme.$color-success; }
.storage-advanced__details { display: flex; flex-direction: column; gap: 16rpx; min-width: 0; padding: 28rpx; border-radius: 28rpx; background-color: theme.$color-surface-muted; }
</style>
