import { conditionalBundleBaseURL } from '../conditional/build-context.mjs';

/** Downloaded native templates do not provide a document URL for relative
 * images. Match the release directory, or keep the image in the template.
 * Explicit ?inline resources remain controlled by the bundler. */
export function nativeAssetPolicy({ target, mode, environment, baseURL = '', platform, delivery = 'embedded' } = {}) {
  // H5 发行：页面实际展示时才下载大图，避免整个站的图片先随 main.web.bundle
  // 下载、解码。保留微小图标内联，explicit ?inline 与原生离线基座不受影响。
  if (target !== 'lynx') return { inlineLimit: mode === 'production' ? 4 * 1024 : 256 * 1024 };
  if (delivery !== 'embedded' && delivery !== 'ota') throw new Error('Invalid MIZAR_NATIVE_ASSET_DELIVERY; expected embedded or ota.');
  // 内置/调试模板不依赖 OTA 服务器。只有 OTA 入口同时发行外部资源与清单。
  if (delivery === 'embedded' || mode === 'development') return { inlineLimit: Number.MAX_SAFE_INTEGER };
  if (environment !== 'production' || !baseURL) return { inlineLimit: Number.MAX_SAFE_INTEGER };
  return { inlineLimit: 4096, assetPrefix: conditionalBundleBaseURL(baseURL, platform) };
}

