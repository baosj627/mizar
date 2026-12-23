import { computed, inject, onUnmounted, provide, shallowRef } from '@mizar/vue';
import type { ComputedRef, InjectionKey } from '@mizar/vue';
import type { SafeAreaEdge } from './safe-area.ts';

interface NavbarRegistration { id: symbol; transfersTop: () => boolean }
interface PageNavbarLayout {
  /** Insets already consumed outside this page's own coordinate frame. */
  inherited: ComputedRef<readonly SafeAreaEdge[]>;
  transfersTop: ComputedRef<boolean>;
  register(transfersTop: () => boolean): { ownsTop: ComputedRef<boolean>; release: () => void };
}
const key: InjectionKey<PageNavbarLayout> = Symbol('mizar.ui.page-navbar-layout');

/** The nearest page owns its registrations; cached pages and panes never share a lease. */
export function providePageNavbarLayout(inherited: ComputedRef<readonly SafeAreaEdge[]>) {
  const registrations = shallowRef<readonly NavbarRegistration[]>([]);
  const owner = computed(() => registrations.value.find(item => item.transfersTop())?.id);
  const layout: PageNavbarLayout = {
    inherited,
    transfersTop: computed(() => owner.value !== undefined),
    register(transfersTop) {
      const id = Symbol('navbar');
      registrations.value = [...registrations.value, { id, transfersTop }];
      let active = true;
      return {
        ownsTop: computed(() => active && owner.value === id),
        release() {
          if (!active) return;
          active = false;
          registrations.value = registrations.value.filter(item => item.id !== id);
        },
      };
    },
  };
  provide(key, layout);
  return layout;
}

/** Reopen only the page-owned safe edges that an absolute/navbar surface must draw itself. */
export function useNavbarPageLayout(options: () => { immersive: boolean; overlay: boolean; safeArea: boolean; measuredTitleRow?: boolean; nativeNavigation?: boolean }, consumed: ComputedRef<readonly SafeAreaEdge[]>) {
  const page = inject(key, undefined);
  const lease = page?.register(() => {
    const value = options();
    // A native-composited navbar owns the status/title strip even when the
    // caller normally lets MzPage consume safe areas (safeArea=false).
    return value.nativeNavigation === true || value.safeArea && (value.immersive || value.overlay || value.measuredTitleRow === true);
  });
  if (lease) onUnmounted(lease.release);
  return computed(() => {
    if (!page) return consumed.value;
    const value = options();
    const reopened: readonly SafeAreaEdge[] = value.overlay ? ['top', 'left', 'right'] : lease?.ownsTop.value ? ['top'] : [];
    return consumed.value.filter(edge => !reopened.includes(edge) || page.inherited.value.includes(edge));
  });
}
