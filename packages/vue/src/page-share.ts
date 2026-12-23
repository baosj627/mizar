import { inject, onUnmounted, provide } from '@mizar/vue';
import type { InjectionKey } from '@mizar/vue';
import type { WechatPageEvent, WechatPageEventHandlers, WechatPageEvents } from './page-share-core.ts';
export type { ShareAppMessageEvent, ShareAppMessageContent, ShareAppMessageResult, ShareTimelineContent, AddToFavoritesEvent, AddToFavoritesContent } from './page-share-core.ts';

// 独立于业务路由的 PageContext：逻辑页面可以重建上下文，但分享必须归属实际微信页面。
const wechatPageEventsKey: InjectionKey<WechatPageEvents> = Symbol('mizar.wechat-page-events');
export function provideWechatPageEvents(events: WechatPageEvents): void { provide(wechatPageEventsKey, events); }
function register<K extends WechatPageEvent>(event: K, handler: WechatPageEventHandlers[K]): void {
  const events = inject(wechatPageEventsKey, undefined);
  // App/H5 没有微信菜单事件；公共导入保持可用，但不会伪造分享或拉起别的平台 API。
  if (events) onUnmounted(events.register(event, handler));
}
/** 微信小程序：右上角菜单/分享按钮。path 使用 mizar.config.ts 中的逻辑路径。 */
export function onShareAppMessage(handler: WechatPageEventHandlers['shareAppMessage']): void { register('shareAppMessage', handler); }
/** 微信小程序：分享到朋友圈。仅支持同步返回，query 不含问号。 */
export function onShareTimeline(handler: WechatPageEventHandlers['shareTimeline']): void { register('shareTimeline', handler); }
/** 微信小程序：收藏当前页面。仅支持同步返回，query 不含问号。 */
export function onAddToFavorites(handler: WechatPageEventHandlers['addToFavorites']): void { register('addToFavorites', handler); }
