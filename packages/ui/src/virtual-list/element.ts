import { computed, onUnmounted, shallowRef, useAttrs } from '@mizar/vue';
import { useRpxRenderer } from '../use-rpx-renderer.ts';
import { useNavigationEvent } from '../use-navigation-event.ts';
import { usesLynxCatch } from '../lynx-event-binding.ts';
import { createCompatWebLongPress } from './web-longpress.ts';
// #ifdef MP-WEIXIN
import { queryTaroRects } from '../primitives/taro-scroll-query.ts';
import { useTaroCompatScroll } from './taro-scroll.ts';
import { taroTextAttrs } from '../taro-text.ts';
// #endif
let sequence = 0;
declare const SystemInfo: { readonly platform?: string } | undefined;
const androidButtons = typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx'
  && typeof SystemInfo !== 'undefined' && SystemInfo?.platform === 'Android';
const navigationClickAttribute = /^(?:on(?:Tap|Click)(?:Once|Capture|Passive)*|(?:bind|catch):?(?:tap|click)|capture-(?:bind|catch):(?:tap|click))$/;
// H5 同样经 vue-lynx 的 nodeOps 绑定事件；小程序由 Taro 处理监听数组。
const lynxEvents = typeof __MIZAR_TARGET__ !== 'undefined' && (__MIZAR_TARGET__ === 'lynx' || __MIZAR_TARGET__ === 'web');
type Call = { method: string; params?: Record<string, any>; success?(value: any): void; fail?(error: any): void };
/** Preserves original ShadowElement.invoke and all raw attributes/event payloads. */
export function useCompatElement(kind: string, bindElementRef = false) {
  const element = shallowRef<any>(); const attrs = useAttrs();
  const { attrs: responsiveAttrs } = useRpxRenderer();
  const withEventSource = useNavigationEvent();
  // 列表中的文本和布局节点通常没有点击监听，首次绑定时才为实例分配缓存。
  let clickHandlers: WeakMap<Function, Function> | undefined;
  let clickArrays: WeakMap<any[], { original: any[]; wrapped: any }> | undefined;
  // 仅给点击绑定来源；滚动/触摸高频事件不包装。
  function bindClickSource(listener: any): any {
    if (Array.isArray(listener)) {
      clickArrays ??= new WeakMap();
      const cached = clickArrays.get(listener);
      if (cached && cached.original.length === listener.length && cached.original.every((item, index) => item === listener[index])) return cached.wrapped;
      const handlers = listener.map(bindClickSource);
      const wrapped = lynxEvents ? function(this: unknown, ...args: any[]) {
        // Lynx 的事件表只调用一个函数；同一节点合并的监听仍须按原顺序执行。
        let last;
        for (const handler of handlers) if (typeof handler === 'function') last = handler.apply(this, args);
        return last;
      } : handlers;
      if (lynxEvents && usesLynxCatch(listener)) Object.assign(wrapped, { _lynxCatch: true });
      clickArrays.set(listener, { original: listener.slice(), wrapped });
      return wrapped;
    }
    if (typeof listener !== 'function') return listener;
    clickHandlers ??= new WeakMap();
    const cached = clickHandlers.get(listener);
    if (cached) return cached;
    const wrapped = function(this: unknown, ...args: any[]) {
      return withEventSource(() => listener.apply(this, args));
    };
    if (lynxEvents && usesLynxCatch(listener)) Object.assign(wrapped, { _lynxCatch: true });
    clickHandlers.set(listener, wrapped);
    return wrapped;
  }
  const id = computed(() => typeof attrs.id === 'string' ? attrs.id : internalId);
  const internalId = 'mz-compat-' + (++sequence); let alive = true;
  let webLongPress: ReturnType<typeof createCompatWebLongPress> | undefined;
  // #ifdef MP-WEIXIN
  const command = shallowRef<Record<string, any>>({});
  const scroll = kind === 'scroll-view' || kind === 'list' ? useTaroCompatScroll(element, () => attrs) : undefined;
  // #endif
  onUnmounted(() => { alive = false; webLongPress?.dispose(); });
  function invoke(call: Call) {
    if (element.value?.invoke) return element.value.invoke(call);
    return { exec() {
      if (!alive) { call.fail?.({ code: 'CANCELLED', message: 'UI owner disposed' }); return; }
      const node = element.value;
      if (call.method === 'boundingClientRect') {
        if (typeof node?.getBoundingClientRect === 'function') { call.success?.(node.getBoundingClientRect()); return; }
        // #ifdef MP-WEIXIN
        void queryTaroRects([id.value]).then(([rect]) => { if (alive) call.success?.(rect); else call.fail?.({ code: 'CANCELLED' }); }, error => call.fail?.(error));
        return;
        // #endif
      }
      if (call.method === 'scrollTo' || call.method === 'scrollToOffset') {
        const value = call.params ?? {};
        if (typeof node?.scrollTo === 'function') { node.scrollTo({ top: value.offset ?? value.y ?? value.top ?? 0, left: value.x ?? value.left ?? 0, behavior: value.smooth || value.animated ? 'smooth' : 'auto' }); call.success?.({}); return; }
        // #ifdef MP-WEIXIN
        if (scroll) { scroll.scrollTo(value, { success: () => call.success?.({}), fail: call.fail }); return; }
        command.value = { 'scroll-top': Number(value.offset ?? value.y ?? value.top ?? 0), 'scroll-left': Number(value.x ?? value.left ?? 0), 'scroll-with-animation': Boolean(value.smooth ?? value.animated) };
        call.success?.({}); return;
        // #endif
      }
      // #ifdef MP-WEIXIN
      if ((kind === 'viewpager' || kind === 'x-swiper') && call.method === 'selectTab') {
        const index = call.params?.index;
        if (!Number.isInteger(index) || index < 0) { call.fail?.({ code: 'INVALID_ARGUMENT' }); return; }
        command.value = { current: index, duration: call.params?.smooth === false ? 0 : 300 };
        call.success?.({}); return;
      }
      // #endif
      call.fail?.({ code: 'UNSUPPORTED', message: `The active renderer does not support ${kind}.${call.method}` });
    } };
  }
  function renderAttrs() {
    let result: Record<string, any> = { id: id.value, ...attrs };
    // 显式选择单次 v-bind 的壳把 ref 放进同一个对象，避免 mergeProps 拷贝 style。
    // 保留原 Ref 对象、ref_key 和 Vue 挂载/卸载时序；其余组件维持原模板 ref。
    if (bindElementRef) { result.ref = element; result.ref_key = 'element'; }
    // #ifdef MP-WEIXIN
    Object.assign(result, command.value);
    if (kind === 'text') result = taroTextAttrs(result);
    if (kind === 'scroll-view' || kind === 'list') {
      const horizontal = result['scroll-orientation'] === 'horizontal';
      result['scroll-x'] ??= horizontal;
      result['scroll-y'] ??= !horizontal;
      if (result.bindscroll) { result.onScroll ??= result.bindscroll; delete result.bindscroll; }
      if (result.bindscrolltolower) { result.onScrolltolower ??= result.bindscrolltolower; delete result.bindscrolltolower; }
      if (kind === 'list') result['enable-flex'] = true;
      result = scroll!.attrs(result);
    }
    if (kind === 'viewpager') {
      result.current ??= result['initial-select-index'];
      const listener = result.onChange;
      if (listener) result.onChange = (event: any) => listener({ ...event, detail: { ...event.detail, position: event.detail?.current, index: event.detail?.current } });
    }
    // #endif
    for (const name of Object.keys(result)) {
      if (navigationClickAttribute.test(name)) result[name] = bindClickSource(result[name]);
    }
    // Lynx 默认为命中点至页面根的每个祖先派发 :active。独立按钮保留自身按压，
    // 不联动外层列表/页面。仅限制伪类；点击、拖动与无障碍事件照常传播。
    if (androidButtons && kind === 'view' && result.role === 'button' && typeof result.onTap === 'function' &&
        !('enable-touch-pseudo-propagation' in result) && !('enableTouchPseudoPropagation' in result)) {
      result['enable-touch-pseudo-propagation'] = false;
    }
    if (typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'web') {
      if (typeof attrs.onLongpress === 'function' || Array.isArray(attrs.onLongpress)) {
        webLongPress ??= createCompatWebLongPress(() => attrs.onLongpress, () => alive);
        result = webLongPress.attrs(result);
      } else webLongPress?.dispose();
    }
    return responsiveAttrs(result);
  }
  const exposed = { invoke, get nativeElement() { return element.value; }, get parent() { return element.value?.parent; }, get $el() { return element.value; }, getBoundingClientRect() { return element.value?.getBoundingClientRect?.(); } };
  function setScrollEnabled(enabled: boolean) {
    // #ifdef MP-WEIXIN
    scroll?.setEnabled(enabled);
    // #endif
  }
  return { element, renderAttrs, exposed, setScrollEnabled };
}
