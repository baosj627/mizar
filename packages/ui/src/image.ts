/** Portable image modes supported by both Lynx and Taro. */
export type MzImageMode = 'aspectFit' | 'aspectFill' | 'scaleToFill';

/** Use explicit class/style dimensions for predictable cross-target layout. */
export interface MzImageProps {
  src: string;
  mode?: MzImageMode;
  alt?: string;
  /** App 网络图默认进入视口后才提交加载。请提供明确宽高/占位尺寸；false 可显式立即加载。H5/小程序加载策略不变。 */
  lazyLoad?: boolean;
  /** 网络图首次显示渐显：App 使用原生过渡，H5/小程序采用框架图片动效；缓存、滚动与轻量模式跳过。默认开启。 */
  fade?: boolean;
  /** Android 内联 PNG 图集/小图标共用原尺寸解码，避免按显示尺寸重复缓存。大图请保持默认。 */
  sharedBitmap?: boolean;
  /** App/H5 managed persistent cache; does not disable the renderer's own HTTP cache. */
  cache?: boolean;
  /** Shared LRU pool for the same count/age policy. Default: 100 images. */
  cacheMaxCount?: number;
  /** Sliding lifetime in milliseconds. A successful cache hit renews it. Default: 24 hours. */
  cacheMaxAge?: number;
}
