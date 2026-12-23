/** Native-only rectangle query contracts, used by UI renderer adapters. */
import type { ScrollQuerySignal } from '../scroll-owner.ts';
import { MizarError } from '../../../core/src/errors.ts';
interface LynxQuery {
  select(selector: string): { invoke(options: { method: string; params: Record<string, unknown>; success(value: unknown): void; fail(error: unknown): void }): LynxQuery };
  exec(): void;
}
declare const lynx: { createSelectorQuery?(): LynxQuery } | undefined;
export function canQueryLynxRects() { return typeof lynx !== 'undefined' && typeof lynx.createSelectorQuery === 'function'; }
export function queryLynxRects(ids: string[], signal?: ScrollQuerySignal, space?: 'visual'): Promise<unknown[]> {
  return new Promise((resolve, reject) => {
    if (typeof lynx === 'undefined' || !lynx.createSelectorQuery) { reject(new MizarError('UNSUPPORTED', 'Native rectangle queries are unavailable')); return; }
    let settled = false; const values: unknown[] = []; let remaining = ids.length; let stop = () => {};
    const timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Native rectangle query timed out')), 1500);
    function fail(error: unknown) { if (!settled) { settled = true; clearTimeout(timer); stop(); reject(error); } }
    stop = signal?.onCancel(() => fail(new MizarError('CANCELLED', 'Scroll measurement was cancelled'))) ?? stop;
    if (settled) return;
    try {
      let query = lynx.createSelectorQuery();
      // Lynx commitTask returns a cloned query containing the new operation.
      // Calling exec on the original query silently executes an empty queue.
      // Android 默认忽略祖先的 transform。命中测试要与触点同坐标，普通布局查询仍用原矩形。
      const params = space === 'visual' ? { androidEnableTransformProps: true } : {};
      ids.forEach((id, index) => { query = query.select('#' + id).invoke({ method: 'boundingClientRect', params, fail, success(value) { if (settled) return; values[index] = value; if (--remaining === 0) { settled = true; clearTimeout(timer); stop(); resolve(values); } } }); });
      query.exec();
    } catch (error) { fail(error); }
  });
}
