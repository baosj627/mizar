import { onScopeDispose, watch } from '@mizar/vue';
import { mz } from '@mizar/core';
import type { WindowInfo, SystemInfo } from '@mizar/core';
import { useWindowInfo } from '@mizar/ui';
// #ifdef APP
import { useNativeListEvent } from '../../ui/src/virtual-list/native-list-event.ts';
// #endif
// #ifdef MP
import Taro from '@tarojs/taro';
import { resolveCompatNavigationTop } from './navigation-inset';
// #endif

let measured: (WindowInfo & Partial<SystemInfo>) | null = null;
/** Bootstrap supplies a real measurement before legacy synchronous consumers
 * mount; resize/show observers replace it without inventing device dimensions. */
export function setCompatViewportSnapshot(info: Pick<WindowInfo, 'windowWidth' | 'windowHeight'> & Partial<SystemInfo>) {
  if (!Number.isFinite(info.windowWidth) || !Number.isFinite(info.windowHeight) || info.windowWidth <= 0 || info.windowHeight <= 0) throw new Error('A measured viewport is required');
  // A full WindowInfo is authoritative, even if a physical feature is now absent.
  // Keep platform metadata and tolerate legacy size-only notifications without
  // reusing geometry across a different viewport or leaking a stale native fallback.
  const fresh = 'safeAreaInsets' in info || !measured
    || measured.windowWidth !== info.windowWidth || measured.windowHeight !== info.windowHeight;
  const previous = fresh ? null : measured;
  const safe = 'safeAreaInsets' in info ? info.safeAreaInsets : previous?.safeAreaInsets;
  const bar = info.topBarRegion ?? previous?.topBarRegion, dock = info.trailingBarRegion ?? previous?.trailingBarRegion;
  const rects = info.safeAreaOcclusions ?? previous?.safeAreaOcclusions;
  measured = { ...measured, ...info, safeAreaInsets: safe ? { ...safe } : null,
    foldPosture: info.foldPosture ?? previous?.foldPosture, trailingBarRegion: dock && { ...dock },
    topBarRegion: bar && { ...bar }, safeAreaOcclusions: rects?.map(rect => ({ ...rect })) };
}

/** UI-only compatibility snapshot. Native/browser access stays in this renderer boundary. */
export function readCompatViewport() {
  const runtime = globalThis as any;
  const native = runtime.lynx?.SystemInfo ?? runtime.SystemInfo ?? {};
  if (measured) {
    const ratio = Number(measured.pixelRatio) || Number(native.pixelRatio) || 1;
    return { ...native, ...measured, pixelRatio: ratio, pixelWidth: measured.windowWidth * ratio,
      pixelHeight: measured.windowHeight * ratio, platform: measured.platform || native.platform || '' };
  }
  const ratio = Number(native.pixelRatio) || Number(runtime.devicePixelRatio) || 1;
  const width = Number(native.pixelWidth) / ratio || Number(runtime.innerWidth) || 375;
  const height = Number(native.pixelHeight) / ratio || Number(runtime.innerHeight) || 812;
  return { ...native, pixelRatio: ratio, pixelWidth: width * ratio, pixelHeight: height * ratio,
    windowWidth: width, windowHeight: height,
    platform: String(runtime.lynx?.__globalProps?.requestPlatform || native.platform || '') };
}

/** UI obstruction inset only; does not pretend the menu is a status bar. */
export function readCompatNavigationSafeTop(statusBarTop: number): number {
  // #ifdef MP
  const viewport = readCompatViewport();
  try {
    return resolveCompatNavigationTop(statusBarTop, viewport.windowWidth, viewport.windowHeight, Taro.getMenuButtonBoundingClientRect());
  } catch { /* An unavailable native rectangle must not invent a device size. */ }
  // #endif
  return statusBarTop;
}

/** Legacy UI lifecycle events are backed by the Mizar application lifecycle. */
export function useCompatGlobalEvent(name: string, listener: (...args: any[]) => void) {
  let alive = true; let stop: (() => void) | undefined;
  onScopeDispose(() => { alive = false; stop?.(); });
  // #ifdef APP
  if (name === 'MizarListItemLifecycle') { useNativeListEvent(name, listener); return; }
  // #endif
  if (name === 'onGlobalPropsChanged') {
    const viewport = useWindowInfo();
    stop = watch(viewport, value => { if (alive && value) { setCompatViewportSnapshot(value); listener(value); } });
  } else if (name === 'appPaused' || name === 'appResumed') {
    let previous: boolean | undefined;
    const subscribe = async () => {
      const off = await mz.onAppStateChange(state => {
        if (!alive) return;
        const active = state.state === 'foreground';
        if (state.state === 'unknown') return;
        if (active === previous) return;
        previous = active;
        if (active === (name === 'appResumed')) listener();
      });
      if (alive) stop = off; else off();
    };
    void subscribe().catch(() => {});
  } else {
    stop = mz.on(name, payload => listener(...(Array.isArray(payload) ? payload : [payload])));
  }
}
