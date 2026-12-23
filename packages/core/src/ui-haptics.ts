import { MizarError } from './errors.ts';
import type { HapticCapabilities } from './device-feedback.ts';
import type { Mizar } from './types.ts';

export type UiHaptic = 'selection' | 'press';

/** UI 提示只使用轻触。Android 统一走系统选择反馈，绝不绕过用户的触感开关。 */
function effect(caps: HapticCapabilities, kind: UiHaptic, light: boolean) {
  if (caps.hardware === false) return;
  if (caps.platform === 'android') return caps.selectionFeedback ? 'selection' : undefined;
  if (kind === 'selection' && caps.selectionFeedback) return 'selection';
  if (light) return 'light';
  if (caps.selectionFeedback) return 'selection';
}

/** 每个运行实例一条通道，跟随宿主销毁。手势再快也不排队、不补震、不重试。 */
export function createUiHaptics(
  runtime: () => Pick<Mizar, 'canIUse' | 'getHapticCapabilities' | 'selectionFeedback' | 'vibrateShort'>,
  snapshot: () => HapticCapabilities | null,
  active: () => boolean,
  now = () => Date.now(),
) {
  let enabled = false, preparing = false, busy = false;
  let last = -Infinity, retryAfter = 0;
  let prepared: HapticCapabilities | null = null, light = false;
  function prepareStyles() {
    const caps = snapshot();
    if (caps && caps !== prepared) {
      light = caps.platform !== 'android' && caps.shortTypes.includes('light') && runtime().canIUse('vibrateShort.type.light');
      prepared = caps;
    }
    return caps;
  }
  async function warmUp() {
    preparing = true;
    try {
      // Lynx 的原生能力声明可能仍在初始化；异步查询由适配器等待就绪。
      await runtime().getHapticCapabilities();
      if (enabled && active()) prepareStyles();
    } catch (error) {
      // 只恢复能力查询，不重试振动。宿主明确拒绝或不支持时不随手势反复探测。
      const code = (error as MizarError | null)?.code;
      retryAfter = code === 'UNSUPPORTED' || code === 'PERMISSION_DENIED' ? Infinity : now() + 1000;
    }
    finally { preparing = false; }
  }
  function setEnabled(value: boolean) {
    if (typeof value !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'Expected a boolean UI haptic preference');
    enabled = value;
    if (!enabled || preparing || snapshot() || !active()) return;
    // 不阻塞启动或用户操作。能力回执到达之前的动作不延迟播放。
    void warmUp();
  }
  async function play(kind: UiHaptic, time: number) {
    try {
      const caps = prepareStyles();
      if (!caps) {
        if (!preparing && time >= retryAfter) void warmUp();
        return;
      }
      const style = effect(caps, kind, light);
      if (!style) return;
      last = time;
      busy = true;
      if (style === 'selection') await runtime().selectionFeedback();
      else await runtime().vibrateShort({ type: 'light' });
    } catch { /* 系统拒绝或应用切后台时保持安静，不改用另一种振动。 */ }
    finally { busy = false; }
  }
  function feedback(kind: UiHaptic) {
    if (!enabled || busy || !active() || (kind !== 'selection' && kind !== 'press')) return;
    const time = now();
    if (time >= last && time - last < 140) return;
    void play(kind, time);
  }
  return { setEnabled, feedback };
}
