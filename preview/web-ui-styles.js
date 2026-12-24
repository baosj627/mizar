export function allowWebLiveGlassFilter(r){return!(r?.connection?.saveData===!0||r?.hardwareConcurrency>0&&r.hardwareConcurrency<=4||r?.deviceMemory>0&&r.deviceMemory<=4)}export const mizarWebUIStyleRules=Object.freeze([...allowWebLiveGlassFilter(globalThis.navigator)?[`@media (update: fast) and (prefers-reduced-motion: no-preference) {
      .mz-press-overlay { -webkit-backdrop-filter: blur(7px); backdrop-filter: blur(7px); }
    }`]:[],`@supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
    .mz-material-surface.mz-material-fallback {
      background-color: rgba(24, 27, 32, .58);
      -webkit-backdrop-filter: blur(8px); backdrop-filter: blur(8px);
    }
    .mz-material-surface.mz-material-fallback.mz-material-light { background-color: rgba(251, 251, 253, .78); }
  }`,...allowWebLiveGlassFilter(globalThis.navigator)?[`@media (update: fast) {
      @supports ((backdrop-filter: blur(1px)) or (-webkit-backdrop-filter: blur(1px))) {
        .mz-material-surface.mz-material-live-fallback {
          -webkit-backdrop-filter: blur(6px) saturate(1.15); backdrop-filter: blur(6px) saturate(1.15);
        }
      }
    }`]:[],`@media (prefers-reduced-motion: reduce) {
    .mz-material-surface.mz-material-live-fallback { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
  }`,`@media (prefers-reduced-transparency: reduce), (prefers-contrast: more), (forced-colors: active) {
    .mz-press-overlay { -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
    .mz-dock-plane__coating { display: none !important; }
    /* Web Core may insert each top-level rule at the start of its sheet.
       Accessibility preferences must win independently of injection order. */
    .mz-material-surface.mz-material-fallback { background-color: #25282e !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
    .mz-material-surface.mz-material-fallback.mz-material-light { background-color: #fafafa !important; background-image: none !important; }
    .mz-material-surface.mz-material-live-fallback { background-color: #25282e !important; background-image: none !important; -webkit-backdrop-filter: none !important; backdrop-filter: none !important; }
    .mz-glass-passive { background-color: #25282e !important; background-image: none !important; }
    .mz-glass-passive-light { background-color: #fafafa !important; background-image: none !important; }
  }`,`x-image.mz-image[auto-size] {
    display: contents;
  }`,`x-input.mz-input::part(form), x-input.mz-input::part(input),
  x-textarea.mz-textarea::part(form), x-textarea.mz-textarea::part(textarea) {
    box-sizing: inherit;
    border-radius: inherit;
    min-width: inherit;
    max-width: inherit;
    min-height: inherit;
    max-height: inherit;
  }`]);
