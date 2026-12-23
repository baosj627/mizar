<script setup lang="ts">
import { describeDemoResult } from './demo-result-summary.ts';
import { serializeDetailResult, detailJsonPreview } from '../../detail-result.ts';
const props = defineProps<{ value: unknown; summary?: string; title?: string }>();
const expanded = ref(false);
const description = computed(() => describeDemoResult(props.value, props.summary));
const technical = computed(() => expanded.value ? serializeDetailResult(props.value) : null);
const preview = computed(() => detailJsonPreview(technical.value?.text ?? '', true));
watch(() => props.value, () => { expanded.value = false; });
</script>
<template>
  <MzView class="demo-result" :class="'demo-result--' + description.kind" role="status">
    <MzText class="demo-result__title">{{ title || (description.kind === 'unavailable' ? '当前环境不可用' : description.kind === 'error' ? '这次没有完成' : '体验结果') }}</MzText>
    <MzText class="demo-result__summary">{{ description.message }}</MzText>
    <MzView v-if="description.rows.length" class="demo-result__rows"><MzView v-for="row in description.rows" :key="row.label" class="demo-result__row"><MzText class="demo-result__label">{{ row.label }}</MzText><MzText class="demo-result__value" :selectable="true">{{ row.value }}</MzText></MzView></MzView>
    <MzButton class="demo-result__toggle" variant="text" size="small" :aria-expanded="expanded ? 'true' : 'false'" @tap="expanded = !expanded">{{ expanded ? '收起开发详情' : '查看开发详情' }}</MzButton>
    <MzText v-if="expanded" class="demo-result__technical" :selectable="true">{{ technical?.text ? preview.text : '这项操作没有可显示的数据。' }}</MzText>
    <slot v-if="expanded" name="details" />
    <MzText v-if="expanded && preview.truncated" class="demo-result__note">这里只展示部分开发数据，功能结果没有被修改。</MzText>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
.demo-result{display:flex;flex-direction:column;width:100%;min-width:0;box-sizing:border-box;padding:28rpx;border-radius:24rpx;background:#faf7f6;margin-top:24rpx;}
.demo-result--error,.demo-result--unavailable{background:#fff3ed;}.demo-result__title{font-size:28rpx;font-weight:600;color:theme.$color-text;}.demo-result__summary,.demo-result__note{font-size:24rpx;line-height:40rpx;color:theme.$color-text-secondary;margin-top:12rpx;}
.demo-result__rows{display:flex;flex-direction:column;gap:12rpx;margin-top:20rpx;}.demo-result__row{display:flex;flex-direction:row;gap:24rpx;min-width:0;}.demo-result__label{font-size:24rpx;line-height:40rpx;color:theme.$color-text-secondary;flex-shrink:0;}.demo-result__value{font-size:24rpx;line-height:40rpx;color:theme.$color-text;flex:1;min-width:0;word-break:break-all;}.demo-result__toggle{align-self:flex-start;margin-top:16rpx;}.demo-result__technical{font-family:monospace;font-size:22rpx;line-height:38rpx;white-space:pre-wrap;word-break:break-all;color:theme.$color-text-secondary;margin-top:16rpx;}
</style>
