<script setup lang="ts">
import type { LoadingLease } from '@mizar/core';
import type { FormRules } from '@mizar/ui';
import CapabilityIcon from '../CapabilityIcon.vue';
import AdvancedControlsPanel from './AdvancedControlsPanel.vue';

type ComponentCategory = 'foundation' | 'form' | 'selection' | 'feedback' | 'display' | 'navigation' | 'business' | 'extended';
const props = defineProps<{ active: boolean; initialCategory?: ComponentCategory; example?: string; componentNames?: readonly string[]; selection: { option: string; date: string; path: string; range: string; filter: string } }>();
const emit = defineEmits<{ 'open-popup': []; 'open-action-sheet': []; 'open-top-tips': []; 'open-floating': []; 'open-selection': [kind: 'option' | 'date' | 'path' | 'range' | 'filter'] }>();
const selected = ref<ComponentCategory>('foundation');
const focused = computed(() => props.example !== undefined);
const detailsOpen = ref(false);
const buttonVariant = ref<'primary' | 'outline' | 'text'>('primary');
const buttonDisabled = ref(false);
const buttonLoading = ref(false);
const buttonVariants = [{ value: 'primary', label: '主要' }, { value: 'outline', label: '描边' }, { value: 'text', label: '文字' }];
function shows(id: string, category: ComponentCategory) {
  return props.active && (focused.value ? props.example === id : selected.value === category);
}
const filters = [
  { id: 'foundation' as const, label: '基础' },
  { id: 'form' as const, label: '表单' },
  { id: 'selection' as const, label: '选择' },
  { id: 'feedback' as const, label: '反馈' },
  { id: 'extended' as const, label: '扩展' },
];
watch(() => props.initialCategory, value => { selected.value = filters.find(item => item.id === value)?.id ?? 'foundation'; }, { immediate: true });
const showForm = computed(() => shows('form-basic', 'form') || (!focused.value && props.active && selected.value === 'foundation'));
const showFeedback = computed(() => props.active && (focused.value ? ['toast', 'loading-overlay', 'modal', 'popup', 'action-sheet', 'top-tips', 'fab'].includes(props.example!) : selected.value === 'feedback'));
const name = ref('我的 Mizar 应用');
const reminder = ref(true);
const agreed = ref(false);
const formRef = ref<InstanceType<typeof MzForm> | null>(null);
const formModel = computed(() => ({ name: name.value, agreed: agreed.value }));
const formRules: FormRules = { name: [{ required: true, message: '请先填写应用名称。' }, { max: 32, message: '应用名称最多 32 个字。' }], agreed: { required: true, message: '请先勾选同意本地演示说明。' } };
const sampleSearch = ref('');
const sampleMode = ref<string | number>('standard');
const sampleCount = ref(1);
const sampleNote = ref('');
const searchResult = ref('');
const sampleStatus = ref<'empty' | 'error'>('empty');
const restoring = ref(true);
const saving = ref(false);
const formMessage = ref('');
const formError = ref(false);
const feedbackMessage = ref('');
const feedbackError = ref(false);
const loadingBusy = ref(false);
const modalBusy = ref(false);
const storageKey = 'demo.form';
let alive = true;
let formRestoreStarted = false;
let loadingVersion = 0;
let loadingLease: LoadingLease | undefined;
let loadingTimer: ReturnType<typeof setTimeout> | undefined;

function describeError(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
function reportFeedback(message: string, error = false) {
  if (!alive) return;
  feedbackMessage.value = message;
  feedbackError.value = error;
}
async function restoreForm() {
  if (formRestoreStarted || !showForm.value || !alive) return;
  formRestoreStarted = true;
  try {
    const value = await mz.getStorage<unknown>(storageKey);
    if (!alive || value === null) return;
    if (typeof value !== 'object' || Array.isArray(value)) throw new Error('已保存的表单格式不正确，请重新保存。');
    const saved = value as Record<string, unknown>;
    if (typeof saved.name !== 'string' || !saved.name.trim() || typeof saved.reminder !== 'boolean' || typeof saved.agreed !== 'boolean') {
      throw new Error('已保存的表单格式不正确，请重新保存。');
    }
    name.value = saved.name;
    reminder.value = saved.reminder;
    agreed.value = saved.agreed;
    formMessage.value = '已恢复上次保存的本地表单。';
  } catch (error) {
    if (alive) {
      formMessage.value = `读取未完成：${describeError(error)}`;
      formError.value = true;
    }
  } finally {
    if (alive) restoring.value = false;
  }
}

async function saveForm() {
  if (saving.value || restoring.value || !props.active) return;
  formError.value = false;
  saving.value = true;
  formMessage.value = '';
  try {
    const validation = await formRef.value?.validate();
    if (!alive || !props.active) return;
    if (validation && !validation.valid) {
      formError.value = true;
      formMessage.value = Object.values(validation.errors)[0] || '表单已变化，请重试。';
      return;
    }
    const trimmedName = name.value.trim();
    if (!trimmedName || !agreed.value) {
      formError.value = true;
      formMessage.value = !trimmedName ? '请先填写应用名称。' : '请先勾选同意本地演示说明。';
      return;
    }
    await mz.setStorage(storageKey, { name: trimmedName, reminder: reminder.value, agreed: agreed.value });
    if (alive) {
      name.value = trimmedName;
      formMessage.value = '已保存到本地，重新打开仍会保留。';
    }
  } catch (error) {
    if (alive) {
      formError.value = true;
      formMessage.value = `保存未完成：${describeError(error)}`;
    }
  } finally {
    if (alive) saving.value = false;
  }
}

async function showToast(label = 'Toast 提示已显示') {
  if (!props.active) return;
  try {
    await mz.showToast({ title: label, duration: 1400 });
    reportFeedback(label);
  } catch (error) { reportFeedback(`提示未完成：${describeError(error)}`, true); }
}

async function stopLoading(completed = false) {
  loadingVersion += 1;
  if (loadingTimer !== undefined) clearTimeout(loadingTimer);
  loadingTimer = undefined;
  const lease = loadingLease;
  loadingLease = undefined;
  if (alive) loadingBusy.value = false;
  if (!lease) return;
  try {
    await mz.hideLoading(lease);
    if (completed) reportFeedback('Loading 演示结束；未发送网络请求。');
  } catch (error) { reportFeedback(`关闭 Loading 未完成：${describeError(error)}`, true); }
}

async function showLoading() {
  if (loadingBusy.value || !props.active) return;
  const version = ++loadingVersion;
  loadingBusy.value = true;
  try {
    const lease = await mz.showLoading({ title: '加载中' });
    if (!alive || !props.active || version !== loadingVersion) {
      await mz.hideLoading(lease);
      return;
    }
    loadingLease = lease;
    loadingTimer = setTimeout(() => { void stopLoading(true); }, 800);
  } catch (error) {
    reportFeedback(`Loading 未完成：${describeError(error)}`, true);
    if (alive && version === loadingVersion) loadingBusy.value = false;
  }
}

async function showModal() {
  if (modalBusy.value || !props.active) return;
  modalBusy.value = true;
  try {
    const result = await mz.showModal({ title: '体验确认弹窗', content: '这只是本地交互演示，不会提交数据。你可以确认，也可以取消。', showCancel: true });
    reportFeedback(result.confirm ? 'Modal 返回：已确认。' : 'Modal 返回：已取消，未执行任何操作。');
  } catch (error) {
    if ((error as { code?: string } | null)?.code === 'CANCELLED') reportFeedback('已关闭弹窗');
    else reportFeedback(`弹窗未完成：${describeError(error)}`, true);
  }
  finally { if (alive) modalBusy.value = false; }
}

watch(() => props.active, active => { if (!active) void stopLoading(); });
watch(selected, value => { if (value !== 'feedback') void stopLoading(); });
watch(() => props.example, () => { detailsOpen.value = false; void stopLoading(); });
watch(showForm, visible => { if (visible) void restoreForm(); }, { immediate: true });
onHide(() => { void stopLoading(); });
onUnmounted(() => { alive = false; void stopLoading(); });
</script>

<template>
  <MzView class="components-panel" :class="{ 'components-panel--focused': focused }">
    <MzView v-if="active && !focused" class="components-panel__heading">
      <MzText class="components-panel__title">组件实验室</MzText>
      <MzText class="components-panel__subtitle">动手试一试，看看真实效果</MzText>
    </MzView>
    <MzView v-if="active && !focused" class="components-panel__filters" role="tablist" aria-label="组件分类">
      <MzView v-for="filter in filters" :key="filter.id" class="components-panel__filter" :class="{ 'components-panel__filter--selected': selected === filter.id }" role="tab" :aria-selected="selected === filter.id ? 'true' : 'false'" :accessibility-element="true" accessibility-trait="button" :accessibility-label="filter.label + (selected === filter.id ? '，已选中' : '')" @tap="selected = filter.id">
        <MzText class="components-panel__filter-label">{{ filter.label }}</MzText>
        <MzView v-if="selected === filter.id" class="components-panel__filter-line" />
      </MzView>
    </MzView>
    <AdvancedControlsPanel :active="active && selected === 'extended'" :example="example" />
    <MzView v-if="shows('button', 'foundation')" class="components-panel__section">
      <MzView v-if="!focused" class="components-panel__section-heading"><MzText class="components-panel__section-title">按钮</MzText><MzText class="components-panel__component-name">MzButton</MzText></MzView>
      <MzView v-if="focused" class="components-panel__button-showcase">
        <MzView class="components-panel__card components-panel__button-styles"><MzText class="components-panel__demo-title">基础用法</MzText><MzView class="components-panel__demo-row"><MzButton @tap="showToast('主要按钮已响应')">主要按钮</MzButton><MzButton variant="outline" @tap="showToast('描边按钮已响应')">描边按钮</MzButton><MzButton variant="text" @tap="showToast('文字按钮已响应')">文字按钮</MzButton></MzView></MzView>
        <MzView class="components-panel__card components-panel__button-sizes"><MzText class="components-panel__demo-title">尺寸</MzText><MzView class="components-panel__demo-row components-panel__demo-row--sizes"><MzButton size="small" @tap="showToast('小号按钮已响应')">小按钮</MzButton><MzButton @tap="showToast('默认按钮已响应')">默认按钮</MzButton><MzButton size="large" @tap="showToast('大号按钮已响应')">大按钮</MzButton></MzView></MzView>
        <MzView class="components-panel__card components-panel__button-states"><MzText class="components-panel__demo-title">状态</MzText><MzView class="components-panel__demo-row"><MzButton :loading="true">加载中</MzButton><MzButton :disabled="true">暂不可用</MzButton></MzView></MzView>
        <MzView class="components-panel__card components-panel__button-preview"><MzText class="components-panel__demo-title">交互预览</MzText><MzView class="components-panel__button-example"><MzButton class="components-panel__sample-button" :variant="buttonVariant" :disabled="buttonDisabled" :loading="buttonLoading" accessibility-label="示例按钮" @tap="showToast('按钮已响应')">点击试一试</MzButton></MzView><MzView class="components-panel__small-controls"><MzSubsection v-model="buttonVariant" :items="buttonVariants" /><MzView class="components-panel__button-toggles"><MzView class="components-panel__button-toggle"><MzText class="components-panel__control-label">禁用</MzText><MzSwitch v-model="buttonDisabled" label="禁用" /></MzView><MzView class="components-panel__button-toggle"><MzText class="components-panel__control-label">加载</MzText><MzSwitch v-model="buttonLoading" label="加载" /></MzView></MzView></MzView><MzView v-if="feedbackMessage" class="components-panel__notice" :class="{ 'components-panel__notice--error': feedbackError }" role="status" aria-live="polite"><MzText class="components-panel__notice-text" :class="{ 'components-panel__notice-text--error': feedbackError }">{{ feedbackMessage }}</MzText></MzView></MzView>
      </MzView>
      <MzView v-else class="components-panel__card components-panel__button-preview">
        <MzView class="components-panel__button-row"><MzButton class="components-panel__half-button" accessibility-label="主要按钮" @tap="showToast('主要按钮已响应')">主要按钮</MzButton><MzView class="components-panel__gap" /><MzButton variant="outline" class="components-panel__half-button" accessibility-label="描边按钮" @tap="showToast('描边按钮已响应')">描边按钮</MzButton></MzView>
        <MzView class="components-panel__button-row components-panel__button-row--next"><MzButton variant="text" class="components-panel__half-button components-panel__text-preview" accessibility-label="文字按钮" @tap="showToast('文字按钮已响应')">文字按钮</MzButton><MzView class="components-panel__gap" /><MzButton class="components-panel__half-button components-panel__disabled-preview" disabled accessibility-label="暂不可用">暂不可用</MzButton></MzView>
        <MzView v-if="feedbackMessage" class="components-panel__notice" :class="{ 'components-panel__notice--error': feedbackError }" role="status" aria-live="polite"><MzText class="components-panel__notice-text" :class="{ 'components-panel__notice-text--error': feedbackError }">{{ feedbackMessage }}</MzText></MzView>
      </MzView>
    </MzView>

    <MzView v-if="shows('container', 'foundation')" class="components-panel__section">
      <MzView class="components-panel__section-heading"><MzText class="components-panel__section-title">常用内容容器</MzText></MzView>
      <MzCard class="components-panel__card components-panel__list-preview">
        <MzCell class="components-panel__cell" title="组件状态" description="展示不同状态下的组件" clickable arrow @tap="showToast('组件状态：可交互')">
          <template #icon><MzView class="components-panel__cell-icon components-panel__cell-icon--coral"><CapabilityIcon name="cube" :size="24" /></MzView></template>
        </MzCell>
        <MzCell class="components-panel__cell" title="查看消息" description="带徽章的消息列表" clickable arrow @tap="showToast('单元格已响应')">
          <template #icon><MzView class="components-panel__cell-icon components-panel__cell-icon--violet"><CapabilityIcon name="overlay" :size="24" /></MzView></template>
          <MzBadge :value="12" />
        </MzCell>
        <MzCell class="components-panel__cell components-panel__tag-cell" title="语义标签" description="清晰表达内容的状态">
          <template #icon><MzView class="components-panel__cell-icon components-panel__cell-icon--amber"><CapabilityIcon name="star" :size="24" /></MzView></template>
        </MzCell>
        <MzView class="components-panel__tags"><MzTag label="珊瑚主题" /><MzTag tone="success" label="已完成" /><MzTag tone="neutral" label="未开始" /></MzView>
      </MzCard>
    </MzView>

    <MzView v-if="showForm" class="components-panel__section">
      <MzView class="components-panel__section-heading"><MzText class="components-panel__section-title">{{ selected === 'foundation' ? '本地表单' : '表单预览' }}</MzText><MzText class="components-panel__component-name">MzInput / MzSwitch</MzText></MzView>
      <MzText v-if="selected === 'form' && (!focused || detailsOpen)" class="components-panel__section-description">输入、校验与本地保存；切换分类仍会保留编辑内容。</MzText>
      <MzView class="components-panel__card components-panel__form-preview" :class="{ 'components-panel__form-preview--complete': selected === 'form' }">
        <MzForm ref="formRef" :model="formModel" :rules="formRules">
          <MzFormItem name="name" class="components-panel__name-field">
            <MzView class="components-panel__name-row"><MzText class="components-panel__field-label">应用名称</MzText><MzInput v-model="name" class="components-panel__input" :placeholder="selected === 'foundation' ? '输入应用名称' : '给你的应用起个名字'" :maxlength="32" :disabled="restoring || saving" accessibility-label="应用名称，必填，最多32个字" /></MzView>
            <MzView v-if="selected === 'form'" class="components-panel__input-hint"><MzText class="components-panel__hint">最多 32 个字</MzText><MzText class="components-panel__hint">{{ name.length }} / 32</MzText></MzView>
          </MzFormItem>
          <MzView class="components-panel__switch-row"><MzText class="components-panel__control-label">启用提醒</MzText><MzSwitch v-model="reminder" :disabled="restoring || saving" label="启用提醒" accessibility-label="启用提醒" /></MzView>
          <MzText class="components-panel__hint">{{ selected === 'foundation' ? '本地演示，不申请通知权限。' : '提醒仅作本地演示，不申请通知权限。' }}</MzText>
          <MzFormItem name="agreed" class="components-panel__agreement-field"><MzView class="components-panel__agreement"><MzCheckbox v-model="agreed" :disabled="restoring || saving" label="同意本地演示说明" accessibility-label="同意本地演示说明" /></MzView></MzFormItem>
        </MzForm>
        <MzButton class="components-panel__save" :loading="saving" :disabled="restoring || saving" accessibility-label="保存到本地" @tap="saveForm">{{ restoring ? '读取本地表单…' : '保存到本地' }}</MzButton>
        <MzText v-if="selected === 'form'" class="components-panel__hint components-panel__save-hint">只保存到当前设备的本地存储，不提交服务端。</MzText>
        <MzView v-if="formMessage" class="components-panel__notice" :class="{ 'components-panel__notice--error': formError }" role="status" aria-live="polite"><MzText class="components-panel__notice-text" :class="{ 'components-panel__notice-text--error': formError }">{{ formMessage }}</MzText></MzView>
      </MzView>
    </MzView>

    <MzView v-if="shows('form-controls', 'form')" class="components-panel__section">
      <MzView class="components-panel__section-heading"><MzText class="components-panel__section-title">更多表单控件</MzText></MzView>
      <MzText class="components-panel__section-description">只改变本地状态，不发送或提交数据</MzText>
      <MzView class="components-panel__card components-panel__controls-preview">
        <MzFormItem name="search" label="搜索"><MzSearch v-model="sampleSearch" placeholder="输入组件名" @search="value => searchResult = value ? '搜索：' + value : '请输入关键词'" @clear="searchResult = ''" /><MzText v-if="searchResult" class="components-panel__hint components-panel__search-result">{{ searchResult }}</MzText></MzFormItem>
        <MzView class="components-panel__field-pair">
          <MzFormItem class="components-panel__mode-field" name="mode" label="展示模式"><MzRadioGroup v-model="sampleMode" :options="[{value:'standard',label:'标准'},{value:'compact',label:'紧凑'},{value:'disabled',label:'不可用',disabled:true}]" /></MzFormItem>
          <MzFormItem class="components-panel__count-field" name="count" label="数量（1–10）"><MzNumberBox v-model="sampleCount" :min="1" :max="10" /></MzFormItem>
        </MzView>
        <MzFormItem class="components-panel__note-field" name="note" label="备注"><MzTextarea v-model="sampleNote" placeholder="输入一段说明" :maxlength="120" accessibility-label="演示备注" /><MzText class="components-panel__hint components-panel__counter">{{ sampleNote.length }} / 120</MzText></MzFormItem>
      </MzView>
    </MzView>

    <MzView v-if="active && (focused ? ['picker', 'date-picker', 'cascader', 'calendar', 'dropdown'].includes(example!) : selected === 'selection')" class="components-panel__section">
      <MzView v-if="!focused" class="components-panel__section-heading"><MzText class="components-panel__section-title">把选择留给用户</MzText></MzView>
      <MzText v-if="!focused || detailsOpen" class="components-panel__section-description">确认后才更新结果，取消保留原值。以下内容只用于本地演示。</MzText>
      <MzCard class="components-panel__card components-panel__list-preview">
        <MzCell v-if="shows('picker', 'selection')" title="运行模式" description="单项选择 · 支持禁用项" :value="selection.option || '请选择'" clickable arrow @tap="emit('open-selection', 'option')" />
        <MzCell v-if="shows('date-picker', 'selection')" title="计划日期" description="2024–2030" :value="selection.date || '请选择'" clickable arrow @tap="emit('open-selection', 'date')" />
        <MzCell v-if="shows('cascader', 'selection')" title="组件分类" description="逐级选择" :value="selection.path || '请选择'" clickable arrow @tap="emit('open-selection', 'path')" />
        <MzCell v-if="shows('calendar', 'selection')" title="日期范围" description="选择开始与结束日期" :value="selection.range || '请选择'" clickable arrow @tap="emit('open-selection', 'range')" />
        <MzView v-if="shows('dropdown', 'selection')" id="mizar-filter-anchor"><MzCell title="多项筛选" description="确认后生效" :value="selection.filter || '不限'" clickable arrow @tap="emit('open-selection', 'filter')" /></MzView>
      </MzCard>
      <MzView v-if="!focused || detailsOpen" class="components-panel__notice"><MzText class="components-panel__notice-text">弹层挂在页面滚动区之外。切换页签或离开页面时关闭，不会把未确认的选择提交到表单。</MzText></MzView>
    </MzView>

    <MzView v-if="showFeedback" class="components-panel__section">
      <MzView v-if="!focused" class="components-panel__section-heading"><MzText class="components-panel__section-title">交互反馈</MzText></MzView>
      <MzView class="components-panel__card components-panel__feedback-preview">
        <MzView v-if="focused" class="components-panel__single-feedback">
          <MzButton v-if="example === 'toast'" class="components-panel__feedback-action" @tap="showToast()">显示轻提示</MzButton>
          <MzButton v-if="example === 'loading-overlay'" class="components-panel__feedback-action" :disabled="loadingBusy" @tap="showLoading">显示加载提示</MzButton>
          <MzButton v-if="example === 'modal'" class="components-panel__feedback-action" :disabled="modalBusy" @tap="showModal">打开确认弹窗</MzButton>
          <MzButton v-if="example === 'popup'" class="components-panel__feedback-action" @tap="emit('open-popup')">打开弹出层</MzButton>
          <MzButton v-if="example === 'action-sheet'" class="components-panel__feedback-action" @tap="emit('open-action-sheet')">打开操作菜单</MzButton>
          <MzButton v-if="example === 'top-tips'" class="components-panel__feedback-action" @tap="emit('open-top-tips')">显示顶部提示</MzButton>
          <MzButton v-if="example === 'fab'" class="components-panel__feedback-action" @tap="emit('open-floating')">显示浮动按钮</MzButton>
        </MzView>
        <template v-else>
        <MzView class="components-panel__feedback-row"><MzButton variant="outline" class="components-panel__feedback-button" accessibility-label="体验 Toast" @tap="showToast()">Toast</MzButton><MzView class="components-panel__feedback-gap" /><MzButton variant="outline" class="components-panel__feedback-button" :disabled="loadingBusy" accessibility-label="体验 Loading" @tap="showLoading">Loading</MzButton><MzView class="components-panel__feedback-gap" /><MzButton variant="outline" class="components-panel__feedback-button" :disabled="modalBusy" accessibility-label="体验 Modal" @tap="showModal">Modal</MzButton></MzView>
        <MzText class="components-panel__hint components-panel__feedback-hint">试试轻提示、短时加载与确认弹窗。</MzText>
        <MzDivider class="components-panel__feedback-divider" />
        <MzView class="components-panel__button-row"><MzButton variant="outline" class="components-panel__half-button" @tap="emit('open-popup')">Popup</MzButton><MzView class="components-panel__gap" /><MzButton variant="outline" class="components-panel__half-button" @tap="emit('open-action-sheet')">ActionSheet</MzButton></MzView>
        <MzView class="components-panel__button-row components-panel__button-row--next"><MzButton variant="outline" class="components-panel__half-button" @tap="emit('open-top-tips')">顶部提示</MzButton><MzView class="components-panel__gap" /><MzButton variant="outline" class="components-panel__half-button" @tap="emit('open-floating')">浮动操作</MzButton></MzView>
        </template>
        <MzView v-if="feedbackMessage" class="components-panel__notice" :class="{ 'components-panel__notice--error': feedbackError }" role="status" aria-live="polite"><MzText class="components-panel__notice-text" :class="{ 'components-panel__notice-text--error': feedbackError }">{{ feedbackMessage }}</MzText></MzView>
      </MzView>
    </MzView>
    <MzView v-if="shows('state', 'feedback')" class="components-panel__section">
      <MzView class="components-panel__section-heading"><MzText class="components-panel__section-title">页面状态</MzText><MzText class="components-panel__component-name">MzEmpty / MzLoadingState</MzText></MzView>
      <MzView class="components-panel__card components-panel__state-preview">
        <MzEmpty v-if="sampleStatus === 'empty'" title="还没有内容" description="空状态保留清晰的下一步"><MzButton variant="outline" @tap="sampleStatus = 'error'">查看错误状态</MzButton></MzEmpty>
        <MzLoadingState v-else status="error" description="这是模拟状态，点击重试回到空状态" @retry="sampleStatus = 'empty'" />
      </MzView>
    </MzView>
    <MzView v-if="active && focused" class="components-panel__details">
      <MzButton variant="text" size="small" :disabled="false" :aria-expanded="detailsOpen ? 'true' : 'false'" @tap="detailsOpen = !detailsOpen">{{ detailsOpen ? '收起组件信息' : '组件信息' }}</MzButton>
      <MzText v-if="detailsOpen" class="components-panel__component-details">{{ componentNames?.join(' / ') || example }}</MzText>
    </MzView>
  </MzView>
</template>

<style lang="scss">
@use '@mizar/ui/theme' as theme;
@use './demo-surface' as demo;
.components-panel { display: flex; flex-direction: column; width: 100%; padding: 28rpx 0 16rpx; box-sizing: border-box; }
.components-panel--focused { padding-top: 0; }
.components-panel--focused .components-panel__section { margin-top: 0; }
.components-panel--focused .components-panel__section-title { font-size: 30rpx; line-height: 44rpx; }
.components-panel__button-example { display: flex; flex-direction: column; width: 100%; margin-bottom: 24rpx; }
.components-panel__sample-button { width: 100%; min-height: 88rpx; }
.components-panel__sample-button,.components-panel__sample-button .mz-button__label { font-size: 26rpx; line-height: 40rpx; }
.components-panel__small-controls { display: flex; flex-direction: column; width: 100%; gap: 16rpx; }
.components-panel__button-toggles { display: flex; flex-direction: row; justify-content: space-between; align-items: center; gap: 24rpx; }
.components-panel__button-toggle { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; }
.components-panel__button-toggle .components-panel__control-label { margin-right: 16rpx; }
.components-panel__single-feedback { display: flex; flex-direction: column; width: 100%; gap: 20rpx; }
.components-panel__feedback-action { min-height: 88rpx; font-size: 28rpx; }
.components-panel__details { display: flex; flex-direction: column; align-items: flex-start; margin-top: 36rpx; }
.components-panel__component-details { margin-top: 16rpx; font-size: 24rpx; line-height: 40rpx; color: theme.$color-text-secondary; word-break: break-all; }
.components-panel__heading { display: flex; flex-direction: column; margin-bottom: 24rpx; }
.components-panel__title { color: theme.$color-text; font-size: 56rpx; line-height: 72rpx; font-weight: 700; }
.components-panel__subtitle { color: theme.$color-text-secondary; font-size: 26rpx; line-height: 44rpx; margin-top: 8rpx; }
.components-panel__filters { display: flex; flex-direction: row; }
.components-panel__filter { position: relative; display: flex; flex: 1; min-width: 0; height: 88rpx; align-items: center; justify-content: center; }
.components-panel__filter-label { color: theme.$color-text-secondary; font-size: 28rpx; line-height: 44rpx; }
.components-panel__filter--selected .components-panel__filter-label { color: theme.$color-primary; font-weight: 600; }
.components-panel__filter-line { position: absolute; bottom: 0; width: 72rpx; height: 6rpx; border-radius: 4rpx; background-color: theme.$color-brand; }
.components-panel__section { display: flex; flex-direction: column; margin-top: 28rpx; }
.components-panel__section-heading { display: flex; flex-direction: row; align-items: center; justify-content: space-between; min-height: 56rpx; margin-bottom: 20rpx; }
.components-panel__section-title { @include demo.title; flex-shrink: 0; }
.components-panel__component-name { color: theme.$color-text-muted; font-size: 24rpx; line-height: 40rpx; margin-left: 24rpx; text-align: right; flex-shrink: 1; min-width: 0; word-break: break-all; }
.components-panel__section-description { color: theme.$color-text-secondary; font-size: 24rpx; line-height: 40rpx; margin-top: -8rpx; margin-bottom: 24rpx; }
.components-panel__card { @include demo.card; }
.components-panel__button-preview { padding: 32rpx; }
.components-panel__button-showcase { display: flex; flex-direction: column; gap: 28rpx; }
.components-panel__demo-title { @include demo.title; margin-bottom: 24rpx; }
.components-panel__demo-row { display: flex; flex-direction: row; align-items: center; width: 100%; gap: 16rpx; }
.components-panel__demo-row > .mz-button { flex: 1; width: 0; min-width: 0; padding-left: 8rpx; padding-right: 8rpx; }
.components-panel__demo-row--sizes { align-items: center; }
.components-panel__button-row { display: flex; flex-direction: row; align-items: center; width: 100%; }
.components-panel__button-row--next { margin-top: 20rpx; }
.components-panel__half-button { flex: 1; min-width: 0; min-height: 92rpx; padding: 18rpx 12rpx; }
.components-panel__half-button, .components-panel__half-button .mz-button__label { font-size: 28rpx; line-height: 40rpx; font-weight: 600; }
.components-panel__text-preview.mz-button--text { background-color: theme.$color-primary-soft; }
.components-panel .components-panel__disabled-preview.mz-button { opacity: 1; background-color: theme.$color-surface-muted; border-color: theme.$color-surface-muted; color: theme.$color-text-muted; }
.components-panel__disabled-preview .mz-button__label { color: theme.$color-text-muted; }
.components-panel__gap { width: 20rpx; flex-shrink: 0; }
.components-panel__list-preview { padding: 0 24rpx; }
.components-panel__cell { min-height: 112rpx; padding: 20rpx 0; }
.components-panel__cell .mz-cell__title { font-size: 28rpx; line-height: 44rpx; font-weight: 600; }
.components-panel__cell .mz-cell__description { line-height: 36rpx; margin-top: 4rpx; }
.components-panel__cell .mz-badge { align-self: center; }
.components-panel__cell-icon { display: flex; align-items: center; justify-content: center; width: 68rpx; height: 68rpx; margin-right: 20rpx; border-radius: 20rpx; flex-shrink: 0; }
.components-panel__cell-icon--coral { background-color: theme.$color-primary-soft; }
.components-panel__cell-icon--violet { background-color: theme.$color-accent-soft; }
.components-panel__cell-icon--amber { background-color: theme.$color-warning-soft; }
.components-panel__tag-cell { border-bottom: none; flex-wrap: wrap; }
.components-panel__tag-cell .mz-cell__main { min-width: 0; }
.components-panel__tags { display: flex; flex-direction: row; flex-wrap: wrap; align-items: center; justify-content: flex-start; gap: 12rpx; width: 100%; padding: 0 0 28rpx 100rpx; box-sizing: border-box; }
.components-panel__tags .mz-tag { padding: 6rpx 12rpx; border-radius: 20rpx; }
.components-panel__tags .mz-tag__text { line-height: 36rpx; }
.components-panel__form-preview { padding: 24rpx 28rpx 28rpx; }
.components-panel__name-field.mz-form-item { margin-bottom: 0; }
.components-panel__name-row { display: flex; flex-direction: row; align-items: center; width: 100%; min-height: 96rpx; }
.components-panel__field-label { color: theme.$color-text; font-size: 28rpx; line-height: 44rpx; width: 152rpx; margin-right: 24rpx; flex-shrink: 0; }
.components-panel__input { flex: 1; min-width: 0; width: 0; height: 88rpx; min-height: 88rpx; padding: 0 24rpx; border-radius: 20rpx; background-color: theme.$color-surface; font-size: 28rpx; }
.components-panel__form-preview--complete .components-panel__name-row { flex-direction: column; align-items: stretch; }
.components-panel__form-preview--complete .components-panel__field-label { width: auto; margin-right: 0; margin-bottom: 16rpx; }
.components-panel__form-preview--complete .components-panel__input { flex: none; width: 100%; }
.components-panel__input-hint { display: flex; flex-direction: row; justify-content: space-between; margin-top: 12rpx; }
.components-panel__switch-row { display: flex; flex-direction: row; align-items: center; justify-content: space-between; min-height: 96rpx; margin-top: 8rpx; }
.components-panel__control-label { color: theme.$color-text; font-size: 26rpx; line-height: 40rpx; }
.components-panel__hint { @include demo.hint; }
.components-panel__agreement-field.mz-form-item { margin-top: 24rpx; margin-bottom: 24rpx; padding-top: 24rpx; }
.components-panel__agreement { display: flex; flex-direction: row; align-items: center; min-height: 88rpx; }
.components-panel__agreement .mz-checkbox { width: 100%; }
.components-panel__save { min-height: 92rpx; padding: 20rpx 24rpx; border-radius: 20rpx; }
.components-panel__save-hint { margin-top: 16rpx; }
.components-panel__controls-preview { padding: 36rpx 28rpx 28rpx; }
.components-panel__field-pair { display: flex; flex-direction: row; flex-wrap: wrap; }
.components-panel__mode-field.mz-form-item { flex: 1 1 520rpx; min-width: 0; max-width: 100%; box-sizing: border-box; }
.components-panel__mode-field .mz-radio-group__item { margin-right: 24rpx; }
.components-panel__count-field.mz-form-item { flex: 1 1 360rpx; min-width: 0; max-width: 100%; }
.components-panel__note-field.mz-form-item { margin-bottom: 0; }
.components-panel__search-result { margin-top: 12rpx; }
.components-panel__counter { margin-top: 10rpx; align-self: flex-end; }
.components-panel__notice { display: flex; flex-direction: column; margin-top: 24rpx; padding: 20rpx 24rpx; border-radius: 20rpx; background-color: theme.$color-success-soft; }
.components-panel__notice--error { background-color: theme.$color-primary-soft; }
.components-panel__notice-text { color: theme.$color-success; font-size: 24rpx; line-height: 40rpx; word-break: break-all; }
.components-panel__notice-text--error { color: theme.$color-danger; }
.components-panel__feedback-row { display: flex; flex-direction: row; align-items: center; }
.components-panel__feedback-button { flex: 1; min-width: 0; padding: 20rpx 4rpx; min-height: 92rpx; }
.components-panel__feedback-button, .components-panel__feedback-button .mz-button__label { font-size: 26rpx; line-height: 40rpx; }
.components-panel__feedback-gap { width: 16rpx; flex-shrink: 0; }
.components-panel__feedback-hint { margin-top: 20rpx; }
.components-panel__feedback-divider { margin: 28rpx 0; }
.components-panel__feedback-divider .mz-divider__line { background-color: theme.$color-surface-border-soft; }
.components-panel__state-preview .mz-empty { padding: 48rpx 24rpx; }
.components-panel__state-preview .mz-empty__illustration { width: 108rpx; height: 116rpx; margin-bottom: 24rpx; }
</style>
