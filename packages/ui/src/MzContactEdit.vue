<script setup lang="ts">
import { computed, ref, watch } from '@mizar/vue';
import { MzView, MzText, MzInput, MzButton } from '@mizar/ui-platform';
import MzFormItem from './MzFormItem.vue'; import MzSwitch from './MzSwitch.vue';
import { copyContact, validateContact } from './business.ts';
import type { MzContactEditInfo, MzBusinessValidation } from './business.ts';
const props = withDefaults(defineProps<{ contactInfo?: Partial<MzContactEditInfo>; isEdit?: boolean; showSetDefault?: boolean; setDefaultLabel?: string; disabled?: boolean; isSaving?: boolean; isDeleting?: boolean; telValidator?: (tel: string) => boolean; saveButtonText?: string; deleteButtonText?: string }>(), { contactInfo: () => ({}), setDefaultLabel: '设为默认联系人', saveButtonText: '保存', deleteButtonText: '删除' });
const emit = defineEmits<{ save: [info: MzContactEditInfo]; delete: [info: MzContactEditInfo]; 'change-default': [value: boolean]; invalid: [validation: MzBusinessValidation] }>();
const draft = ref(copyContact(props.contactInfo)); const errors = ref<Record<string, string>>({});
const blocked = computed(() => props.disabled || props.isSaving || props.isDeleting);
watch(() => props.contactInfo, info => { draft.value = copyContact(info); errors.value = {}; }, { deep: true });
function update(key: 'name' | 'tel', value: string) { if (blocked.value) return; draft.value[key] = value; errors.value = { ...errors.value, [key]: '' }; }
function changeDefault(value: boolean) { if (!blocked.value) { draft.value.isDefault = value; emit('change-default', value); } }
function validate() { const result = validateContact(draft.value, props.telValidator); errors.value = result.errors; return result; }
function save() { if (blocked.value) return; const result = validate(); if (!result.valid) { emit('invalid', result); return; } emit('save', { ...draft.value, name: draft.value.name.trim(), tel: draft.value.tel.trim() }); }
function remove() { if (!blocked.value && props.isEdit) emit('delete', { ...draft.value }); }
defineExpose({ validate });
</script>
<template><MzView class="mz-contact-edit"><MzFormItem name="name" label="姓名" required :error="errors.name"><MzInput class="mz-contact-edit__name" :model-value="draft.name" :disabled="blocked" :maxlength="40" placeholder="请输入联系人姓名" @update:model-value="update('name', $event)" /></MzFormItem><MzFormItem name="tel" label="手机号码" required :error="errors.tel"><MzInput class="mz-contact-edit__tel" :model-value="draft.tel" :disabled="blocked" :maxlength="32" placeholder="请输入手机号码" @update:model-value="update('tel', $event)" /></MzFormItem><MzView v-if="showSetDefault" class="mz-contact-edit__default"><MzText class="mz-contact-edit__default-label">{{ setDefaultLabel }}</MzText><MzSwitch :model-value="draft.isDefault === true" :disabled="blocked" :label="setDefaultLabel" @update:model-value="changeDefault" /></MzView><slot /><MzButton class="mz-contact-edit__save" :disabled="blocked" :loading="isSaving" @tap="save">{{ saveButtonText }}</MzButton><MzButton v-if="isEdit" class="mz-contact-edit__delete" variant="outline" :disabled="blocked" :loading="isDeleting" @tap="remove">{{ deleteButtonText }}</MzButton></MzView></template>
<style lang="scss">
@use './theme' as theme; @use './business' as business;
.mz-contact-edit { @include business.form; border: 0; }
.mz-contact-edit__default { display: flex; flex-direction: row; align-items: center; margin-bottom: 32rpx; }
.mz-contact-edit__default-label { flex: 1; @include business.secondary; }
.mz-contact-edit__save, .mz-contact-edit__delete { width: 100%; margin-top: 16rpx; }
</style>
