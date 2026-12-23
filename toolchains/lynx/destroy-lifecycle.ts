/** The card-scoped background runtime object injected by Lynx's bundle wrapper. */
export interface LynxCardInjection {
  tt?: { callDestroyLifetimeFun?: unknown };
}

interface Registration {
  cleanup: () => void;
  callback: (...args: unknown[]) => unknown;
}

// Weak identity keys retain no "current card" or cross-card global owner.
const registrations = new WeakMap<object, Registration>();

/**
 * Complete VueLynx 0.5.1's missing background destroy lifecycle contract.
 * Lynx 4.1 App::CallDestroyLifetimeFun calls the SDK global dispatcher, which
 * invokes multiApps[id].callDestroyLifetimeFun() on this exact `tt` object:
 * https://github.com/lynx-family/lynx/blob/4.1.0/js_libraries/lynx-core/src/appManager.ts
 *
 * `cleanup` is the application's real, idempotent teardown, also used by its
 * earlier MizarDestroy event. Keep this callable installed after that event:
 * the SDK invokes it later, immediately before destroying the card/runtime.
 * No empty callback, swallowed upstream exception, SDK mutation or global
 * card lookup is used. A missing injection on H5 registers nothing.
 */
export function registerLynxDestroyLifecycle(injection: LynxCardInjection | undefined, cleanup: () => void): boolean {
  const target = injection?.tt;
  if (target === undefined || target === null) return false;
  if (typeof target !== 'object' || typeof cleanup !== 'function') throw new TypeError('Invalid Lynx destroy lifecycle owner');
  const existing = registrations.get(target);
  if (existing) {
    if (existing.cleanup !== cleanup || target.callDestroyLifetimeFun !== existing.callback) throw new Error('Lynx destroy lifecycle owner already registered');
    return true;
  }
  const previous = target.callDestroyLifetimeFun;
  if (previous !== undefined && previous !== null && typeof previous !== 'function') throw new TypeError('Invalid upstream Lynx destroy lifecycle callback');
  let called = false;
  const callback = (...args: unknown[]) => {
    // Protect duplicate SDK delivery and recursive upstream delegation. The
    // callback itself remains installed; cleanup cannot revive a dead owner.
    if (called) return;
    called = true;
    try {
      return previous?.apply(target, args);
    } finally {
      cleanup();
    }
  };
  target.callDestroyLifetimeFun = callback;
  registrations.set(target, { cleanup, callback });
  return true;
}
