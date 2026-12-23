import { attachRuntimeDiagnostics } from '../packages/core/src/runtime-diagnostics.ts';
import type { Mizar } from '../packages/core/src/types.ts';

interface AppErrorConfig { errorHandler?: (error: unknown, instance: any, info: string) => void }
interface EventScope {
  addEventListener?(name: string, listener: (event: any) => void): void;
  removeEventListener?(name: string, listener: (event: any) => void): void;
}
/** Bootstrap only. Keep Vue's previous handler and the platform's normal errors. */
export function installVueRuntimeDiagnostics(runtime: Mizar, config: AppErrorConfig, globalScope?: EventScope) {
  const vue = attachRuntimeDiagnostics(runtime, 'vue', ['error']);
  const previous = config.errorHandler;
  const handler = (error: unknown, instance: unknown, info: string) => {
    vue.error(error, info);
    if (previous) previous(error, instance, info);
    else console.error('[Mizar:vue]', error);
  };
  config.errorHandler = handler;
  let stopGlobal = () => {};
  if (typeof globalScope?.addEventListener === 'function' && typeof globalScope.removeEventListener === 'function') {
    const source = attachRuntimeDiagnostics(runtime, 'worker', ['error', 'unhandledRejection']);
    const error = (event: any) => source.error(event.error ?? event.message);
    const rejection = (event: any) => source.unhandledRejection(event.reason);
    globalScope.addEventListener('error', error); globalScope.addEventListener('unhandledrejection', rejection);
    stopGlobal = () => { globalScope.removeEventListener!('error', error); globalScope.removeEventListener!('unhandledrejection', rejection); source.dispose(); };
  }
  return () => { if (config.errorHandler === handler) config.errorHandler = previous; stopGlobal(); vue.dispose(); };
}
