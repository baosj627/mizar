import { computed, inject, provide, shallowRef } from '@mizar/vue';
import type { ComputedRef } from '@mizar/vue';
import type { PaneFrame } from './pane-layout.ts';
import type { PageContext } from '../../vue/src/page-context-core.ts';

// Internal host ownership only. No selector or native node is a business API.
export function createPortalLayers() {
  const entries = shallowRef<{ key: symbol; passthrough: boolean }[]>([]);
  return {
    // UIKit hit-testing is separate from Lynx JS pointer/event-through.
    // Empty/nonmodal hosts must not block the underlying native scroll view.
    nativeInteraction: computed(() => entries.value.some(entry => !entry.passthrough)),
    acquire(passthrough = false) {
      if (entries.value.length >= 64) throw new Error('The portal host has reached its 64-layer limit');
      const key = Symbol('portal-layer'); entries.value = [...entries.value, { key, passthrough }];
      return { order: computed(() => entries.value.findIndex(entry => entry.key === key)), setPassthrough(value: boolean) { entries.value = entries.value.map(entry => entry.key === key ? { ...entry, passthrough: value } : entry); }, release() { entries.value = entries.value.filter(value => value.key !== key); } };
    },
  };
}
export interface PortalHost { target: string; ready: ComputedRef<boolean>; layers: ReturnType<typeof createPortalLayers> }
export interface PagePortalHost { host: PortalHost; frame: ComputedRef<PaneFrame | undefined> }
const hostKey = 'mizar.ui.private.portal-host'; const pageKey = 'mizar.ui.private.page-portal-host';
let sequence = 0;
export function createPortalHost(ready: ComputedRef<boolean>): PortalHost { return { target: 'mz-portal-host-' + ++sequence, ready, layers: createPortalLayers() }; }
export function providePortalHost(host: PortalHost) { provide(hostKey, host); }
export function usePortalHost() { return inject<PortalHost | undefined>(hostKey, undefined); }
export function providePagePortalHost(frame: ComputedRef<PaneFrame | undefined>) { const host = usePortalHost(); if (host) provide(pageKey, { host, frame }); }
export function usePagePortalHost() { return inject<PagePortalHost | undefined>(pageKey, undefined); }
const nativeLayers = new WeakMap<PageContext, ReturnType<typeof createPortalLayers>>();
export function nativePagePortalLayers(page: PageContext) { let layers = nativeLayers.get(page); if (!layers) { layers = createPortalLayers(); nativeLayers.set(page, layers); } return layers; }
