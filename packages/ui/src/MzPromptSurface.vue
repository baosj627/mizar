<script setup lang="ts">
import { ref } from '@mizar/vue';
import { MzView, MzText, MzInput, MzButton } from '@mizar/ui-platform';
import type { PromptOptions } from '../../core/src/interaction.ts';
import MzPopup from './MzPopup.vue';
const props = defineProps<{ prompt: Required<PromptOptions> & { id: number } }>();
const emit = defineEmits<{ confirm: [value: string, id: number]; cancel: [id: number] }>();
const draft = ref(props.prompt.value);
let settled = false;
function confirm() { if (settled || draft.value.length > props.prompt.maxlength) return; settled = true; emit('confirm', draft.value, props.prompt.id); }
function cancel() { if (settled) return; settled = true; emit('cancel', props.prompt.id); }
</script>
<template>
  <MzPopup :model-value="true" :title="prompt.title" placement="center" scope="application" :show-close="false" @close="cancel">
    <MzText v-if="prompt.content" class="mz-prompt__content">{{ prompt.content }}</MzText>
    <MzInput v-model="draft" class="mz-prompt__input" :placeholder="prompt.placeholder" :maxlength="prompt.maxlength" :accessibility-label="prompt.title || prompt.placeholder || '输入内容'" @confirm="confirm" />
    <MzView class="mz-prompt__actions">
      <MzButton class="mz-prompt__cancel" variant="outline" @tap="cancel">{{ prompt.cancelText }}</MzButton>
      <MzButton class="mz-prompt__confirm" @tap="confirm">{{ prompt.confirmText }}</MzButton>
    </MzView>
  </MzPopup>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-prompt__content { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 44rpx; margin-bottom: 32rpx; }
.mz-prompt__input { width: 100%; min-height: 96rpx; }
.mz-prompt__actions { display: flex; flex-direction: row; gap: 24rpx; margin-top: 40rpx; }
.mz-prompt__cancel, .mz-prompt__confirm { flex: 1; min-width: 0; }
</style>
