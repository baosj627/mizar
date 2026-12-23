import { MizarError } from './errors.ts';
import type { NetworkInfo, NetworkStatusListener, NetworkStatusUnsubscribe } from './types.ts';
import { createPlaybackPolicy } from './playback-policy.ts';

export interface NetworkSnapshot {
  networkType: NetworkInfo['networkType'];
  offline: boolean;
  reduceData: boolean;
  slow: boolean;
}

type Listener = (next: NetworkSnapshot, previous: NetworkSnapshot) => void;
export interface NetworkPolicy {
  /** 持有订阅，最后一个使用者离开后释放宿主和所有临时采样。 */
  start(): () => void;
  /** 独立持有订阅，直到调用返回的清理函数。 */
  subscribe(listener: Listener): () => void;
  snapshot(): NetworkSnapshot;
  canPrefetch(): boolean;
  imageQuality(width?: number | null, explicit?: number | null): number | null | undefined;
  createPlayback(): ReturnType<typeof createPlaybackPolicy>;
}

/** 每个 runtime 一份，不探测、不保存 URL 或响应，不控制业务缓存和写操作。 */
export function createNetworkPolicy(subscribe: (listener: NetworkStatusListener) => Promise<NetworkStatusUnsubscribe>,
  now = () => Date.now()) {
  let info: NetworkInfo | undefined;
  let owners = 0, generation = 0, link = 0, disposed = false;
  let stop: NetworkStatusUnsubscribe | undefined;
  let previousDelay: number | undefined, slowUntil = 0;
  let expiry: ReturnType<typeof setTimeout> | undefined;
  const listeners = new Set<Listener>();

  function snapshot(): NetworkSnapshot {
    const slow = info?.slowConnection === true || now() < slowUntil;
    const offline = info?.isConnected === false || info?.networkType === 'none';
    return { networkType: info?.networkType ?? 'unknown', offline, slow,
      reduceData: slow || info?.saveData === true || info?.networkType === 'cellular' };
  }
  function notify(previous: NetworkSnapshot) {
    const next = snapshot();
    if (previous.networkType === next.networkType && previous.offline === next.offline &&
        previous.slow === next.slow && previous.reduceData === next.reduceData) return;
    for (const listener of [...listeners]) {
      if (!listeners.has(listener)) continue;
      try { Promise.resolve(listener({ ...next }, { ...previous })).catch(() => {}); } catch { /* 观察者互不影响。 */ }
    }
  }
  function clearSamples() {
    link++;
    previousDelay = undefined;
    slowUntil = 0;
    if (expiry !== undefined) clearTimeout(expiry);
    expiry = undefined;
  }
  function disconnect() {
    generation++;
    clearSamples();
    info = undefined;
    const close = stop;
    stop = undefined;
    close?.();
  }
  function start() {
    if (disposed) throw new MizarError('CANCELLED', 'Network policy was disposed');
    if (++owners === 1) {
      const owner = ++generation;
      void subscribe(value => {
        if (owner !== generation) return;
        const previous = snapshot();
        if (info && (info.networkType !== value.networkType || info.isConnected !== value.isConnected)) clearSamples();
        info = value;
        notify(previous);
      }).then(unsubscribe => {
        if (owner !== generation) unsubscribe();
        else stop = unsubscribe;
      }).catch(() => { /* 不支持宿主事件时，仍可通过只读请求耗时判断慢网。 */ });
    }
    let active = true;
    return () => {
      if (!active || disposed) return;
      active = false;
      if (--owners === 0) disconnect();
    };
  }
  function finishRead(sample: { link: number; start: number }) {
    if (sample.link !== link || !owners || snapshot().offline) return;
    const time = now(), elapsed = time - sample.start;
    if (elapsed < 3000 || elapsed > 30_000) return;
    const last = previousDelay;
    previousDelay = time;
    if (last === undefined || time < last || time - last > 15_000) return;
    const previous = snapshot();
    slowUntil = time + 45_000;
    if (expiry !== undefined) clearTimeout(expiry);
    expiry = setTimeout(() => {
      expiry = undefined;
      slowUntil = 0;
      notify({ ...snapshot(), slow: true, reduceData: true });
    }, 45_000);
    notify(previous);
  }
  const policy: NetworkPolicy = Object.freeze({
    start, snapshot,
    subscribe(listener: Listener) {
      if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Expected a network policy listener');
      const release = start();
      const entry: Listener = (next, previous) => listener(next, previous);
      listeners.add(entry);
      return () => { listeners.delete(entry); release(); };
    },
    canPrefetch() {
      const state = snapshot();
      return !state.offline && !state.reduceData;
    },
    imageQuality(width?: number | null, explicit?: number | null) {
      if (explicit != null || (width ?? 750) < 240) return explicit;
      const state = snapshot();
      // 离线保留原缓存键，已显示的图片无需为了切网重新下载。
      return state.offline || !state.reduceData ? explicit : state.slow ? 65 : 75;
    },
    createPlayback: () => createPlaybackPolicy(snapshot),
  });
  return {
    policy,
    beginRead: () => owners ? { link, start: now() } : undefined,
    finishRead,
    dispose() {
      disposed = true;
      owners = 0;
      listeners.clear();
      disconnect();
    },
  };
}
