/**
 * H5-only corrections for the DOM-backed Lynx primitives.
 *
 * Web Core 0.20.2 renders x-input and its shadow form as display: contents.
 * Its inner HTML input inherits width, padding and border but not box-sizing,
 * border-radius or size constraints. This changes MzInput's border-box contract
 * into content-box and lets the actual field overflow its allocated width.
 *
 * Both parts must inherit: the input's real parent is the shadow form, so
 * patching only the input would still inherit the form's initial values.
 * Install through lynx-view.injectStyleRules, not a business-page stylesheet.
 */
// 一次性读取可用的浏览器能力提示，不在直播中采样帧率，也不监听设备状态。
// 未提供硬件提示的浏览器仍需通过 CSS 快速显示、滤镜支持和用户偏好检查。
export function allowWebLiveGlassFilter(hints) {
  return !(hints?.connection?.saveData === true
    || (hints?.hardwareConcurrency > 0 && hints.hardwareConcurrency <= 4)
    || (hints?.deviceMemory > 0 && hints.deviceMemory <= 4));
}
export const mizarWebUIStyleRules = Object.freeze([
  ...(allowWebLiveGlassFilter(globalThis.navigator) ? [
    `@media (update: fast) and (prefers-reduced-motion: no-preference) {
      .mz-press-overlay { -webkit-backdrop-filter: blur(7px); backdrop-filter: blur(7px); }
    }`
  ] : []),
  // 用 Web Core 的 shadow stylesheet，避免让原生 Lynx 或微信解析浏览器滤镜。
  `@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .mz-material-surface.mz-material-fallback {
      background-color: rgba(24, 27, 32, .58);
      -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
    }
    .mz-material-surface.mz-material-fallback.mz-material-light { background-color: rgba(251, 251, 253, .78); }
  }`,
  // 滤镜只作用于文字下方的两个小面积背景节点，不模糊前景、不滤镜整个视频。
  ...(allowWebLiveGlassFilter(globalThis.navigator) ? [
    `@media (update: fast) {
      @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
        .mz-material-surface.mz-material-live-fallback {
          -webkit-backdrop-filter: blur(6px) saturate(1.15); backdrop-filter: blur(6px) saturate(1.15);
        }
      }
    }`,
  ] : []),
  `@media (prefers-reduced-motion: reduce) {
    .mz-material-surface.mz-material-live-fallback { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
  }`,
  `@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
    .mz-press-overlay { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
    .mz-dock-plane__coating { display: none !important; }
    /* Web Core may insert each top-level rule at the start of its sheet.
       Accessibility preferences must win independently of injection order. */
    .mz-material-surface.mz-material-fallback { background-color: #25282e !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
    .mz-material-surface.mz-material-fallback.mz-material-light { background-color: #fafafa !important; background-image: none !important; }
    .mz-material-surface.mz-material-live-fallback { background-color: #25282e !important; background-image: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
    .mz-glass-passive { background-color: #25282e !important; background-image: none !important; }
    .mz-glass-passive-light { background-color: #fafafa !important; background-image: none !important; }
  }`,
  // Web Elements 的自适应图片依赖 display: contents 让内部 img 撑开布局。
  // MzImage 的公共 flex 样式会覆盖它，配合上游 contain: strict 导致图片高为 0。
  // 只恢复 H5 auto-size 的原生规则，固定尺寸图片和 App/小程序均不受影响。
  `x-image.mz-image[auto-size] {
    display: contents;
  }`,
  `x-input.mz-input::part(form), x-input.mz-input::part(input),
  x-textarea.mz-textarea::part(form), x-textarea.mz-textarea::part(textarea) {
    box-sizing: inherit;
    border-radius: inherit;
    min-width: inherit;
    max-width: inherit;
    min-height: inherit;
    max-height: inherit;
  }`,
]);
