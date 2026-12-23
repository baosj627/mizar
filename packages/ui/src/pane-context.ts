import { inject, provide } from '@mizar/vue';
import type { ComputedRef, InjectionKey } from '@mizar/vue';
import type { PaneFrame } from './pane-layout.ts';
const paneKey: InjectionKey<ComputedRef<PaneFrame | undefined>> = Symbol('mizar.pane-frame');
export function providePaneFrame(frame: ComputedRef<PaneFrame | undefined>) { provide(paneKey, frame); }
export function usePaneFrame() { return inject(paneKey, undefined); }
