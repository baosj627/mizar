/** 微信页面事件的公共数据契约，不依赖 Taro，也不向业务暴露原生页面实例。 */
export interface ShareAppMessageEvent {
  from?: 'button' | 'menu' | string;
  target?: object;
  webViewUrl?: string;
}
export interface ShareAppMessageContent { title?: string; path?: string; imageUrl?: string }
export interface ShareAppMessageResult extends ShareAppMessageContent {
  /** 微信最多等待 3 秒；应同时返回默认内容，超时由微信使用默认值。 */
  promise?: Promise<ShareAppMessageContent>;
}
export interface ShareTimelineContent { title?: string; query?: string; imageUrl?: string }
export interface AddToFavoritesEvent { webviewUrl?: string }
export interface AddToFavoritesContent { title?: string; query?: string; imageUrl?: string }
export interface WechatPageEventHandlers {
  shareAppMessage: (event: ShareAppMessageEvent) => ShareAppMessageResult | Promise<ShareAppMessageContent>;
  shareTimeline: () => ShareTimelineContent;
  addToFavorites: (event: AddToFavoritesEvent) => AddToFavoritesContent;
}
export type WechatPageEvent = keyof WechatPageEventHandlers;

/** 一页一个处理器，隐藏页面不参与其他页面分享；同步事件的返回值不可用普通 emit 丢弃。 */
export function createWechatPageEvents(options: {
  active(): boolean;
  currentPath(): string;
  currentQuery(): string;
  resolvePath(path: string): string;
  onError(error: unknown, event: WechatPageEvent): void;
}) {
  const handlers: Partial<WechatPageEventHandlers> = {};
  let disposed = false;
  function report(error: unknown, event: WechatPageEvent) { options.onError(error, event); }
  function content(value: ShareAppMessageContent, fallback: ShareAppMessageContent): ShareAppMessageContent {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new TypeError('onShareAppMessage must return share content');
    return { ...value, path: options.resolvePath(value.path ?? fallback.path!) };
  }
  function shareAppMessage(event: ShareAppMessageEvent): ShareAppMessageResult | undefined {
    if (disposed || !options.active() || !handlers.shareAppMessage) return;
    const fallback = { path: options.resolvePath(options.currentPath()) };
    try {
      const value = handlers.shareAppMessage(event);
      if (value && typeof (value as Promise<ShareAppMessageContent>).then === 'function') {
        return { ...fallback, promise: Promise.resolve(value).then(result => content(result, fallback), error => { report(error, 'shareAppMessage'); return fallback; }).catch(error => { report(error, 'shareAppMessage'); return fallback; }) };
      }
      const result = content(value as ShareAppMessageResult, fallback) as ShareAppMessageResult;
      if (result.promise) {
        const defaults = { title: result.title, path: result.path, imageUrl: result.imageUrl };
        result.promise = Promise.resolve(result.promise).then(resolved => content(resolved, defaults)).catch(error => { report(error, 'shareAppMessage'); return defaults; });
      }
      return result;
    } catch (error) { report(error, 'shareAppMessage'); return fallback; }
  }
  function synchronous(event: 'shareTimeline' | 'addToFavorites', payload?: AddToFavoritesEvent): ShareTimelineContent | undefined {
    if (disposed || !options.active() || !handlers[event]) return;
    const fallback = { query: options.currentQuery() };
    try {
      const value = event === 'shareTimeline' ? handlers.shareTimeline!() : handlers.addToFavorites!(payload ?? {});
      if (!value || typeof value !== 'object' || Array.isArray(value) || 'then' in value) throw new TypeError(`${event} must return content synchronously`);
      return { ...fallback, ...value };
    } catch (error) { report(error, event); return fallback; }
  }
  return {
    register<K extends WechatPageEvent>(event: K, handler: WechatPageEventHandlers[K]) {
      if (disposed) return () => {};
      if (handlers[event]) throw new Error(`Only one ${event} handler can be registered per page`);
      handlers[event] = handler;
      return () => { if (handlers[event] === handler) delete handlers[event]; };
    },
    shareAppMessage,
    shareTimeline: () => synchronous('shareTimeline'),
    addToFavorites: (event: AddToFavoritesEvent) => synchronous('addToFavorites', event),
    dispose() { disposed = true; delete handlers.shareAppMessage; delete handlers.shareTimeline; delete handlers.addToFavorites; },
  };
}
export type WechatPageEvents = ReturnType<typeof createWechatPageEvents>;
