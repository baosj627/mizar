import { MizarError, type Mizar } from '@mizar/core';
import { createCancellationController } from '@mizar/core/internal/cancellation';

type Point = { latitude: number; longitude: number };
type City = { province: string; city: string };
export type CityProvider = (point: Point & { signal: AbortSignal }, api: Mizar) => Promise<Partial<City>>;
type Input = Point & { accuracy?: unknown; cacheScope?: unknown };
type Result = City & { source: 'provider' | 'system' | 'cache' };

function cityOf(value: unknown): City | undefined {
  const raw = value as Partial<City> | null;
  const name = (v: unknown) => typeof v === 'string' && !/^(null|undefined|未知|市辖区)$/i.test(v.trim()) ? v.trim() : '';
  const province = name(raw?.province);
  const municipality = /^(北京|上海|天津|重庆)市?$/.exec(province);
  const city = municipality ? municipality[1] + '市' : name(raw?.city);
  return city ? { province, city } : undefined;
}

// 只比较相邻点，复用时不移动原点，也不延长有效期。
function nearby(a: Point, b: Point) {
  const radians = Math.PI / 180;
  const dLat = Math.sin((a.latitude - b.latitude) * radians / 2);
  const dLon = Math.sin((a.longitude - b.longitude) * radians / 2);
  const h = dLat * dLat + dLon * dLon * Math.cos(a.latitude * radians) * Math.cos(b.latitude * radians);
  return h <= Math.sin(100 / (2 * 6371000)) ** 2;
}

export function createCityResolver(api: Mizar, provider: CityProvider | undefined,
  system: (point: Point, signal: AbortSignal) => Promise<unknown>) {
  let recent: { scope: string; at: number; point: Point; city: City } | undefined;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  function clearCache() {
    if (expiry !== undefined) clearTimeout(expiry);
    expiry = undefined;
    recent = undefined;
  }
  function resolveCity(input: Input, signal?: AbortSignal, own?: (cancel: () => void) => () => void) {
    const point = { latitude: input.latitude, longitude: input.longitude };
    const scope = typeof input.cacheScope === 'string' && input.cacheScope.length <= 512 &&
      typeof input.accuracy === 'number' && input.accuracy > 0 && input.accuracy <= 200 ? input.cacheScope : '';
    const controller = createCancellationController();
    return new Promise<Result>((resolve, reject) => {
      let settled = false, systemStarted = false, providerPending = false;
      let fallback: ReturnType<typeof setTimeout> | undefined;
      let off: (() => void) | undefined;
      let systemError: MizarError | undefined;
      const finish = (result?: Result, error?: unknown) => {
        if (settled) return;
        settled = true;
        clearTimeout(deadline);
        if (fallback !== undefined) clearTimeout(fallback);
        signal?.removeEventListener('abort', cancel);
        release?.();
        off?.();
        controller.abort();
        if (result) resolve(result); else reject(error);
      };
      const cancel = () => finish(undefined, new MizarError('CANCELLED', '城市解析已取消'));
      const deadline = setTimeout(() => finish(undefined, new MizarError('TIMEOUT', '城市解析超时')), 6000);
      const release = own?.(cancel);
      if (signal?.aborted) return cancel();
      signal?.addEventListener('abort', cancel, { once: true });

      // 首选服务无结果时立即补位；慢时并行一次，失败的通道不能抢先结束另一条。
      async function run(source: 'provider' | 'system') {
        if (settled) return;
        if (source === 'system') {
          if (systemStarted) return;
          systemStarted = true;
        } else providerPending = true;
        try {
          const value = source === 'system' ? await system(point, controller.signal)
            : await provider!({ ...point, signal: controller.signal }, api);
          if (settled) return;
          const city = cityOf(value);
          if (city) {
            clearCache();
            if (scope) {
              recent = { scope, point, city, at: Date.now() };
              expiry = setTimeout(clearCache, 120000);
            }
            finish({ ...city, source });
            return;
          }
        } catch (error) {
          if (settled) return;
          // 第三方错误可能包含 URL 和密钥，不向调用方透传。
          if (error instanceof MizarError) {
            if (error.code === 'CANCELLED') return cancel();
            if (error.code === 'PERMISSION_DENIED') {
              clearCache();
              return finish(undefined, new MizarError('PERMISSION_DENIED', '定位权限未授权'));
            }
            if (source === 'system') systemError = error;
          }
        }
        if (source === 'provider') {
          providerPending = false;
          if (!systemStarted) return void run('system');
        } else systemError ??= new MizarError('SYSTEM_ERROR', '未能识别当前城市');
        if (!providerPending && systemError) finish(undefined, systemError);
      }

      async function start() {
        let foreground = false;
        const stop = await api.onAppStateChange(snapshot => {
          foreground = snapshot.state === 'foreground';
          if (!foreground) cancel();
        });
        if (settled) return stop();
        off = stop;
        if (!foreground) return cancel();
        const permission = await api.checkPermission({ name: 'location' });
        if (settled) return;
        if (permission.status !== 'granted' && permission.status !== 'limited') {
          clearCache();
          throw new MizarError('PERMISSION_DENIED', '定位权限未授权');
        }
        const age = recent ? Date.now() - recent.at : 0;
        if (age < 0 || age >= 120000 || recent?.scope !== input.cacheScope) clearCache();
        if (scope && recent && nearby(point, recent.point)) return finish({ ...recent.city, source: 'cache' });
        if (!provider) return void run('system');
        fallback = setTimeout(() => void run('system'), 1500);
        void run('provider');
      }
      void start().catch(error => finish(undefined, error));
    });
  }
  return { resolveCity, clearCache };
}
