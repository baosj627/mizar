<script setup lang="ts">
import CapabilityIcon from '../CapabilityIcon.vue';
import mark from '../../assets/brand/mizar-mark.png';
import { componentExampleCaption, componentExamples } from '../../component-catalog.ts';
import type { ComponentCategory } from '../../component-catalog.ts';
import { componentIconName } from '../../component-icons.ts';
defineProps<{ busy?: boolean; notice?: string }>();
const emit = defineEmits<{ open: [category: ComponentCategory, example: string] }>();
const selected = ref('popular'), query = ref('');
const categories = [{ id: 'popular', label: '常用' }, { id: 'foundation', label: '基础' }, { id: 'form', label: '表单' }, { id: 'selection', label: '选择' }, { id: 'feedback', label: '反馈' }, { id: 'display', label: '展示' }, { id: 'navigation', label: '导航' }, { id: 'business', label: '业务' }, { id: 'extended', label: '扩展' }];
const popular = ['button', 'container', 'form-basic', 'modal', 'slider', 'rate', 'swiper', 'video', 'tabs', 'calendar', 'state'];
const items = computed(() => componentExamples.filter(item => (selected.value === 'popular' ? popular.includes(item.id) : item.category === selected.value) && (item.title + ' ' + item.components.join(' ')).toLowerCase().includes(query.value.trim().toLowerCase())));
function iconTone(category: ComponentCategory) { return ({ foundation: 'coral', form: 'violet', selection: 'blue', feedback: 'coral', display: 'blue', navigation: 'violet', business: 'gold', extended: 'gold' } as const)[category]; }
</script>
<template>
  <MzView class="component-catalog">
    <MzView class="component-catalog__brand"><MzImage :src="mark" alt="" mode="aspectFit" class="component-catalog__mark" /><MzText class="component-catalog__brand-name">Mizar·开阳</MzText></MzView>
    <MzText class="component-catalog__title">组件</MzText>
    <MzView class="component-catalog__search"><CapabilityIcon name="search" :size="18" /><MzInput v-model="query" class="component-catalog__input" placeholder="搜索组件" aria-label="搜索组件" :style="{ borderWidth: '0rpx', backgroundColor: 'transparent', padding: '0rpx', minHeight: '80rpx', height: '80rpx' }" /></MzView>
    <MzView class="component-catalog__categories" role="tablist" aria-label="组件分类"><MzView v-for="category in categories" :key="category.id" class="component-catalog__category" :class="{ 'component-catalog__category--active': category.id === selected }" role="tab" :aria-label="category.label" :aria-selected="category.id === selected ? 'true' : 'false'" :accessibility-label="category.label" @tap="selected = category.id"><MzText class="component-catalog__category-label" :class="{ 'component-catalog__category-label--active': category.id === selected }">{{ category.label }}</MzText></MzView></MzView>
    <MzView class="component-catalog__list">
      <MzView v-for="item in items" :key="item.id" class="component-catalog__card" :data-example="item.id" role="button" :aria-label="item.title" :accessibility-label="item.title" :aria-disabled="busy ? 'true' : undefined" @tap="!busy && emit('open', item.category, item.id)">
        <MzView class="component-catalog__icon" :class="'component-catalog__icon--' + iconTone(item.category)"><CapabilityIcon :name="componentIconName(item.id)" :size="24" /></MzView>
        <MzView class="component-catalog__copy"><MzText class="component-catalog__label">{{ item.title }}</MzText><MzText class="component-catalog__component">{{ componentExampleCaption(item) }}</MzText></MzView>
        <CapabilityIcon name="chevron" :size="14" class="component-catalog__chevron" />
      </MzView>
    </MzView>
    <MzText v-if="!items.length" class="component-catalog__notice">没有找到，换个名字试试</MzText>
    <MzText v-if="notice" class="component-catalog__notice" role="status">{{ notice }}</MzText>
  </MzView>
</template>
<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.component-catalog { display: flex; flex-direction: column; width: 100%; padding-top: 16rpx; }
.component-catalog__brand { display: flex; flex-direction: row; align-items: center; min-height: 64rpx; margin-bottom: 24rpx; }
.component-catalog__mark { width: 60rpx; height: 40rpx; margin-right: 12rpx; flex-shrink: 0; }
.component-catalog__brand-name { color: theme.$color-text; font-size: 28rpx; line-height: 40rpx; font-weight: 700; }
.component-catalog__title { color: theme.$color-text; font-size: 44rpx; line-height: 60rpx; font-weight: 700; }
.component-catalog__search { display: flex; flex-direction: row; align-items: center; height: 80rpx; border-radius: 24rpx; background-color: theme.$color-surface; padding: 0 24rpx; margin-top: 24rpx; }
.component-catalog__input { flex: 1; min-width: 0; margin-left: 16rpx; font-size: 28rpx; }
.component-catalog__categories { display: flex; flex-direction: row; flex-wrap: wrap; gap: 12rpx; margin-top: 24rpx; margin-bottom: 28rpx; }
.component-catalog__category { display: flex; align-items: center; justify-content: center; min-width: 0; min-height: 64rpx; padding: 12rpx 24rpx; border-radius: 18rpx; background-color: theme.$color-surface; box-sizing: border-box; }
.component-catalog__category-label { font-size: 26rpx; line-height: 40rpx; color: theme.$color-text-secondary; }
.component-catalog__category--active { background-color: theme.$color-primary; }
.component-catalog__category-label--active { color: theme.$color-on-primary; font-weight: 600; }
.component-catalog__list { display: flex; flex-direction: column; width: 100%; }
.component-catalog__card { display: flex; flex-direction: row; align-items: center; width: 100%; min-height: 132rpx; min-width: 0; padding: 20rpx 24rpx; margin-bottom: 16rpx; border-radius: demo.$radius; background-color: theme.$color-surface; box-sizing: border-box; }
.component-catalog__icon { display: flex; align-items: center; justify-content: center; width: 64rpx; height: 64rpx; border-radius: 18rpx; flex-shrink: 0; margin-right: 20rpx; }
.component-catalog__icon--coral { background-color: #fff2f1; }
.component-catalog__icon--violet { background-color: #f5f0ff; }
.component-catalog__icon--blue { background-color: #eef6ff; }
.component-catalog__icon--gold { background-color: #fff7ec; }
.component-catalog__copy { display: flex; flex-direction: column; flex: 1; min-width: 0; }
.component-catalog__label { width: 100%; min-width: 0; font-size: 28rpx; line-height: 40rpx; color: theme.$color-text; font-weight: 600; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.component-catalog__component { width: 100%; min-width: 0; margin-top: 4rpx; font-size: 22rpx; line-height: 32rpx; color: theme.$color-text-muted; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.component-catalog__chevron { flex-shrink: 0; margin-left: 16rpx; }
.component-catalog__notice { font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; margin-top: 28rpx; }
</style>
