import type Taro from '@tarojs/taro';
import { MizarError } from '../../core/src/errors.ts';
import { createCancellationController } from '../../core/src/cancellation.ts';
import type { MapNavigationResult, MapNavigationWire } from '../../core/src/map.ts';

export interface TaroNavigationMapLease { context: Taro.MapContext; release(): void }
/** 仅框架页面注册，不向业务暴露原生 Page、MapContext 或任意 scheme。 */
export interface TaroNavigationMapHost {
  active(): boolean;
  supported(): boolean;
  prepare(input: MapNavigationWire, signal: AbortSignal): Promise<TaroNavigationMapLease>;
}
type Flight = { host: TaroNavigationMapHost; cancel(): void };
const hosts = new WeakMap<object, Map<string, TaroNavigationMapHost>>();
const flights = new WeakMap<object, Flight>();
export const isTaroMapNavigationPending = (runtime: object) => flights.has(runtime);
function selected(runtime: object) {
  const entries = hosts.get(runtime);
  return [...(entries?.entries() ?? [])].reverse().find(([, host]) => host.active());
}
export function hasTaroMapNavigationHost(runtime: object): boolean {
  const entry = selected(runtime);
  if (!entry) return false;
  try { return entry[1].supported(); } catch { return false; }
}
export function attachTaroMapNavigationHost(runtime: object, key: string, host: TaroNavigationMapHost): () => void {
  const entries = hosts.get(runtime) ?? new Map<string, TaroNavigationMapHost>();
  const previous = entries.get(key), running = flights.get(runtime);
  if (previous && previous !== host && running?.host === previous) running.cancel();
  entries.set(key, host); hosts.set(runtime, entries);
  return () => {
    if (entries.get(key) !== host) return;
    const flight = flights.get(runtime); if (flight?.host === host) flight.cancel();
    entries.delete(key);
    if (!entries.size) hosts.delete(runtime);
  };
}
export function cancelTaroMapNavigationHost(runtime: object, key: string): void {
  const host = hosts.get(runtime)?.get(key), flight = flights.get(runtime);
  if (host && flight?.host === host) flight.cancel();
}
export function navigateTaroMap(runtime: object, input: MapNavigationWire): Promise<MapNavigationResult> {
  const entry = selected(runtime);
  if (!entry || !hasTaroMapNavigationHost(runtime)) return Promise.reject(new MizarError('UNSUPPORTED', '当前微信页面没有可用的直接导航宿主'));
  if (flights.has(runtime)) return Promise.reject(new MizarError('RESOURCE_EXHAUSTED', '上一次地图导航选择尚未结束'));
  const [key, host] = entry, controller = createCancellationController(), deadline = Date.now() + input.timeout;
  return new Promise((resolve, reject) => {
    let settled = false, invoked = false, lease: TaroNavigationMapLease | undefined;
    const flight: Flight = { host, cancel: () => fail(new MizarError('CANCELLED', '导航页面已离开')) };
    const current = () => hosts.get(runtime)?.get(key) === host && host.active() && !input.signal?.aborted;
    const release = () => { const owned = lease; lease = undefined; try { owned?.release(); } finally { if (flights.get(runtime) === flight) flights.delete(runtime); } };
    const cleanup = () => { clearTimeout(timer); input.signal?.removeEventListener('abort', cancel); };
    function fail(error: unknown) {
      if (settled) return;
      settled = true; cleanup(); controller.abort();
      // openMapApp 没有关闭接口；调用后只能等真实回调释放物理占用，不允许超时后并发再调。
      if (!invoked) release();
      reject(error);
    }
    const cancel = () => fail(new MizarError('CANCELLED', '导航请求已取消'));
    const timer = setTimeout(() => fail(new MizarError('TIMEOUT', invoked ? '地图导航未返回结果，请先完成或取消地图选择' : '导航地图尚未就绪，请稍后重试')), input.timeout);
    flights.set(runtime, flight); input.signal?.addEventListener('abort', cancel, { once: true });
    if (!current()) { cancel(); return; }
    let preparing: Promise<TaroNavigationMapLease>;
    try { preparing = host.prepare(input, controller.signal); } catch (error) { fail(error); return; }
    preparing.then(value => {
      lease = value;
      if (settled || !current()) { release(); if (!settled) cancel(); return; }
      if (Date.now() >= deadline) { fail(new MizarError('TIMEOUT', '导航请求超时')); return; }
      if (typeof value.context.openMapApp !== 'function') { fail(new MizarError('UNSUPPORTED', '当前微信版本不支持直接打开导航应用')); return; }
      invoked = true;
      const complete = (failed: boolean, error?: unknown) => {
        invoked = false;
        if (!settled) {
          if (!current()) fail(new MizarError('CANCELLED', '导航页面已离开'));
          else if (Date.now() >= deadline) fail(new MizarError('TIMEOUT', '导航结果已超过等待期限'));
          else if (failed) {
            const message = String((error as { errMsg?: unknown })?.errMsg || '地图导航未能打开');
            fail(new MizarError(/cancel/i.test(message) ? 'CANCELLED' : /auth|deny|permission/i.test(message) ? 'PERMISSION_DENIED' : /not support|not exist|not a function/i.test(message) ? 'UNSUPPORTED' : 'SYSTEM_ERROR', message));
          } else { settled = true; cleanup(); resolve({ opened: true, provider: 'system', presentation: 'external' }); }
        }
        release();
      };
      try {
        // 权威依据是原生 success/fail，返回的 thenable 仅兜住同步包装器的拒绝。
        const task = value.context.openMapApp({ latitude: input.latitude, longitude: input.longitude, destination: input.name || input.address || '目的地', success: () => complete(false), fail: error => complete(true, error) });
        if (task && typeof task.catch === 'function') void task.catch(error => complete(true, error));
      } catch (error) { complete(true, error); }
    }, fail).catch(fail);
  });
}
