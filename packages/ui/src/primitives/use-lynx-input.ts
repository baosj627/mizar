import { computed, nextTick, onMounted, onUnmounted, ref, watch } from '@mizar/vue';
import type { MzInputProps } from '../input.ts';
import { inputIsComposing, normalizeInputValue, readInputValue, resolveInputMaxlength } from '../input.ts';
import { useFormField } from '../form-context.ts';
interface InputElement { invoke?: (options: { method: string; params: Record<string, unknown>; fail?: () => void }) => { exec(): void }; value?: string }
interface InputEmitter { (event: 'update:modelValue', value: string): void; (event: 'input', value: string): void; (event: 'blur', value: string): void }
/** Native setValue/IME separation informed by lynx-uview; see THIRD_PARTY.md. */
export function useLynxInput(props: MzInputProps, emit: InputEmitter) {
  const element = ref<InputElement | null>(null);
  const composing = ref(false);
  const value = computed(() => props.modelValue ?? '');
  const isWeb = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web';
  // Native controlled props form a second, unsequenced write path. A late JS
  // echo can overwrite characters already typed by the user. Native values
  // use the revision-guarded setValue path below; Web Core retains DOM value.
  // Absence is deliberate: a bound undefined value still produces a native
  // null/unset patch and clears the field after every user acknowledgement.
  const valueProps = computed(() => isWeb ? { value: value.value } : {});
  // Pinned Android XElement passes this directly to LengthFilter; -1 rejects
  // all text. Both native Lynx and Web Core need a nonnegative numeric limit.
  const nativeMaxlength = computed(() => resolveInputMaxlength(props.maxlength, true));
  const validateField = useFormField();
  let alive = true;
  let mounted = false;
  let revision = 0;
  let last: string | undefined;
  let timer: ReturnType<typeof setTimeout> | undefined;
  function cancel() { revision += 1; if (timer !== undefined) clearTimeout(timer); timer = undefined; }
  function sync() {
    cancel();
    const version = revision;
    const node = element.value;
    if (!mounted || !alive || !node || composing.value) return;
    const text = value.value;
    const attempt = (index: number) => {
      if (!alive || revision !== version || element.value !== node || composing.value || value.value !== text || last === text) return;
      const retry = () => { if (!alive || revision !== version || element.value !== node || value.value !== text) return; last = undefined; if (index < 5) timer = setTimeout(() => attempt(index + 1), [16, 50, 100, 200, 400][index]); };
      try {
        let failed = false;
        if (node.invoke) { last = text; node.invoke({ method: 'setValue', params: { value: text }, fail: () => { failed = true; retry(); } }).exec(); }
        else if ('value' in node) { last = text; node.value = text; }
        else return;
        if (!failed) last = text;
      } catch { retry(); }
    };
    void nextTick(() => attempt(0));
  }
  function input(event: unknown) {
    if (props.disabled) return;
    cancel();
    const text = normalizeInputValue(event);
    const wasComposing = composing.value;
    const nowComposing = inputIsComposing(event);
    // XElement also reports programmatic setValue as input. Only dedupe the
    // current confirmed value, not historical strings or matching prefixes.
    if (!wasComposing && !nowComposing && last === text && value.value === text) return;
    last = text;
    composing.value = nowComposing;
    if (composing.value) return;
    emit('update:modelValue', text); emit('input', text);
    void nextTick(sync);
  }
  function compositionStart() { cancel(); composing.value = true; }
  function compositionEnd(event: unknown) { composing.value = false; input(readInputValue(event) ?? last ?? value.value); }
  function blur(event: unknown) { const text = readInputValue(event) ?? (composing.value ? last : undefined) ?? value.value; composing.value = false; input(text); emit('blur', text); validateField(); }
  watch(value, sync, { flush: 'post' });
  watch(element, () => { last = undefined; sync(); }, { flush: 'post' });
  onMounted(() => { mounted = true; sync(); });
  onUnmounted(() => { alive = false; cancel(); });
  return { element, input, compositionStart, compositionEnd, blur, nativeMaxlength, valueProps, composing };
}
