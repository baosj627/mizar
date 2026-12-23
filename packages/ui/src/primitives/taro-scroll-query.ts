import Taro from '@tarojs/taro';
import type { ScrollQuerySignal } from '../scroll-owner.ts';
import { MizarError } from '../../../core/src/errors.ts';
type QueryOwner = { anchorId: string; active(): boolean };
type NativeQuery = { select(selector: string): { boundingClientRect(): unknown }; exec(callback: (values: unknown[]) => void): void };
type AlipayQueryPage = { createSelectorQuery?: () => NativeQuery };
function alipayQueryPage(page: object): AlipayQueryPage | undefined {
  return Taro.getEnv?.() === 'ALIPAY' ? page as AlipayQueryPage : undefined;
}
const pageOwners = new WeakMap<object, QueryOwner>();
export interface TaroPageQueryCapture {
  readonly page: object;
  assertActive(): void;
  selector(id: string, ancestorId?: string): string;
}
/** 查询和原生命令捕获同一个页面实例；等待后只校验，不重新选择当前页。 */
export function captureTaroPageQueryOwner(): TaroPageQueryCapture {
  const page = Taro.getCurrentInstance().page;
  if (!page) throw new MizarError('UNSUPPORTED', 'Native page is not ready for rectangle queries');
  const owner = pageOwners.get(page);
  return {
    page,
    assertActive() {
      if (Taro.getCurrentInstance().page !== page || pageOwners.get(page) !== owner || (owner && !owner.active())) throw new MizarError('CANCELLED', 'The original native rectangle owner retired');
    },
    selector(id, ancestorId) {
      return (owner ? '#' + owner.anchorId + ' >>> ' : '') + (ancestorId && id !== ancestorId ? '#' + ancestorId + ' >>> #' + id : '#' + id);
    },
  };
}
/** Taro bootstrap only. The anchor is the actual top-level native view, not a
 * business panel that may itself be inside a recursive comp boundary. */
export function attachTaroPageQueryOwner(page: object, anchorId: string, active: () => boolean): () => void {
  if (!page || typeof page !== 'object' || !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(anchorId) || typeof active !== 'function') throw new MizarError('INVALID_ARGUMENT', 'A real native page and private query anchor are required');
  const owner: QueryOwner = { anchorId, active }; pageOwners.set(page, owner);
  return () => { if (pageOwners.get(page) === owner) pageOwners.delete(page); };
}
export function canQueryTaroRects() { try { const page = Taro.getCurrentInstance().page; const owner = page && pageOwners.get(page); return !!page && (alipayQueryPage(page) ? typeof alipayQueryPage(page)?.createSelectorQuery === 'function' : typeof Taro.createSelectorQuery === 'function') && (!owner || owner.active()); } catch { return false; } }
export function queryTaroRects(ids: string[], signal?: ScrollQuerySignal, ancestorId?: string, _space?: 'visual'): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    let settled = false; let stop = () => {}; const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Native rectangle query timed out')), 1500);
    function fail(error: unknown) { if (!settled) { settled = true; clearTimeout(timer); stop(); reject(error); } }
    stop = signal?.onCancel(() => fail(new MizarError('CANCELLED', 'Scroll measurement was cancelled'))) ?? stop;
    if (settled) return;
    try {
      // Capture ownership before the render barrier. A later current page must
      // never turn an old request into a measurement of its destination.
      const capture = captureTaroPageQueryOwner(), requested = [...ids];
      const check = () => capture.assertActive();
      check();
      void Taro.nextTick(() => {
      if (settled) return;
      try {
        check();
        // Alipay's global query rejects >>> and Taro's .in() is a no-op there.
        // The actual page query supports crossing recursive component boundaries
        // while keeping the same captured page/anchor ownership checks.
        const alipayPage = alipayQueryPage(capture.page);
        if (alipayPage && typeof alipayPage.createSelectorQuery !== 'function') throw new MizarError('UNSUPPORTED', 'The native page does not provide scoped rectangle queries');
        const query = alipayPage ? alipayPage.createSelectorQuery!() : Taro.createSelectorQuery().in(capture.page);
        // Taro inserts native custom-component boundaries for deep templates.
        // An explicit UI-owned ancestor can query its descendants through those
        // boundaries; ordinary scroll-owner queries keep their existing scope.
        requested.forEach(id => query.select(capture.selector(id, ancestorId)).boundingClientRect());
        query.exec(values => { if (!settled) { try { check(); settled = true; clearTimeout(timer); stop(); resolve(values); } catch (error) { fail(error); } } });
      } catch (error) { fail(error); }
      });
    } catch (error) { fail(error); }
  });
}
