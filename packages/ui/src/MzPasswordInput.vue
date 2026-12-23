<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import { boundedInteger } from './controls.ts';
import { portableSize } from './vant-forms-navigation.ts';
import { useUiConfig } from './ui-config.ts';
const props = withDefaults(defineProps<{ value?: string; length?: number; gutter?: number | string; mask?: boolean; focused?: boolean; info?: string; errorInfo?: string; disabled?: boolean }>(), { value: '', length: 6, gutter: '12rpx', mask: true, focused: false, info: '', errorInfo: '', disabled: undefined });
const emit = defineEmits<{ focus: [] }>();
const config = useUiConfig();
const disabled = computed(() => props.disabled ?? config.value.disabled);
const length = computed(() => boundedInteger(props.length, 6, 1, 12));
const characters = computed(() => Array.from(props.value).slice(0, length.value));
function focus() { if (!disabled.value) emit('focus'); }
</script>
<template><MzView class="mz-password-input" :class="{ 'mz-password-input--disabled': disabled }"><MzView class="mz-password-input__cells" role="button" :aria-disabled="disabled ? 'true' : undefined" :aria-label="(mask ? '密码' : '验证码') + '输入，已输入 ' + characters.length + ' 位，共 ' + length + ' 位'" :accessibility-label="(mask ? '密码' : '验证码') + '输入，已输入 ' + characters.length + ' 位，共 ' + length + ' 位'" @tap="focus"><MzView v-for="index in length" :key="index" class="mz-password-input__cell" :class="{ 'mz-password-input__cell--focus': focused && !disabled && index - 1 === characters.length, 'mz-password-input__cell--error': !!errorInfo }" :style="{ marginLeft: index > 1 ? portableSize(gutter, 0) : '0px' }" aria-hidden="true"><MzView v-if="mask && characters[index - 1]" class="mz-password-input__dot" /><MzText v-else-if="!mask" class="mz-password-input__character">{{ characters[index - 1] || '' }}</MzText><MzView v-if="focused && !disabled && index - 1 === characters.length" class="mz-password-input__cursor" /></MzView></MzView><MzText v-if="errorInfo || info" class="mz-password-input__info" :class="{ 'mz-password-input__info--error': !!errorInfo }" :role="errorInfo ? 'alert' : undefined">{{ errorInfo || info }}</MzText></MzView></template>
<style lang="scss">
@use './theme' as theme;
.mz-password-input { display: flex; flex-direction: column; min-width: 0; }
.mz-password-input__cells { display: flex; flex-direction: row; width: 100%; }
.mz-password-input__cell { display: flex; flex: 1; width: 0; height: 96rpx; position: relative; align-items: center; justify-content: center; border: 1px solid theme.$color-border; border-radius: 16rpx; background-color: theme.$color-surface-muted; box-sizing: border-box; }
.mz-password-input__cell--focus { border-color: theme.$color-primary; background-color: theme.$color-primary-soft; }
.mz-password-input__cell--error { border-color: theme.$color-danger; }
.mz-password-input__dot { width: 14rpx; height: 14rpx; border-radius: 8rpx; background-color: theme.$color-text; }
.mz-password-input__character { color: theme.$color-text; font-size: 36rpx; line-height: 52rpx; font-weight: 600; }
.mz-password-input__cursor { width: 3rpx; height: 36rpx; border-radius: 2rpx; background-color: theme.$color-primary; }
.mz-password-input__info { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 38rpx; margin-top: 20rpx; }
.mz-password-input__info--error { color: theme.$color-danger; }
.mz-password-input--disabled { opacity: .4; }
</style>
