declare const __MIZAR_TARGET__: 'web' | 'lynx' | 'taro';
declare const __MIZAR_MINIPROGRAM_PLATFORM__: 'mp-weixin' | 'mp-alipay';
declare const __MIZAR_RPX_INCLUDE_WIDTH__: number;
declare const __MIZAR_RESPONSIVE__: import('@mizar/ui').MzResponsiveConfig;
declare const __MIZAR_ENVIRONMENT__: string;
declare const __MIZAR_DEMO_API__: string;
declare const __MIZAR_WECHAT_QR_MODULE__: string;
declare const __MIZAR_WECHAT_QR_SUBPACKAGE__: boolean;
declare module '*.vue' {
  import type { DefineComponent } from 'vue';
  const component: DefineComponent<object, object, unknown>;
  export default component;
}

declare const __MIZAR_NATIVE_STARTUP__: boolean;
declare const __MIZAR_APP_MAIN_THREAD_GESTURES__: boolean;
declare module '@mizar/application-entry' {
  export function bootstrapApplication(startup?: import('../toolchains/lynx/native-startup-lifetime.ts').NativeStartupBridge): void;
}
