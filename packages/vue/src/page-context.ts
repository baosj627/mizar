import { inject, onUnmounted, provide } from '@mizar/vue';
import type { InjectionKey } from '@mizar/vue';
import type { PageContext, PageLifecycle, PageQuery } from './page-context-core.ts';

const pageContextKey: InjectionKey<PageContext> = Symbol('mizar.page-context');
export function providePageContext(context: PageContext): void { provide(pageContextKey, context); }
/** 弹层与应用级控件未必属于页面，事件来源绑定允许没有页面上下文。 */
export function useOptionalPageContext(): PageContext | undefined { return inject(pageContextKey, undefined); }
export function usePageContext(): PageContext {
  const context = inject(pageContextKey);
  if (!context) throw new Error('Mizar page context has not been provided by the target runtime');
  return context;
}
function lifecycle(event: PageLifecycle, handler: (payload: unknown) => void): void {
  const stop = usePageContext().on(event, handler);
  onUnmounted(stop);
}
export function onLoad(handler: (query: PageQuery) => void): void {
  lifecycle('load', payload => handler(payload as PageQuery));
}
export function onReady(handler: () => void): void { lifecycle('ready', handler); }
export function onShow(handler: () => void): void { lifecycle('show', handler); }
export function onHide(handler: () => void): void { lifecycle('hide', handler); }
export function onUnload(handler: () => void): void { lifecycle('unload', handler); }
