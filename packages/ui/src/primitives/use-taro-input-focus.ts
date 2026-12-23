import { nextTick, onUpdated, ref } from '@mizar/vue';
import { MizarError } from '../../../core/src/errors.ts';
import { useInputFocus } from '../use-input-focus.ts';
import type { MzInputProps } from '../input.ts';
import { canQueryTaroRects } from './taro-scroll-query.ts';
import { createTaroInputSelection } from './taro-input-selection.ts';
export function useTaroInputFocus(props: MzInputProps, attrs: Record<string, unknown>, unavailable: (error: MizarError) => void) {
  const requested = ref<boolean | undefined>();
  let offPending = () => {}, pendingTarget: boolean | undefined;
  function reset() { offPending(); offPending = () => {}; pendingTarget = undefined; requested.value = undefined; }
  const binding = useInputFocus({ inputId: () => props.inputId, nativeId: typeof attrs.id === 'string' ? attrs.id : undefined, enabled: () => !props.disabled, available: () => attrs.focus === undefined && canQueryTaroRects(), selection: createTaroInputSelection(), unavailable, reset, async request(focused, signal) {
    if (signal.cancelled) throw new MizarError('CANCELLED', 'Input focus request was cancelled');
    offPending(); pendingTarget = focused; offPending = signal.onCancel(reset);
    if (focused && requested.value === true) { requested.value = false; await nextTick(); } if (signal.cancelled) throw new MizarError('CANCELLED', 'Input focus request was cancelled'); requested.value = focused; await nextTick(); if (signal.cancelled) throw new MizarError('CANCELLED', 'Input focus request was cancelled');
  } });
  onUpdated(() => { if (attrs.focus !== undefined && requested.value !== undefined) { reset(); binding.invalidate(); } });
  return { ...binding, observe(focused: boolean) { binding.observe(focused); if (pendingTarget === focused) { offPending(); offPending = () => {}; pendingTarget = undefined; } }, props: () => requested.value === undefined ? {} : { focus: requested.value } };
}
