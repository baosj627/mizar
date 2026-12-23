import { LynxMediaResourceFetcher, LynxResourceRequest } from '@lynx/lynx';

// Lynx 的原生图片路径会调用媒体 Fetcher；必须提供真实对象，不能省略为 undefined。
// 缓存和 URL 解析仍由原有链路负责，这里保留网络、本地与打包资源的原始地址。
export class MizarMediaResourceFetcher extends LynxMediaResourceFetcher {
  shouldRedirectUrl(request: LynxResourceRequest): string {
    return request.url;
  }
}
