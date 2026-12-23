<script setup lang="ts">
import { computed } from '@mizar/vue';
import { MzView, MzText } from '@mizar/ui-platform';
import MzAnchoredPanel from './MzAnchoredPanel.vue';
import MzIcon from './MzIcon.vue';
import { uiMeasureId } from './use-ui-measurement.ts';
import type { MzPopoverAction } from './feedback-display.ts';
import type { MzIconName } from './layout.ts';
import { useUiConfig } from './ui-config.ts';
const props = withDefaults(defineProps<{ modelValue?: boolean; actions?: MzPopoverAction[]; placement?: 'top' | 'bottom' | 'auto'; align?: 'start' | 'end'; theme?: 'light' | 'dark'; closeOnClickAction?: boolean; actionsDirection?: 'vertical' | 'horizontal'; panelWidth?: number }>(), { modelValue: false, actions: () => [], placement: 'bottom', align: 'start', theme: 'light', closeOnClickAction: true, actionsDirection: 'vertical', panelWidth: 180 });
const emit = defineEmits<{ 'update:modelValue': [value: boolean]; select: [action: MzPopoverAction, index: number]; close: [reason: string]; unavailable: [error: unknown] }>();
const config = useUiConfig(), anchorId = uiMeasureId('popover-reference'); const actions = computed(() => props.actions.filter(action => action && typeof action.text === 'string').slice(0, 30));
function close(reason: string) { if (props.modelValue) { emit('update:modelValue', false); emit('close', reason); } }
function select(action: MzPopoverAction, index: number) { if (!props.modelValue || action.disabled || config.value.disabled) return; emit('select', action, index); if (props.closeOnClickAction) close('select'); }
</script>
<template><MzView :id="anchorId" class="mz-popover__reference" :flatten="false" @tap="emit('update:modelValue', !modelValue)"><slot name="reference" /></MzView><MzAnchoredPanel :model-value="modelValue" :anchor-id="anchorId" :anchor-root-id="anchorId" :placement="placement" :align="align" :panel-width="panelWidth" :max-height="420" @close="close" @unavailable="emit('unavailable', $event)"><MzView class="mz-popover__content" :class="'mz-popover__content--' + actionsDirection" :style="{ backgroundColor: theme === 'dark' ? '#25282e' : config.theme.surface }"><slot><MzView v-for="(action, index) in actions" :key="index" class="mz-popover__action" :class="{ 'mz-popover__action--disabled': action.disabled }" role="menuitem" :aria-disabled="action.disabled ? 'true' : undefined" :aria-label="action.text" @tap="select(action, index)"><MzIcon v-if="action.icon" :name="(action.icon as MzIconName)" :color="theme === 'dark' ? '#ffffff' : config.theme.text" /><MzText class="mz-popover__text" :style="{ color: action.color || (theme === 'dark' ? '#ffffff' : config.theme.text) }">{{ action.text }}</MzText></MzView></slot></MzView></MzAnchoredPanel></template>
<style lang="scss">.mz-popover__reference { align-self: flex-start; }.mz-popover__content { border-radius: 24rpx; display: flex; flex-direction: column; overflow: hidden; }.mz-popover__content--horizontal { flex-direction: row; }.mz-popover__action { display: flex; flex-direction: row; align-items: center; justify-content: center; min-height: 96rpx; min-width: 120rpx; padding: 24rpx 32rpx; box-sizing: border-box; }.mz-popover__text { font-size: 28rpx; line-height: 48rpx; margin-left: 8rpx; }.mz-popover__action--disabled { opacity: .4; }</style>
