import { MizarError } from '../../core/src/errors.ts';
import type { ExitMiniProgramPort } from '../../core/src/exit-mini-program.ts';
import { isAlipayRuntime } from './taro-platform.ts';
import type { TaroRuntime } from './taro.ts';

export function taroExitMiniProgramPort(taro: TaroRuntime): ExitMiniProgramPort | undefined {
  if (!isAlipayRuntime(taro)) return;
  // Taro's shared runtime exposes the actual Alipay host as miniGlobal. Its
  // Promise wrapper is unsuitable here: normal exit may never call success.
  const host = (taro as TaroRuntime & { miniGlobal?: {
    canIUse?(name: string): boolean;
    exitMiniProgram?(options: { fail(): void }): void;
  } }).miniGlobal;
  if (typeof host?.exitMiniProgram !== 'function') return;
  try { if (host.canIUse?.('exitMiniProgram') === false) return; } catch { return; }
  const exit = host.exitMiniProgram.bind(host);
  return fail => exit({
    fail: () => fail(new MizarError('SYSTEM_ERROR', 'Alipay did not exit the mini-program', { operation: 'exitMiniProgram' })),
  });
}
