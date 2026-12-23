import { MizarError } from '../../core/src/errors.ts';

export interface ImageSourceCachePolicy { maxCount: number; maxAge: number }
export interface ImageSourceCacheLease { src: string; release(): void }
/** 取消尚未开始的排队工作；已经发出的原生请求仍负责归还迟到的资源。 */
export interface ImageSourceCacheRequest {
  readonly cancelled: boolean;
  onCancel(listener: () => void): () => void;
  /** 只有真实图片已显示后，未命中的源才允许后台下载。 */
  waitForDisplay?(): Promise<void>;
}
export interface ImageSourceCachePort {
  /** 只读进程内热源，不查磁盘、不发桥接；返回独立显示租约。 */
  peek?(url: string, policy: ImageSourceCachePolicy): ImageSourceCacheLease | undefined;
  resolve(url: string, policy: ImageSourceCachePolicy, request?: ImageSourceCacheRequest): Promise<ImageSourceCacheLease>;
  remove(url: string, policy: ImageSourceCachePolicy): Promise<void>;
}
export const IMAGE_SOURCE_CACHE_DEFAULTS = Object.freeze({ maxCount: 100, maxAge: 24 * 60 * 60 * 1000 });
const IMAGE_SOURCE_CACHE_TIMEOUT_MS = 20000;
const IMAGE_SOURCE_CACHE_RESCUE_MS = 1500;
export function imageSourceCachePolicy(maxCount: number = IMAGE_SOURCE_CACHE_DEFAULTS.maxCount, maxAge: number = IMAGE_SOURCE_CACHE_DEFAULTS.maxAge): ImageSourceCachePolicy {
  if (!Number.isSafeInteger(maxCount) || maxCount < 1 || maxCount > 1000
    || !Number.isSafeInteger(maxAge) || maxAge < 1 || maxAge > 30 * 86400000) {
    throw new MizarError('INVALID_ARGUMENT', 'Image cache requires 1–1000 images and a lifetime of 1ms–30 days');
  }
  return { maxCount, maxAge };
}

/** 显示与持久化独立：热源同步用本地，未知源同步用网络；后台结果只供后续显示。
 * 唯一允许的异步换源是网络真实失败后的本地补救，或坏本地文件的一次回源。 */
export function createImageSourceController(
  port: ImageSourceCachePort,
  publish: (src: string) => void,
  cacheError: (error: unknown) => void,
  imageError?: (event: unknown) => void,
) {
  let revision = 0, disposed = false, original = '', lease: ImageSourceCacheLease | undefined;
  let policy: ImageSourceCachePolicy | undefined;
  let cancelPending: (() => void) | undefined;
  let displayLoaded: (() => void) | undefined;
  let rescue: ((event: unknown) => boolean) | undefined;
  let rescued = false, hasDisplayed = false;
  function release() { const previous = lease; lease = undefined; previous?.release(); }
  return {
    set(options: { src: string; cache?: boolean; cacheMaxCount?: number; cacheMaxAge?: number }) {
      if (disposed) return;
      const generation = ++revision;
      cancelPending?.(); cancelPending = undefined; rescue = undefined;
      release(); original = options.src; policy = undefined; rescued = false; hasDisplayed = false;
      if (!options.cache || !/^https?:\/\//i.test(original)) { publish(original); return; }
      try { policy = imageSourceCachePolicy(options.cacheMaxCount, options.cacheMaxAge); }
      catch (error) { publish(original); cacheError(error); return; }
      const requested = original, requestedPolicy = policy;
      try { lease = port.peek?.(requested, requestedPolicy); } catch (error) { cacheError(error); }
      let cancelled = false, pending = true, displayed = false, failed = false, recoveredFromError = false, failedEvent: unknown;
      let timer: ReturnType<typeof setTimeout> | undefined, rescueTimer: ReturnType<typeof setTimeout> | undefined;
      // 先记录同步 load/error 的结果；只有缓存未命中、确实有人等展示时才创建 Promise。
      // Lynx 会在每个 Promise 构造时记录调用栈，热图不应为用不到的等待和取消分配栈。
      let displayState: 'waiting' | 'ready' | 'failed' = 'waiting';
      let displayReady: Promise<void> | undefined;
      let resolveDisplay: (() => void) | undefined, rejectDisplay: ((error: unknown) => void) | undefined;
      function settleDisplay(ready: boolean) {
        if (displayState !== 'waiting') return;
        displayState = ready ? 'ready' : 'failed';
        if (ready) resolveDisplay?.();
        else if (rejectDisplay) rejectDisplay(new MizarError('CANCELLED', cancelled ? '图片缓存请求已取消' : '图片未显示，停止后台持久化'));
        resolveDisplay = undefined; rejectDisplay = undefined;
      }
      const listeners = new Set<() => void>();
      const valid = () => !disposed && generation === revision;
      const request: ImageSourceCacheRequest = {
        get cancelled() { return cancelled; },
        onCancel(listener) {
          if (cancelled) { listener(); return () => {}; }
          listeners.add(listener); return () => { listeners.delete(listener); };
        },
        waitForDisplay() {
          if (cancelled || !valid()) return Promise.reject(new MizarError('CANCELLED', '图片缓存请求已取消'));
          if (!displayReady) {
            if (displayState === 'ready') return displayReady = Promise.resolve();
            displayReady = displayState === 'failed' ? Promise.reject<void>(new MizarError('CANCELLED', '图片未显示，停止后台持久化'))
              : new Promise<void>((resolve, reject) => { resolveDisplay = resolve; rejectDisplay = reject; });
            // 消费者可能晚于卸载才观察拒绝；保留原有的未处理拒绝保护。
            void displayReady.catch(() => {});
          }
          return displayReady;
        },
      };
      displayLoaded = () => {
        if (!valid() || cancelled) return;
        displayed = true;
        // 同一网络节点晚到的成功是最终展示事实：撤销补救和待上报错误。
        if (failed) { failed = false; failedEvent = undefined; recoveredFromError = true; clearTimeout(rescueTimer); }
        settleDisplay(true);
      };
      const cancel = () => {
        clearTimeout(timer); clearTimeout(rescueTimer); pending = false; cancelled = true;
        displayLoaded = undefined; rescue = undefined;
        settleDisplay(false);
        for (const listener of listeners) listener();
        listeners.clear();
      };
      cancelPending = cancel;
      const finish = () => {
        clearTimeout(timer); clearTimeout(rescueTimer); pending = false;
        if (cancelPending === cancel) cancelPending = undefined;
        displayLoaded = undefined; rescue = undefined; listeners.clear(); settleDisplay(true);
      };
      const reportFailedImage = () => { if (failed && valid()) { const event = failedEvent; failed = false; imageError?.(event); } };
      rescue = event => {
        if (!imageError || !pending || displayed || rescued || lease || !valid()) return false;
        if (failed) return true;
        failed = true; failedEvent = event;
        // lookup 命中仍能完成；明确 miss 会在 gate 处失败，不再下载失败的网络图。
        settleDisplay(false);
        rescueTimer = setTimeout(() => { if (!valid()) return; cancel(); cancelPending = undefined; reportFailedImage(); }, IMAGE_SOURCE_CACHE_RESCUE_MS);
        return true;
      };
      timer = setTimeout(() => {
        if (!valid()) return;
        cancel(); cancelPending = undefined; reportFailedImage();
        cacheError(new MizarError('TIMEOUT', 'Image cache source resolution timed out'));
      }, IMAGE_SOURCE_CACHE_TIMEOUT_MS);
      // 不能先发布空串，也不能等待原生查询/能力检查；本次渲染从这里同步开始。
      publish(lease?.src ?? requested);
      void Promise.resolve().then(() => {
        if (!valid() || cancelled) return undefined;
        return port.resolve(requested, requestedPolicy, request);
      }).then(result => {
        if (!result) return;
        if (!valid() || cancelled) { result.release(); return; }
        const recover = failed && !displayed && !hasDisplayed && !rescued && !lease;
        finish();
        if (recover) {
          failed = false; rescued = true; lease = result;
          publish(result.src); // 仅真实网络失败才允许本地补救一次。
        } else result.release(); // 正常显示不能因后台落盘/lookup 换源或重建图片。
      }).catch(error => {
        if (!valid() || cancelled) return;
        const wasFailed = failed;
        finish(); reportFailedImage();
        if (!(wasFailed || recoveredFromError) || (error as { code?: string })?.code !== 'CANCELLED') cacheError(error);
      });
    },
    loaded() { if (!disposed) { hasDisplayed = true; displayLoaded?.(); } },
    error(event?: unknown): boolean {
      if (disposed) return false;
      if (!lease || !policy) {
        // 本地查询先于网络错误结束时也能补救，但正常已显示的网络图不二次换源。
        if (policy && !hasDisplayed && !rescued) {
          let found: ImageSourceCacheLease | undefined;
          try { found = port.peek?.(original, policy); } catch (error) { cacheError(error); }
          if (found) {
            revision++; cancelPending?.(); cancelPending = undefined; rescue = undefined;
            rescued = true; lease = found; publish(found.src); return true;
          }
        }
        if (rescue?.(event)) return true;
        if (cancelPending) { revision++; cancelPending(); cancelPending = undefined; }
        return false;
      }
      const source = original, previousPolicy = policy, alreadyRescued = rescued;
      rescued = true;
      revision++; cancelPending?.(); cancelPending = undefined; rescue = undefined;
      release();
      const invalidationGeneration = revision;
      // App 文件无强 pin 租约；LRU/系统清理后淘汰热元数据并仅回源一次。
      void port.remove(source, previousPolicy).catch(error => { if (!disposed && revision === invalidationGeneration) cacheError(error); });
      if (alreadyRescued) return false; // 网络→本地补救仍失败时不循环回网络。
      publish(source); return true;
    },
    dispose() { if (disposed) return; disposed = true; revision++; cancelPending?.(); cancelPending = undefined; rescue = undefined; release(); },
  };
}
