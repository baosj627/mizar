import { defineComponent, h } from '@mizar/vue';

export type DockOptics = 'none' | 'glass' | 'ambient';
declare const lynx: { __globalProps?: { mizarDockRailGlass?: unknown } } | undefined;

/** Registration is a synchronous, host-lifetime capability. Never reparent a live page on a late bridge reply. */
export function hasDockExtensionHost() {
  return typeof __MIZAR_TARGET__ !== 'undefined' && __MIZAR_TARGET__ === 'lynx' && typeof lynx !== 'undefined'
    && lynx?.__globalProps?.mizarDockRailGlass === 3;
}

export const DockOpticalHost = defineComponent({
  name: 'DockOpticalHost',
  props: { native: Boolean, railWidth: Number, ambientContent: Boolean, ambientScene: String },
  setup(props, { slots }) {
    // The fallback is a Fragment: old hosts, Mini Programs and the DOM don't gain a new layout ancestor.
    const native = props.native;
    return () => {
      const children = slots.default?.() ?? [];
      if (!native) return children;
      return h('mizar-dock-extension', {
        class: 'mz-dock-plane__host', flatten: false, 'event-through': true,
        'user-interaction-enabled': false, 'accessibility-element': false, 'aria-hidden': 'true',
        'rail-width': props.railWidth ?? 0, 'ambient-content': props.ambientContent,
        'ambient-scene': props.ambientContent ? props.ambientScene ?? '' : ''
      }, [h('view', { class: 'mz-dock-plane__source', flatten: false }, children)]);
    };
  }
});
