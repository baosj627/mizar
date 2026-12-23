import { computed, getCurrentInstance, ref, watch } from '@mizar/vue';
import { inputIsComposing, readInputValue, resolveInputMaxlength } from '../../../ui/src/input.ts';
import { useNativeInputValue } from '../uview/libs/use-native-input-value.ts';
import { useCompatElement } from './element.ts';
// #ifdef MP
import { createTaroTextInputMode } from '../../../ui/src/primitives/taro-text-input-mode.ts';
// #endif

export interface CompatInputProps {
  modelValue?: string | number;
  modelModifiers?: { trim?: boolean; number?: boolean; lazy?: boolean };
  value?: string | number;
}

/** A primitive wrapper must keep Vue's v-model without changing raw input events or appearance. */
export function useCompatInput(kind: 'input' | 'textarea', props: CompatInputProps,
  emit: (event: 'update:modelValue', value: string | number) => void) {
  const owner = getCurrentInstance();
  const primitive = useCompatElement(kind);
  // #ifdef MP
  const inputMode = kind === 'input' ? createTaroTextInputMode() : undefined;
  // #endif
  const hasModel = () => Object.prototype.hasOwnProperty.call(owner?.vnode.props ?? {}, 'modelValue');
  const controlled = () => hasModel();
  const value = computed(() => String((hasModel() ? props.modelValue : props.value) ?? ''));
  const composing = ref(false);
  const native = useNativeInputValue(value, composing);
  const initialValue = value.value;
  // MP uses its controlled value attribute; App/H5 ShadowElements use setValue.
  // #ifndef MP
  watch([primitive.element, () => props.modelValue, () => props.value], () => {
    native.nativeInput.value = controlled() ? primitive.element.value : null;
  }, { immediate: true, flush: 'post' });
  // #endif
  let lastText = initialValue;
  function update(text: string) {
    if (!hasModel()) return;
    let next: string | number = props.modelModifiers?.trim ? text.trim() : text;
    if (props.modelModifiers?.number) {
      const number = Number.parseFloat(next);
      if (!Number.isNaN(number)) next = number;
    }
    emit('update:modelValue', next);
  }
  function forward(listener: unknown, event: unknown) {
    if (Array.isArray(listener)) listener.forEach(callback => forward(callback, event));
    else if (typeof listener === 'function') listener(event);
  }
  function renderAttrs() {
    let attrs = primitive.renderAttrs();
    if (controlled()) {
      // #ifdef MP
      attrs.value = value.value;
      // #endif
      // #ifndef MP
      attrs['default-value'] = initialValue;
      // #endif
    } else if (props.value !== undefined) attrs.value = props.value;
    // #ifndef MP
    if (attrs.maxlength !== undefined) attrs.maxlength = resolveInputMaxlength(Number(attrs.maxlength), true);
    // #endif
    const input = attrs.onInput, change = attrs.onChange, blur = attrs.onBlur;
    const start = attrs.onCompositionstart, end = attrs.onCompositionend;
    attrs.onInput = (event: unknown) => {
      const text = readInputValue(event);
      if (text !== undefined) {
        lastText = text; native.recordNativeInput(text);
        if (inputIsComposing(event)) composing.value = true;
        if (!composing.value && !inputIsComposing(event) && !props.modelModifiers?.lazy) update(text);
      }
      forward(input, event);
      if (!composing.value && !props.modelModifiers?.lazy) native.syncNativeInput();
    };
    attrs.onCompositionstart = (event: unknown) => { composing.value = true; forward(start, event); };
    attrs.onCompositionend = (event: unknown) => {
      const text = readInputValue(event) ?? lastText;
      composing.value = false; lastText = text; native.recordNativeInput(text);
      if (!props.modelModifiers?.lazy) update(text);
      forward(end, event); native.syncNativeInput();
    };
    attrs.onChange = (event: unknown) => {
      if (props.modelModifiers?.lazy) update(readInputValue(event) ?? lastText);
      forward(change, event); native.syncNativeInput();
    };
    attrs.onBlur = (event: unknown) => {
      if (composing.value || props.modelModifiers?.lazy) {
        composing.value = false; update(readInputValue(event) ?? lastText);
      }
      forward(blur, event); native.syncNativeInput();
    };
    // #ifdef MP
    if (inputMode) attrs = inputMode(attrs, { type: attrs.type, password: attrs.password });
    // #endif
    return attrs;
  }
  return { ...primitive, renderAttrs };
}
