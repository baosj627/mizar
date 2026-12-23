<script setup lang="ts">
import { MzText } from '@mizar/ui-platform';
const props = withDefaults(defineProps<{ href?: string; text?: string; disabled?: boolean; underline?: boolean }>(), { href: '', text: '', underline: true });
const emit = defineEmits<{ activate: [href: string] }>();
function activate() { if (!props.disabled) emit('activate', props.href); }
</script>
<template><MzText class="mz-link" :class="{ 'mz-link--disabled': disabled, 'mz-link--underline': underline }" role="link" :aria-disabled="disabled ? 'true' : undefined" :aria-label="text || href" :accessibility-label="text || href" @tap="activate"><slot>{{ text || href }}</slot></MzText></template>
<style lang="scss">@use './theme' as theme;.mz-link { color: theme.$color-primary; font-size: 28rpx; line-height: 48rpx; }.mz-link--underline { text-decoration: underline; }.mz-link--disabled { opacity: .4; }</style>
