<script setup lang="ts">
import type { MizarError } from '@mizar/core';

const previewUrl = 'https://baosj627.github.io/mizar/';
const text = ref(previewUrl);
const errorMessage = ref('');
const variants = [
  { value: '小而清晰 · Mizar', size: '240rpx', color: '#242629', backgroundColor: '#ffffff', name: '240rpx · 黑白' },
  { value: 'Mizar · 开阳', size: '320rpx', color: '#b83a4a', backgroundColor: '#fff6f3', name: '320rpx · 珊瑚' },
] as const;

watch(text, () => { errorMessage.value = ''; });
function showError(error: MizarError) { errorMessage.value = error.message; }
</script>

<template>
  <MzView class="qrcode-demo">
    <MzView class="qrcode-demo__card">
      <MzText class="qrcode-demo__heading">基础用法</MzText>
      <MzText class="qrcode-demo__hint">扫一扫，打开 Mizar H5 体验版。</MzText>
      <MzView class="qrcode-demo__preview">
        <MzQRCode :value="previewUrl" size="400rpx" label="Mizar H5 体验版二维码" />
      </MzView>
      <MzText class="qrcode-demo__caption">{{ previewUrl }}</MzText>
    </MzView>

    <MzView class="qrcode-demo__card">
      <MzText class="qrcode-demo__heading">内容变化，二维码跟着更新</MzText>
      <MzInput v-model="text" class="qrcode-demo__input" :maxlength="512" placeholder="输入网址或文字" accessibility-label="二维码内容" />
      <MzView class="qrcode-demo__actions">
        <MzButton size="small" @tap="text = '你好，开阳！让一份页面连接多端。'">中文文本</MzButton>
        <MzButton size="small" variant="text" @tap="text = previewUrl">恢复网址</MzButton>
      </MzView>
      <MzView class="qrcode-demo__preview">
        <MzQRCode :value="text" size="400rpx" label="自定义内容二维码" error-correction-level="M" @error="showError" />
      </MzView>
      <MzText v-if="errorMessage" class="qrcode-demo__error" role="status">{{ errorMessage }}</MzText>
      <MzText v-else class="qrcode-demo__hint">修改上方内容，扫码即可读取新的文字或网址。</MzText>
    </MzView>

    <MzView class="qrcode-demo__card">
      <MzText class="qrcode-demo__heading">颜色与尺寸</MzText>
      <MzView class="qrcode-demo__variants">
        <MzView v-for="variant in variants" :key="variant.name" class="qrcode-demo__variant">
          <MzQRCode :value="variant.value" :size="variant.size" :color="variant.color" :background-color="variant.backgroundColor" :label="variant.name + '二维码'" />
          <MzText class="qrcode-demo__variant-label">{{ variant.name }}</MzText>
        </MzView>
      </MzView>
      <MzText class="qrcode-demo__hint">深色图案配浅色背景，扫码更清晰；四周留白也会随二维码一起生成。</MzText>
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;

.qrcode-demo { display: flex; flex-direction: column; width: 100%; min-width: 0; }
.qrcode-demo__card { @include demo.card; margin-bottom: demo.$section-gap; }
.qrcode-demo__heading { @include demo.title; margin-bottom: 16rpx; }
.qrcode-demo__hint { @include demo.hint; }
.qrcode-demo__preview { display: flex; flex-direction: column; align-items: center; padding: 24rpx 0; }
.qrcode-demo__caption { color: theme.$color-text-muted; font-size: 24rpx; line-height: 36rpx; text-align: center; }
.qrcode-demo__input { margin-top: 4rpx; background-color: demo.$canvas; border-width: 0; }
.qrcode-demo__actions { display: flex; flex-direction: row; align-items: center; flex-wrap: wrap; gap: 12rpx; margin-top: 20rpx; }
.qrcode-demo__error { color: theme.$color-danger; font-size: 24rpx; line-height: 36rpx; }
.qrcode-demo__variants { display: flex; flex-direction: row; flex-wrap: wrap; justify-content: center; align-items: flex-end; gap: 24rpx; margin: 8rpx 0 24rpx; }
.qrcode-demo__variant { display: flex; flex-direction: column; align-items: center; min-width: 0; }
.qrcode-demo__variant-label { color: theme.$color-text-secondary; font-size: 22rpx; line-height: 32rpx; margin-top: 12rpx; }
</style>
