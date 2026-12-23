/** UI/backend-private bridge. Mounting a normal MzCamera is inert. */
export interface TaroCameraSurface {
  mount(position: 'front' | 'back'): Promise<{ maxZoom: number }>;
  detach(): Promise<void>;
  context(): unknown;
  setFlash(mode: string): Promise<void>;
  state(value: unknown): void;
  stopped?: () => void;
}
const surfaces = new WeakMap<object, Map<string, TaroCameraSurface>>();
export function registerTaroCameraSurface(runtime: object, viewId: string, surface: TaroCameraSurface) {
  let views = surfaces.get(runtime); if (!views) { views = new Map(); surfaces.set(runtime, views); }
  if (views.has(viewId) && views.get(viewId) !== surface) throw new Error('Camera view token is already mounted');
  views.set(viewId, surface);
  return () => { if (views?.get(viewId) !== surface) return; views.delete(viewId); if (!views.size) surfaces.delete(runtime); surface.stopped?.(); };
}
export function getTaroCameraSurface(runtime: object, viewId: string) { return surfaces.get(runtime)?.get(viewId); }
