import { MizarError } from '../../core/src/errors.ts';
import type { KeyboardInfo, WindowInfo } from '../../core/src/types.ts';
import type { TaroRuntime } from './taro.ts';
import { createKeyboardObservers } from './keyboard-observers.ts';

/** Shares the existing one on/off source with keyboard querying and public events. */
export function createTaroKeyboard(taro: TaroRuntime, getWindowInfo: (() => WindowInfo) | undefined) {
  const observers = createKeyboardObservers();
  let disposed = false, installed = false;
  let keyboard: { height: number; duration: number } | undefined;
  const windowInfo = (): Pick<WindowInfo, 'windowWidth' | 'windowHeight'> | undefined => {
    try {
      const value = getWindowInfo?.();
      if (!value || !Number.isFinite(value.windowWidth) || value.windowWidth <= 0 || !Number.isFinite(value.windowHeight) || value.windowHeight <= 0) return undefined;
      // The host may reuse/mutate its WindowInfo object after this read.
      return { windowWidth: value.windowWidth, windowHeight: value.windowHeight };
    } catch { return undefined; }
  };
  let baseline = windowInfo();
  const declared = () => { try { return taro.canIUse?.('onKeyboardHeightChange') === true; } catch { return false; } };
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Keyboard adapter was disposed'); };
  const snapshot = (): KeyboardInfo => {
    active(); if (!installed || !keyboard) throw new MizarError('UNSUPPORTED', 'The mini-program has not reported a keyboard measurement yet');
    const window = windowInfo();
    const resized = !!window && !!baseline && window.windowWidth === baseline.windowWidth && keyboard.height > 0 && baseline.windowHeight - window.windowHeight >= keyboard.height * 0.6;
    return { ...keyboard, viewportResized: resized };
  };
  const changed = (info: { height: number; duration?: number }) => {
    if (disposed) return;
    try {
      if (!info || typeof info.height !== 'number' || !Number.isFinite(info.height) || info.height < 0 || info.height > 100000
        || info.duration !== undefined && (typeof info.duration !== 'number' || !Number.isFinite(info.duration) || info.duration < 0 || info.duration > 600000)) return;
      keyboard = { height: info.height, duration: info.duration ?? 0 };
      if (!keyboard.height) {
        const current = windowInfo();
        if (current && (!baseline || current.windowWidth !== baseline.windowWidth || current.windowHeight > baseline.windowHeight)) baseline = current;
      }
      // Registration may synchronously report a real initial measurement.
      const window = windowInfo();
      observers.publish({ ...keyboard, viewportResized: !!window && !!baseline && window.windowWidth === baseline.windowWidth && keyboard.height > 0 && baseline.windowHeight - window.windowHeight >= keyboard.height * 0.6 });
    } catch { /* Invalid source fields cannot erase the last observed measurement. */ }
  };
  if (typeof taro.onKeyboardHeightChange === 'function' && typeof taro.offKeyboardHeightChange === 'function') {
    try { taro.onKeyboardHeightChange(changed); installed = true; }
    catch { try { taro.offKeyboardHeightChange(changed); } catch {} keyboard = undefined; observers.resetSnapshot(); }
  }
  return {
    capabilities: () => ({ read: !disposed && installed && (declared() || !!keyboard), subscribe: !disposed && installed && declared() }),
    queryAvailable: () => !disposed && installed,
    getKeyboardInfo: snapshot,
    subscribeKeyboard(publish: (value: KeyboardInfo) => void) {
      active(); if (!installed || !declared()) throw new MizarError('UNSUPPORTED', 'Mini-program keyboard events are not declared');
      if (keyboard) observers.publish(snapshot());
      return observers.subscribe(publish);
    },
    dispose() { if (disposed) return; disposed = true; observers.dispose(); keyboard = undefined; if (installed) { installed = false; try { taro.offKeyboardHeightChange!(changed); } catch {} } },
  };
}
