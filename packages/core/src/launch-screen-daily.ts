import { MizarError } from './errors.ts';
import { normalizeLaunchScreen, validateLaunchResult } from './launch-screen.ts';
import type { DailyLaunchScreenOptions, DailyLaunchScreenResult, LaunchScreenOptions, LaunchScreenResult } from './types.ts';

interface DailyLaunchScreenPorts {
  active(): void;
  supported(): boolean;
  get(key: string): Promise<unknown>;
  set(key: string, value: unknown): Promise<void>;
  remove(key: string): Promise<void>;
  show(options: LaunchScreenOptions, accepted: () => void): Promise<LaunchScreenResult>;
}

// The facade storage port supplies the existing app/environment namespace.
const shownDateKey = 'launch-screen:shown-date';
function todayKey(): string {
  const date = new Date();
  return `${date.getFullYear()}-${String(date.getMonth() + 1).padStart(2, '0')}-${String(date.getDate()).padStart(2, '0')}`;
}

/** Daily runtime content policy; no request client, business data or storage backend. */
export function createDailyLaunchScreen(ports: DailyLaunchScreenPorts) {
  const memoryDates = new Set<string>();
  const cancellations = new Set<(error: MizarError) => void>();
  let disposed = false;
  let reservation: { cancelled: boolean; accepted: boolean } | undefined;
  let resetting = false;
  let pendingWrites = 0;
  let writeTail = Promise.resolve();

  function active() {
    if (disposed) throw new MizarError('CANCELLED', 'Daily launch screen has been disposed');
    ports.active();
  }
  function supported(operation: string) {
    active();
    if (!ports.supported()) throw new MizarError('UNSUPPORTED', 'Daily launch screen requires a launch provider and storage methods', { operation });
  }
  function busy(operation: string): never {
    throw new MizarError('RESOURCE_EXHAUSTED', 'A daily launch screen operation is already in progress', { operation });
  }
  async function cancellable<T>(work: Promise<T>): Promise<T> {
    let cancel!: (error: MizarError) => void;
    const cancelled = new Promise<never>((_, reject) => { cancel = reject; });
    cancellations.add(cancel);
    if (disposed) cancel(new MizarError('CANCELLED', 'Daily launch screen has been disposed'));
    try { return await Promise.race([work, cancelled]); }
    finally { cancellations.delete(cancel); }
  }
  async function readShownDate(): Promise<unknown> {
    let value: unknown;
    try { value = await ports.get(shownDateKey); }
    catch { /* Storage failure leaves the current runtime memory authoritative. */ }
    active();
    return value;
  }
  function persist(day: string) {
    pendingWrites++;
    // Serial writes prevent a slow previous-day marker overwriting a newer one.
    writeTail = writeTail.then(async () => {
      if (disposed) return;
      try {
        active();
        if (ports.supported()) await ports.set(shownDateKey, day);
      } catch { /* An accepted launch screen must not wait or fail for persistence. */ }
    }).finally(() => { pendingWrites--; });
  }

  return {
    async showDaily(options: DailyLaunchScreenOptions): Promise<DailyLaunchScreenResult> {
      active();
      if (!options || typeof options !== 'object' || Array.isArray(options)) throw new MizarError('INVALID_ARGUMENT', 'Daily launch screen options must be an object');
      const { force, ...launchOptions } = options;
      if (force !== undefined && typeof force !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'Daily launch screen force must be a boolean');
      const normalized = normalizeLaunchScreen(launchOptions);
      supported('showDailyLaunchScreen');
      if (reservation || resetting) busy('showDailyLaunchScreen');
      const owner = { cancelled: false, accepted: false };
      reservation = owner;
      const day = todayKey();
      const current = () => {
        active();
        if (owner.cancelled) throw new MizarError('CANCELLED', 'Daily launch screen request was cancelled');
      };
      const work = (async (): Promise<DailyLaunchScreenResult> => {
        if (!force && !memoryDates.has(day)) {
          const stored = await readShownDate();
          current();
          if (stored === day || memoryDates.has(day)) return { shown: false, reason: 'already-shown' };
        } else if (!force) return { shown: false, reason: 'already-shown' };
        current();
        supported('showDailyLaunchScreen');
        const result = await ports.show(normalized, () => {
          if (disposed || reservation !== owner || owner.cancelled || owner.accepted) return;
          owner.accepted = true;
          memoryDates.add(day);
          persist(day);
        });
        current();
        return { shown: true, reason: validateLaunchResult(result).reason };
      })();
      try { return await cancellable(work); }
      finally { if (reservation === owner) reservation = undefined; }
    },
    async hasShownToday(): Promise<boolean> {
      supported('hasShownLaunchScreenToday');
      if (memoryDates.has(todayKey())) return true;
      return cancellable((async () => {
        const stored = await readShownDate();
        const day = todayKey();
        return memoryDates.has(day) || stored === day;
      })());
    },
    async resetShownToday(): Promise<void> {
      supported('resetLaunchScreenShownToday');
      if (reservation || pendingWrites || resetting) busy('resetLaunchScreenShownToday');
      resetting = true;
      try {
        await cancellable((async () => {
          await ports.remove(shownDateKey);
          active();
          memoryDates.clear();
        })());
      } finally { resetting = false; }
    },
    cancelPending() {
      if (reservation && !reservation.accepted) reservation.cancelled = true;
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      const error = new MizarError('CANCELLED', 'Daily launch screen has been disposed');
      for (const cancel of cancellations) cancel(error);
      cancellations.clear();
    }
  };
}
