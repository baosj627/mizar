<script setup lang="ts">
import { computed, onUnmounted, ref, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import type { RegionOption } from '@mizar/core';
import { MzView, MzText, MzButton } from '@mizar/ui-platform';
import MzSelectionPanel from './MzSelectionPanel.vue';
import MzRootPortal from './MzRootPortal.vue';
import MzPopup from './MzPopup.vue';
import MzWheelColumn from './MzWheelColumn.vue';
import { areaSelection, regionPath } from './business.ts';
import type { MzAreaSelection } from './business.ts';
const props = withDefaults(defineProps<{
  modelValue?: string;
  open?: boolean;
  showTrigger?: boolean;
  regions?: RegionOption[];
  loadChildren?: (option: RegionOption, path: RegionOption[]) => Promise<RegionOption[]>;
  columnsNum?: 1 | 2 | 3;
  mode?: 'list' | 'wheel';
  title?: string;
  placeholder?: string;
  columnsPlaceholder?: string[];
  disabled?: boolean;
  loading?: boolean;
  confirmText?: string;
  cancelText?: string;
  /** 弹层底部避让的总高度（逻辑 px，包含自定义底栏的安全区）。 */
  bottomInset?: number;
}>(), { modelValue: '', open: undefined, showTrigger: true, columnsNum: 3, mode: 'list', title: '选择省 / 市 / 区', placeholder: '请选择省 / 市 / 区', columnsPlaceholder: () => ['省份', '城市', '区县'] });
const emit = defineEmits<{ 'update:modelValue': [code: string]; 'update:open': [open: boolean]; change: [value: MzAreaSelection]; confirm: [value: MzAreaSelection]; cancel: [value: MzAreaSelection]; unavailable: [error: unknown] }>();
// The built-in dictionary is offline. Application dictionaries can provide an
// explicit child loader; the component never chooses an endpoint of its own.
let defaults: RegionOption[] | undefined;
const source = computed(() => props.regions ?? (mz.canIUse('getRegionData') ? (defaults ??= mz.getRegionData().options) : []));
function copyRegions(items: RegionOption[]): RegionOption[] {
  return items.map(item => ({ ...item, ...(Array.isArray(item.children) ? { children: copyRegions(item.children) } : {}) }));
}
// Children are cached on a private tree, never on the caller's region objects.
const regions = ref<RegionOption[]>(copyRegions(source.value));
const depth = computed(() => [1, 2, 3].includes(props.columnsNum) ? props.columnsNum : 3);
const selected = computed(() => regionPath(regions.value, props.modelValue).slice(0, depth.value));
const localOpen = ref(false); const draft = ref<string[]>([]); const level = ref(0); let settled = false;
const shown = computed(() => props.open === undefined ? localOpen.value : props.open);
const childLoading = ref(false), loadFailed = ref(false);
const wheelScrolling = ref<boolean[]>([]);
const wheels = computed(() => Array.from({ length: depth.value }, (_, index) => index === 0 ? regions.value : selection.value.selectedOptions[index - 1]?.children ?? []));
const canConfirm = computed(() => !props.disabled && !props.loading && !childLoading.value && !loadFailed.value && complete.value && !wheelScrolling.value.some(Boolean));
let requestVersion = 0;
const selection = computed(() => areaSelection(regions.value, draft.value, depth.value));
const complete = computed(() => selection.value.selectedValues.length === depth.value && selection.value.selectedOptions.every(option => !option.disabled));
const choices = computed(() => level.value === 0 ? regions.value : selection.value.selectedOptions[level.value - 1]?.children ?? []);
const tabs = computed(() => Array.from({ length: depth.value }, (_, index) => selection.value.selectedOptions[index]?.label ?? props.columnsPlaceholder[index] ?? '请选择'));
function invalidateLoad() { requestVersion += 1; childLoading.value = false; loadFailed.value = false; }
function withChildren(items: RegionOption[], path: string[], children: RegionOption[], index = 0): RegionOption[] {
  return items.map(item => item.value !== path[index] ? item : {
    ...item,
    children: index === path.length - 1 ? children : withChildren(item.children ?? [], path, children, index + 1),
  });
}
async function loadCurrentLevel() {
  invalidateLoad();
  const path = selection.value.selectedOptions.slice(0, level.value);
  const parent = path[path.length - 1], loader = props.loadChildren;
  if (!shown.value || settled || props.disabled || props.loading || !loader || !parent || path.some(option => option.disabled) || Array.isArray(parent.children)) return;
  const version = requestVersion;
  childLoading.value = true;
  try {
    const children = await loader(parent, path.slice());
    if (version !== requestVersion || !shown.value || settled) return;
    if (!Array.isArray(children)) throw new TypeError('loadChildren must return region options');
    regions.value = withChildren(regions.value, path.map(option => option.value), copyRegions(children));
  } catch {
    if (version === requestVersion && shown.value && !settled) loadFailed.value = true;
  } finally {
    if (version === requestVersion) childLoading.value = false;
  }
}
async function fillWheelPath(columnIndex?: number) {
  // Fill dependent columns as one draft. Only confirm publishes the leaf value;
  // selecting or scrolling an ancestor never commits a partial business region.
  invalidateLoad();
  if (!shown.value || settled || props.disabled || props.loading) return;
  const version = requestVersion;
  try {
    for (let index = 0; index < depth.value; index++) {
      let path = areaSelection(regions.value, draft.value, depth.value).selectedOptions.slice(0, index);
      const parent = path[index - 1];
      let siblings = index === 0 ? regions.value : parent?.children;
      if (index > 0 && !siblings && parent && props.loadChildren && !path.some(item => item.disabled)) {
        childLoading.value = true;
        const loaded = await props.loadChildren(parent, path.slice());
        if (version !== requestVersion || !shown.value || settled) return;
        if (!Array.isArray(loaded)) throw new TypeError('loadChildren must return region options');
        siblings = copyRegions(loaded);
        regions.value = withChildren(regions.value, path.map(item => item.value), siblings);
      }
      if (version !== requestVersion) return;
      const option = siblings?.find(item => item.value === draft.value[index]) ?? siblings?.find(item => !item.disabled) ?? siblings?.[0];
      if (!option) { draft.value = draft.value.slice(0, index); break; }
      if (draft.value[index] !== option.value) draft.value = [...draft.value.slice(0, index), option.value];
      if (option.disabled) { draft.value = draft.value.slice(0, index + 1); break; }
    }
    if (columnIndex !== undefined) emit('change', areaSelection(regions.value, draft.value, depth.value, columnIndex));
  } catch {
    if (version === requestVersion && shown.value && !settled) loadFailed.value = true;
  } finally {
    if (version === requestVersion) childLoading.value = false;
  }
}
function wheelSelect(index: number, option: RegionOption) {
  if (settled || !shown.value || props.disabled || props.loading || childLoading.value || option.disabled || !wheels.value[index]?.includes(option)) return;
  if (draft.value[index] === option.value) return;
  draft.value = [...draft.value.slice(0, index), option.value];
  wheelScrolling.value = wheelScrolling.value.map((busy, column) => column <= index && busy);
  void fillWheelPath(index);
}
function setWheelScrolling(index: number, value: boolean) {
  const flags = [...wheelScrolling.value]; flags[index] = value; wheelScrolling.value = flags;
}
function retryLoad() { return props.mode === 'wheel' ? fillWheelPath() : loadCurrentLevel(); }
function reset() {
  invalidateLoad();
  draft.value = selected.value.map(item => item.value);
  level.value = Math.min(draft.value.length, depth.value - 1);
  settled = false;
  wheelScrolling.value = [];
  if (shown.value) void retryLoad();
}
watch(shown, value => { if (value) reset(); else { invalidateLoad(); localOpen.value = false; } }, { immediate: true, flush: 'sync' });
watch(() => [props.regions, props.loadChildren], () => {
  invalidateLoad();
  regions.value = copyRegions(source.value);
  if (shown.value) reset();
}, { deep: true, flush: 'sync' });
watch(() => [props.columnsNum, props.mode, props.modelValue, props.disabled, props.loading], () => {
  invalidateLoad();
  if (shown.value) reset();
}, { flush: 'sync' });
onUnmounted(invalidateLoad);
function open() {
  if (props.disabled || props.loading || shown.value) return;
  if (props.open === undefined) localOpen.value = true;
  emit('update:open', true);
}
function select(option: RegionOption) {
  if (settled || !shown.value || props.disabled || props.loading || childLoading.value || option.disabled || !choices.value.includes(option) || selection.value.selectedOptions.slice(0, level.value).some(item => item.disabled)) return;
  const column = level.value;
  draft.value = [...draft.value.slice(0, column), option.value];
  emit('change', areaSelection(regions.value, draft.value, depth.value, column));
  if (column < depth.value - 1) level.value += 1;
  void loadCurrentLevel();
}
function setLevel(index: number) {
  if (!settled && !props.disabled && !props.loading && Number.isInteger(index) && index >= 0 && index < depth.value && index <= selection.value.selectedValues.length) {
    level.value = index;
    void loadCurrentLevel();
  }
}
function close() { invalidateLoad(); localOpen.value = false; emit('update:open', false); }
function confirm() {
  if (settled || !shown.value || !canConfirm.value) return;
  settled = true;
  const value = selection.value;
  // Close first: a controlled model update must not re-open/reset a settled draft.
  close();
  emit('update:modelValue', value.selectedValues[value.selectedValues.length - 1]);
  emit('confirm', value);
}
function cancel() { if (settled || !shown.value) return; settled = true; const value = selection.value; close(); emit('cancel', value); }
defineExpose({ open, confirm, getSelectedOptions: () => shown.value ? selection.value.selectedOptions.slice() : selected.value.slice() });
</script>
<template>
  <MzView class="mz-area">
    <MzButton v-if="showTrigger" class="mz-area__trigger" variant="outline" :disabled="disabled || loading" @tap="open">{{ loading ? '地区数据加载中…' : selected.length ? selected.map(item => item.label).join(' / ') : placeholder }}</MzButton>
    <MzRootPortal v-if="shown" :model-value="shown" @close="cancel" @unavailable="close(); emit('unavailable',$event)">
      <MzPopup v-if="mode === 'wheel'" :model-value="shown" :title="title" :show-close="false" :bottom-inset="bottomInset" @close="cancel">
        <MzView class="mz-area__wheels">
          <MzWheelColumn v-for="(column,index) in wheels" :key="index" :options="column" :model-value="draft[index]"
            :first="index === 0" :last="index === wheels.length - 1"
            :label="columnsPlaceholder[index]" :disabled="disabled || loading || childLoading"
            :loading="loading || childLoading && !column.length"
            @change="wheelSelect(index,$event)" @scrolling="setWheelScrolling(index,$event)" />
        </MzView>
        <MzView v-if="loadFailed" class="mz-area__load-error"><MzText class="mz-area__summary">地区加载失败，请重试</MzText><MzButton class="mz-area__retry" size="small" variant="outline" @tap="retryLoad">重新加载</MzButton></MzView>
        <MzText v-else class="mz-area__summary">{{ loading || childLoading ? '加载中…' : selection.selectedOptions.length ? selection.selectedOptions.map(item => item.label).join(' / ') : '暂无可选地区' }}</MzText>
        <MzView class="mz-area__actions">
          <MzButton class="mz-area__action mz-area__cancel" variant="outline" @tap="cancel">{{ cancelText || '取消' }}</MzButton>
          <MzButton class="mz-area__action" :disabled="!canConfirm" @tap="confirm">{{ confirmText || '确认' }}</MzButton>
        </MzView>
      </MzPopup>
      <MzSelectionPanel v-else :open="shown" :title="title" :bottom-inset="bottomInset" :item-count="choices.length" :scroll-key="level" :confirm-disabled="disabled || loading || childLoading || loadFailed || !complete" :confirm-text="confirmText" :cancel-text="cancelText" @confirm="confirm" @cancel="cancel">
        <template #heading>
          <MzView class="mz-selection__tabs">
            <MzView v-for="(label,index) in tabs" :key="index" class="mz-selection__tab mz-area__level" :class="{ 'mz-selection__tab--active': level === index }" role="tab" :aria-selected="level === index ? 'true' : 'false'" :accessibility-label="label" @tap="setLevel(index)"><MzText class="mz-selection__tab-text">{{ label }}</MzText></MzView>
          </MzView>
        </template>
        <MzView v-for="option in choices" :key="option.value" class="mz-selection__row mz-area__option" :class="{ 'mz-selection__row--selected': draft[level] === option.value, 'mz-selection__row--disabled': disabled || loading || childLoading || option.disabled }" role="radio" :aria-checked="draft[level] === option.value ? 'true' : 'false'" :aria-disabled="disabled || loading || childLoading || option.disabled ? 'true' : undefined" :accessibility-label="option.description ? option.label + '，' + option.description : option.label" @tap="select(option)">
          <MzView class="mz-area__option-text"><MzText class="mz-selection__label">{{ option.label }}</MzText><MzText v-if="option.description" class="mz-area__description">{{ option.description }}</MzText></MzView>
          <MzText v-if="draft[level] === option.value" class="mz-selection__mark">✓</MzText>
        </MzView>
        <MzView v-if="loadFailed" class="mz-area__load-error"><MzText class="mz-selection__empty">地区加载失败，请重试</MzText><MzButton class="mz-area__retry" variant="outline" :disabled="disabled || loading" @tap="retryLoad">重新加载</MzButton></MzView>
        <MzText v-else-if="!choices.length" class="mz-selection__empty">{{ loading || childLoading ? '加载中…' : '暂无地区选项' }}</MzText>
        <template #hint>{{ complete ? selection.selectedOptions.map(item => item.label).join(' / ') : '依次选择地区后确认；取消不会修改已选地区' }}</template>
      </MzSelectionPanel>
    </MzRootPortal>
  </MzView>
</template>
<style lang="scss">
@use './theme' as theme;
.mz-area { width: 100%; display: flex; flex-direction: column; }
.mz-area__trigger { width: 100%; }
.mz-area__wheels { display: flex; flex-direction: row; min-width: 0; flex-shrink: 0; }
.mz-area__summary { font-size: 26rpx; line-height: 40rpx; color: theme.$color-text-secondary; text-align: center; }
.mz-area__actions { display: flex; flex-direction: row; flex-shrink: 0; margin-top: 8rpx; }
.mz-area__action { width: 0; flex: 1; }
.mz-area__cancel { margin-right: 20rpx; }
.mz-area__option-text { flex: 1; min-width: 0; display: flex; flex-direction: column; }
.mz-area__description { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 36rpx; }
.mz-area__load-error { display: flex; flex-direction: column; align-items: center; padding-bottom: 24rpx; }
.mz-area__retry { width: 240rpx; }
</style>
