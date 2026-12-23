<script setup lang="ts">
import { computed, watch } from '@mizar/vue';
import { MizarError } from '@mizar/core';
import { MzView, MzText } from '@mizar/ui-platform';
import { cssLength } from './length.ts';
import type { MzLength } from './length.ts';
import { qrCodeMatrix } from './qrcode.ts';
import type { MzQRCodeErrorCorrectionLevel } from './qrcode.ts';

const props = withDefaults(defineProps<{
  value?: string;
  size?: MzLength;
  color?: string;
  backgroundColor?: string;
  errorCorrectionLevel?: MzQRCodeErrorCorrectionLevel;
  label?: string;
}>(), { value: '', size: '400rpx', color: '#242629', backgroundColor: '#ffffff', errorCorrectionLevel: 'M', label: '二维码' });
const emit = defineEmits<{ error: [error: MizarError] }>();
const quietZone = 4;
const encoded = computed(() => {
  try {
    if (typeof props.value !== 'string') throw new MizarError('INVALID_ARGUMENT', '二维码内容需要是字符串');
    return { matrix: props.value.length ? qrCodeMatrix(props.value, props.errorCorrectionLevel) : undefined, error: undefined };
  } catch (error) {
    return { matrix: undefined, error: error instanceof MizarError ? error : new MizarError('INVALID_ARGUMENT', '二维码内容无效', { cause: error }) };
  }
});
const presentation = computed(() => {
  let size = '400rpx', color = '#242629', backgroundColor = '#ffffff';
  try {
    size = cssLength(props.size, 200, 32, 2048);
    if (!/^#[0-9a-f]{6}$/i.test(props.color) || !/^#[0-9a-f]{6}$/i.test(props.backgroundColor)) {
      throw new MizarError('INVALID_ARGUMENT', '二维码颜色需要使用不透明的 #RRGGBB 格式');
    }
    color = props.color; backgroundColor = props.backgroundColor;
    if (encoded.value.error) throw encoded.value.error;
    return { size, color, backgroundColor, matrix: encoded.value.matrix, error: undefined };
  } catch (error) {
    const failure = error instanceof MizarError ? error : new MizarError('INVALID_ARGUMENT', '二维码参数无效', { cause: error });
    return { size, color, backgroundColor, matrix: undefined, error: failure };
  }
});

// Combine contiguous dark modules into rectangles. The same native-safe views
// render on every target without a canvas, image request or file permission.
const blocks = computed(() => {
  const matrix = presentation.value.matrix;
  if (!matrix) return [];
  const total = matrix.count + quietZone * 2;
  const result: { key: string; left: string; top: string; width: string; height: string }[] = [];
  const percent = (units: number) => `${units / total * 100}%`;
  for (let y = 0; y < matrix.count; y++) {
    for (let x = 0; x < matrix.count;) {
      if (!matrix.modules[y]![x]) { x++; continue; }
      const start = x;
      while (x < matrix.count && matrix.modules[y]![x]) x++;
      result.push({ key: `${y}-${start}`, left: percent(start + quietZone), top: percent(y + quietZone), width: percent(x - start), height: percent(1) });
    }
  }
  return result;
});
watch(() => presentation.value.error, error => { if (error) emit('error', error); }, { immediate: true });
</script>

<template>
  <MzView class="mz-qrcode" :style="{ width: presentation.size, height: presentation.size, backgroundColor: presentation.backgroundColor }" role="img" :aria-label="label" :accessibility-label="label" :accessibility-element="true">
    <MzView v-for="block in blocks" :key="block.key" class="mz-qrcode__module" :style="{ left: block.left, top: block.top, width: block.width, height: block.height, backgroundColor: presentation.color }" aria-hidden="true" :accessibility-element="false" :event-through="true" />
    <MzText v-if="!presentation.matrix" class="mz-qrcode__empty" aria-hidden="true">{{ presentation.error ? '无法生成二维码' : '暂无二维码' }}</MzText>
  </MzView>
</template>

<style lang="scss">
@use './theme' as theme;
.mz-qrcode { position: relative; display: flex; align-items: center; justify-content: center; flex-shrink: 0; overflow: hidden; }
.mz-qrcode__module { position: absolute; }
.mz-qrcode__empty { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 36rpx; }
</style>
