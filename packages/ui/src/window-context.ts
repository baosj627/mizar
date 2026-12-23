import { inject, provide } from '@mizar/vue';
import type { InjectionKey } from '@mizar/vue';
import type { WindowController } from './window.ts';
export * from './window.ts';
const windowContextKey: InjectionKey<WindowController> = Symbol('mizar.window-context');
export function provideWindowContext(controller: WindowController): void { provide(windowContextKey, controller); }
export function useWindowContext(): WindowController | undefined { return inject(windowContextKey, undefined); }
