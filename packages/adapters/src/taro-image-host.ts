import type Taro from '@tarojs/taro';
import { MizarError } from '../../core/src/errors.ts';
/** Framework page host only. Never exposed on the business mz facade. */
type Host = { get(): Promise<Taro.Canvas>; active(): boolean };
// Native WeChat Page exposes route; the broader Taro PageInstance types only
// declare path. This optional field is read-only ownership fencing, not proof
// that an arbitrary object is an authorized native page.
type CanvasPage = Taro.PageInstance & { route?: string };
const hosts = new WeakMap<object, Map<string, Host>>();
/** Resolve only this page's rendered native node, never the later current page. */
export function queryTaroImageCanvas(
  runtime: Pick<typeof Taro, 'nextTick' | 'createSelectorQuery'>,
  page: CanvasPage | null,
  id: string,
  active: () => boolean,
  anchorId?: string,
): Promise<Taro.Canvas> {
  const capturedPage = page, capturedRoute = page?.route;
  const selector = (anchorId === undefined ? '' : `#${anchorId} >>> `) + `#${id}`;
  return new Promise((resolve, reject) => {
    let settled = false;
    const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Framework image Canvas query timed out')), 1500);
    function fail(error: unknown) { if (!settled) { settled = true; clearTimeout(timer); reject(error); } }
    function check() { if (!active() || capturedPage?.route !== capturedRoute) throw new MizarError('CANCELLED', 'The image canvas page is no longer active'); }
    try {
      check();
      if (!page || typeof runtime.nextTick !== 'function' || typeof runtime.createSelectorQuery !== 'function') throw new MizarError('UNSUPPORTED', 'A ready framework page and Canvas node query are required');
      if (!/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(id) || anchorId !== undefined && !/^[A-Za-z][A-Za-z0-9_-]{0,95}$/.test(anchorId)) throw new MizarError('INVALID_ARGUMENT', 'An exact owned page anchor and Canvas id are required');
      // Vue's render and the mini-program render layer settle at different
      // times. Taro.nextTick is the platform render barrier, not Vue.nextTick.
      Promise.resolve(runtime.nextTick(() => {
        if (settled) return;
        try {
          check();
          // Recursively emitted native comp boundaries require an exact owned
          // ancestor. Never search generic canvas nodes or a later current page.
          const query = runtime.createSelectorQuery().in(capturedPage!);
          query.select(selector).fields({ node: true, size: true }, value => {
            if (settled) return;
            try {
              check();
              const receipt = value as { node?: Taro.Canvas; width?: number; height?: number } | null, node = receipt?.node;
              if (!node || typeof node.getContext !== 'function' || typeof node.createImage !== 'function' || typeof receipt?.width !== 'number' || !Number.isFinite(receipt.width) || receipt.width <= 0 || typeof receipt.height !== 'number' || !Number.isFinite(receipt.height) || receipt.height <= 0) throw new MizarError('MEDIA_ERROR', 'Framework image Canvas node is unavailable');
              settled = true; clearTimeout(timer); resolve(node);
            } catch (error) { fail(error); }
          }).exec();
        } catch (error) { fail(error); }
      })).catch(fail);
    } catch (error) { fail(error); }
  });
}
export function attachTaroImageCanvas(runtime: object, key: string, host: Host): () => void {
  const entries = hosts.get(runtime) ?? new Map(); entries.delete(key); entries.set(key, host); hosts.set(runtime, entries);
  return () => { if (entries.get(key) === host) entries.delete(key); };
}
export async function acquireTaroImageCanvas(runtime: object) {
  const entries = hosts.get(runtime);
  const selected = [...(entries?.entries() ?? [])].reverse().find(([, host]) => host.active());
  if (!selected) throw new MizarError('UNSUPPORTED', 'A mounted framework 2D image canvas is required');
  const [key, host] = selected;
  const canvas = await host.get();
  const check = () => { if (entries?.get(key) !== host || !host.active()) throw new MizarError('CANCELLED', 'The image canvas page is no longer active'); };
  check(); return { canvas, check };
}
