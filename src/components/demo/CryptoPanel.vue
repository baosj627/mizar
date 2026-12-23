<script setup lang="ts">
import { runCryptoExpansionDemo } from './crypto-expansion-demo.ts';
import { MizarError } from '@mizar/core';
const page = usePageContext(), busy = ref(false);
const emit = defineEmits<{ result: [value: unknown]; failure: [error: unknown] }>();
const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
let retired = false, revision = 0, unknown = false;
async function perform(kind: 'capabilities' | 'random' | 'digest' | 'vectors') {
  if (retired || busy.value || !page.visible) return;
  const stamp = ++revision; busy.value = true;
  try {
    const result = await queue.submit(async task => {
      const check = () => { task.throwIfCancelled(); if (retired || !page.visible || stamp !== revision) throw new MizarError('CANCELLED', 'The original crypto demo page retired'); };
      check();
      if (kind === 'vectors') return runCryptoExpansionDemo(mz, check);
      const bytes = kind === 'random' ? await mz.getRandomValues({ length: 32 }) : kind === 'digest' ? await mz.digest({ algorithm: 'SHA-256', data: mz.encodeUTF8('Mizar · 开阳') }) : null;
      check();
      return bytes ? { operation: kind, byteLength: bytes.byteLength, hex: Array.from(new Uint8Array(bytes), byte => byte.toString(16).padStart(2, '0')).join(''), ...(kind === 'digest' ? { input: 'Mizar · 开阳', algorithm: 'SHA-256' } : {}) } : mz.getCryptoCapabilities();
    }).result;
    if (!retired && page.visible && revision === stamp) emit('result', result);
  } catch (error) {
    // A logical crypto timeout does not expose a physical completion handle.
    // Keep this demo quarantined; never use hide/reset to refund native work.
    if (error instanceof MizarError && error.code === 'TIMEOUT') unknown = true;
    if (!retired && page.visible && revision === stamp) emit('failure', error);
  }
  finally { busy.value = unknown; }
}
function hide() { revision++; }
function dispose() { retired = true; hide(); queue.dispose(); }
onHide(hide); onUnload(dispose); onUnmounted(dispose);
</script>
<template>
  <MzView class="crypto-panel">
    <MzText class="crypto-panel__title">安全随机与摘要</MzText>
    <MzText class="crypto-panel__note">只使用系统安全源；SHA-256 保留原任务引擎。扩展按钮核对公开的 SHA-384、SHA-512 和 HMAC 固定向量；没有对应后端时明确不支持。不读取账号凭据、不联网，也不是完整的 SubtleCrypto 实现。</MzText>
    <MzView class="crypto-panel__actions">
      <MzButton class="crypto-panel__capabilities" variant="outline" :disabled="busy" @tap="perform('capabilities')">查询实际能力</MzButton>
      <MzButton class="crypto-panel__random" variant="outline" :disabled="busy" @tap="perform('random')">生成 32 字节</MzButton>
      <MzButton class="crypto-panel__digest" variant="outline" :disabled="busy" @tap="perform('digest')">计算固定文本摘要</MzButton>
      <MzButton class="crypto-panel__vectors" variant="outline" :disabled="busy" @tap="perform('vectors')">核对扩展密码固定向量</MzButton>
    </MzView>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.crypto-panel { display: flex; flex-direction: column; gap: 20rpx; margin-top: 24rpx; padding-top: 32rpx; border-top: 2rpx solid theme.$color-border; }
.crypto-panel__title { font-size: 32rpx; font-weight: 600; color: theme.$color-text; }
.crypto-panel__note { font-size: 24rpx; line-height: 38rpx; color: theme.$color-text-secondary; }
.crypto-panel__actions { display: flex; flex-direction: row; flex-wrap: wrap; gap: 16rpx; }
</style>
