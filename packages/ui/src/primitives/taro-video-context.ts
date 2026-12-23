import type Taro from '@tarojs/taro';
import { MizarError } from '../../../core/src/errors.ts';
import { inject, provide } from '@mizar/vue';
export interface TaroVideoQuerySignal { onCancel(listener: () => void): () => void }
export interface TaroVideoPageOwner { page: object; anchorId: string; active(): boolean; whenReady(signal?: TaroVideoQuerySignal): Promise<void> }
const pageOwnerKey = Symbol('mizar-taro-video-page-owner');
/** The framework page captures the native instance before deferred loading.
 * Descendants must not recover ownership from Taro's mutable Current.page. */
export function createTaroVideoPageOwner(page: object | null | undefined, anchorId: string) {
  if (!page) return undefined;
  let ready = false, visible = true, alive = true;
  const pending = new Set<{ resolve(): void; reject(error: unknown): void }>();
  const cancel = () => { for (const waiter of pending) waiter.reject(new MizarError('CANCELLED', 'The original video page retired')); pending.clear(); };
  const owner: TaroVideoPageOwner = { page, anchorId, active: () => ready && visible && alive, whenReady(signal) {
    if (!visible || !alive) return Promise.reject(new MizarError('CANCELLED', 'The original video page retired'));
    if (ready) return Promise.resolve();
    return new Promise<void>((resolve, reject) => {
      let stop = () => {};
      const waiter = { resolve: () => { pending.delete(waiter); stop(); resolve(); }, reject: (error: unknown) => { pending.delete(waiter); stop(); reject(error); } };
      pending.add(waiter); stop = signal?.onCancel(() => waiter.reject(new MizarError('CANCELLED', 'The pending video source retired'))) ?? stop;
    });
  } };
  return { owner, ready() { ready = true; if (visible && alive) { for (const waiter of pending) waiter.resolve(); pending.clear(); } }, show() { if (alive) visible = true; }, hide() { visible = false; cancel(); }, dispose() { alive = false; visible = false; cancel(); } };
}
export function provideTaroVideoPageOwner(owner: TaroVideoPageOwner | undefined) { provide(pageOwnerKey, owner); }
export function useTaroVideoPageOwner() { return inject<TaroVideoPageOwner | undefined>(pageOwnerKey, undefined); }
/** Resolve the actual native video through Taro's recursive component boundary.
 * A page-wide createVideoContext(id) cannot target that isolated native node. */
export function queryTaroVideoContext(
  runtime: Pick<typeof Taro, 'createSelectorQuery'>,
  owner: { page: object; anchorId?: string; active(): boolean; whenReady?(signal?: TaroVideoQuerySignal): Promise<void> } | undefined,
  id: string,
  active: () => boolean,
  signal?: TaroVideoQuerySignal,
): Promise<Taro.VideoContext> {
  return new Promise((resolve, reject) => {
    let settled = false, stopCancel = () => {};
    const finish = (error?: unknown, value?: Taro.VideoContext) => { if (settled) return; settled = true; clearTimeout(timer); stopCancel(); error ? reject(error) : resolve(value!); };
    const timer = setTimeout(() => finish(new MizarError('TIMEOUT', 'Native video context query did not complete')), 1500);
    const check = () => { if (!active() || !owner?.active()) throw new MizarError('CANCELLED', 'The original video surface retired'); };
    try {
      stopCancel = signal?.onCancel(() => finish(new MizarError('CANCELLED', 'The pending video source retired'))) ?? stopCancel;
      if (settled) return;
      if (!active() || !owner) throw new MizarError('CANCELLED', 'The original video surface retired');
      // Native onReady is an actual render-lifecycle barrier, not a timer or
      // retry. First navigation can mount the Vue child before that callback.
      void Promise.resolve(owner.whenReady?.(signal)).then(() => {
      if (settled) return; check();
      if (typeof runtime.createSelectorQuery !== 'function') throw new MizarError('UNSUPPORTED', 'Native video context queries are unavailable');
      if (!/^[A-Za-z][A-Za-z0-9_.:-]{0,95}$/.test(id) || owner!.anchorId !== undefined && !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(owner!.anchorId)) throw new MizarError('INVALID_ARGUMENT', 'An exact owned video id is required');
      const selector = (owner!.anchorId ? '#' + owner!.anchorId + ' >>> ' : '') + '#' + id;
      runtime.createSelectorQuery().in(owner!.page).select(selector).context(receipt => {
        if (settled) return;
        try {
          check();
          const native = receipt?.context as Taro.VideoContext | undefined;
          if (!native || ['play', 'pause', 'seek', 'stop', 'playbackRate', 'requestFullScreen', 'exitFullScreen'].some(name => typeof (native as unknown as Record<string, unknown>)[name] !== 'function')) throw new MizarError('MEDIA_ERROR', 'The owned native video context is unavailable');
          finish(undefined, native);
        } catch (error) { finish(error); }
      }).exec();
      }).catch(error => finish(error));
    } catch (error) { finish(error); }
  });
}
