import type { NetworkInfo, NetworkStatusListener, NetworkStatusUnsubscribe } from '../../core/src/types.ts';

type Subscribe = (listener: NetworkStatusListener) => Promise<NetworkStatusUnsubscribe>;
type Penalty = { since: number; until: number };

// 仅记本 runtime 的 HTTPS 源，不记录路径、参数或用户信息，也不主动发送探测请求。
export function createRequestRecovery(subscribe?: Subscribe, now = Date.now) {
  const penalties = new Map<string, Penalty>();
  let link: NetworkInfo | undefined, generation = 0, observing = false, disposed = false;
  let unsubscribe: NetworkStatusUnsubscribe | undefined;
  function observe(next: NetworkInfo) {
    if (disposed) return;
    if (link && (link.networkType !== next.networkType || link.isConnected !== next.isConnected)) {
      generation++;
      penalties.clear();
    }
    link = next;
  }
  function begin(url: string) {
    // 部分 Lynx 运行时没有浏览器 URL 构造器；不识别的 authority 不参与自适应。
    const match = /^https:\/\/(\[[0-9a-f:]+\]|[a-z0-9.-]{1,253})(?::(\d{1,5}))?(?:[/?#]|$)/i.exec(url);
    if (!match || disposed) return;
    if (!observing && subscribe) {
      observing = true;
      void subscribe(observe).then(stop => { if (disposed) stop(); else unsubscribe = stop; })
        .catch(() => { /* 旧宿主没有网络事件时仍按时间恢复。 */ });
    }
    const key = match[1]!.toLowerCase() + ':' + Number(match[2] ?? 443);
    const epoch = generation, previous = penalties.get(key), started = now();
    const conservative = !!previous && started >= previous.since && started < previous.until;
    return {
      conservative,
      finish(failed: boolean) {
        // 切网前的迟到回调、并发中先前连接的结果都不覆盖新一轮策略。
        if (disposed || generation !== epoch || link?.isConnected === false || penalties.get(key) !== previous) return;
        if (!failed) {
          if (!conservative) penalties.delete(key);
          return;
        }
        if (conservative) return; // 保守池本身失败不能无限延长降级。
        const time = now();
        const repeated = previous && time >= previous.since && time - previous.since < 60_000;
        penalties.delete(key);
        if (penalties.size >= 32) penalties.delete(penalties.keys().next().value!);
        penalties.set(key, { since: time, until: time + (repeated ? 30_000 : 5_000) });
      },
    };
  }
  return { begin, dispose() { disposed = true; penalties.clear(); unsubscribe?.(); } };
}
