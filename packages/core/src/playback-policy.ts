import type { NetworkSnapshot } from './network-policy.ts';

export type PlaybackQualityMode = 'auto' | 'high' | 'smooth';
export interface PlaybackSources { primary: string; fallback?: string }
export interface PlaybackSelection {
  sources: PlaybackSources;
  mode: PlaybackQualityMode;
  current: string;
  /** 直播优先恢复连续播放；不改变点播等待时间和退避节奏。 */
  live?: boolean;
}

const delays = [5000, 10000, 15000, 20000] as const;
const liveDelays = [1000, 2500, 5000, 10000] as const;

/** 每条播放管线单独计数。只产生动作建议，不持有播放器、流地址、定时器或业务回调。 */
export function createPlaybackPolicy(network: () => NetworkSnapshot) {
  let failures = 0, attempt = 0;
  let lastBuffer: number | undefined;
  const hasAlternative = ({ primary, fallback }: PlaybackSources) => !!fallback && primary !== fallback;
  const canDowngrade = ({ sources, current, mode }: PlaybackSelection) =>
    mode === 'auto' && current === sources.primary && hasAlternative(sources);
  const preferred = (sources: PlaybackSources, mode: PlaybackQualityMode, state = network()) =>
    (mode === 'smooth' || (mode === 'auto' && state.reduceData)) && hasAlternative(sources)
      ? sources.fallback! : sources.primary;
  function recovered() { failures = attempt = 0; }
  function reset() { recovered(); lastBuffer = undefined; }
  return {
    hasAlternative, canDowngrade, preferred, recovered, reset,
    startupTimeout(selection: PlaybackSelection) {
      return canDowngrade(selection) ? 5000 : selection.live ? 8000 : 12000;
    },
    /** 已结束协议回退观察才计入卡顿；手动档或单流仅超时重连。 */
    bufferTimeout(selection: PlaybackSelection, now: number) {
      if (!canDowngrade(selection)) return selection.live ? 6500 : 12000;
      const previous = lastBuffer;
      lastBuffer = now;
      if (previous !== undefined && now >= previous && now - previous <= 30000) return 0;
      return selection.live ? (network().slow ? 2000 : 3000) : 4000;
    },
    failure(selection: PlaybackSelection) {
      if (selection.current !== selection.sources.primary) return 'backoff';
      if (++failures === 1) return 'retry';
      return canDowngrade(selection) ? 'downgrade' : 'backoff';
    },
    retry(selection?: PlaybackSelection) {
      const schedule = selection?.live ? liveDelays : delays;
      if (network().offline || attempt >= schedule.length) return null;
      return { delay: schedule[attempt++], attempt };
    },
    reconnectDelay: 1500,
    quickRetryDelay: 300,
    /** 无缝切网不打断健康播放；离线恢复、弱网下未就绪时才重新选源。 */
    networkChange(selection: PlaybackSelection, next: NetworkSnapshot, previous: NetworkSnapshot,
      state: { wasOffline: boolean; ready: boolean; playing: boolean; loading: boolean }) {
      if (next.offline) return { action: 'offline' } as const;
      if (!state.wasOffline && (state.playing ||
          (previous.networkType === next.networkType && previous.reduceData === next.reduceData))) {
        return { action: 'keep' } as const;
      }
      const source = preferred(selection.sources, selection.mode, next);
      if (!state.ready || (selection.current !== source && (state.wasOffline || next.reduceData))) {
        return { action: 'mount', source } as const;
      }
      return state.wasOffline || !state.loading ? { action: 'reconnect' } as const : { action: 'keep' } as const;
    },
  };
}
