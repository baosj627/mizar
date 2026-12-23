import { inject, provide } from '@mizar/vue';
import type { ComputedRef, InjectionKey } from '@mizar/vue';
const key: InjectionKey<ComputedRef<boolean>> = Symbol('mizar.ui.private.tab-visible');
export function provideTabVisibility(value: ComputedRef<boolean>) { provide(key, value); }
export function useTabVisibility() { return inject(key, undefined); }
