import { MizarError } from '../../core/src/errors.ts';
import type { BundleResumeSnapshot } from '../../core/src/bundle-update.ts';
import type Taro from '@tarojs/taro';
type Runtime = Partial<Pick<typeof Taro, 'getUpdateManager' | 'canIUse'>>;
type Manager = ReturnType<typeof Taro.getUpdateManager>;
interface OwnerState { ready: boolean; error?: MizarError }
const owners = new WeakMap<Manager, OwnerState>();

// This callback hub is deliberately outside the runtime factory. SDK callbacks
// close over its plain receipt only, never a runtime API or dispose closure.
function observeManager(manager: Manager) {
  if (!manager || typeof manager.onCheckForUpdate !== 'function' || typeof manager.onUpdateReady !== 'function' || typeof manager.onUpdateFailed !== 'function' || typeof manager.applyUpdate !== 'function') throw new MizarError('SYSTEM_ERROR', 'Invalid official update manager');
  let state = owners.get(manager);
  if (!state) {
    state = { ready: false }; owners.set(manager, state);
    const value = state;
    // The official SDK has no off methods. One process-wide listener set is
    // shared across runtime recreation; no callback retains a disposed API.
    try {
      manager.onCheckForUpdate(result => { if (!value.error && result?.hasUpdate === false) value.ready = false; });
      manager.onUpdateReady(() => { if (!value.error) value.ready = true; });
      manager.onUpdateFailed(() => { if (!value.error) value.ready = false; });
    } catch {
      // Do not retry a partially registered set and add duplicate callbacks.
      // Another owner of this exact manager sees the same unusable receipt.
      value.ready = false;
      value.error = new MizarError('SYSTEM_ERROR', 'Official update listener registration failed');
    }
  }
  if (state.error) throw state.error;
  return { manager, state };
}

/** Official platform-managed updates only: never download or execute Lynx bundles. */
export function createTaroBundleUpdate(taro: Runtime) {
  let disposed = false;
  let observed: { manager: Manager; state: OwnerState } | undefined;
  let initializationError: MizarError | undefined;
  function initialize() {
    if (!taro || typeof taro !== 'object') throw new MizarError('INVALID_ARGUMENT', 'Pass the official mini-program runtime');
    if (typeof taro.getUpdateManager !== 'function' || taro.canIUse?.('getUpdateManager') !== true) return;
    const manager = taro.getUpdateManager!();
    observed = observeManager(manager);
  }
  // SDK update checks/downloads occur on cold start. Register while the valid
  // runtime is created, not when a later settings panel first reads its state.
  // Subscribing does not initiate a check, download, restart or synthetic ready.
  try { initialize(); } catch (error) {
    initializationError = error instanceof MizarError ? error : new MizarError('SYSTEM_ERROR', 'Official update manager initialization failed');
  }
  const supported = () => !disposed && observed !== undefined;
  function current() {
    if (disposed) throw new MizarError('CANCELLED', 'Mini-program update owner disposed');
    if (initializationError) throw initializationError;
    if (!observed) throw new MizarError('UNSUPPORTED', 'Official update manager is unavailable');
    return observed;
  }
  return {
    supported,
    async getBundleUpdateState() { const { state } = current(); return { mode: 'platform-managed', enabled: true, pending: state.ready, current: null, awaitingBoot: null }; },
    async checkBundleUpdate(): Promise<never> { current(); throw new MizarError('UNSUPPORTED', 'The mini-program checks on cold start; developers cannot force its update check'); },
    async reportBundleBooted(): Promise<never> { current(); throw new MizarError('UNSUPPORTED', 'The mini-program owns restart and boot confirmation'); },
    async applyPendingBundle(input: {resumeStack?: BundleResumeSnapshot}) {
      const { manager, state } = current();
      if (input.resumeStack !== undefined) throw new MizarError('UNSUPPORTED', 'Official mini-program restart cannot restore a native resume stack');
      if (!state.ready) return { applied: false };
      manager.applyUpdate(); state.ready = false;
      return { applied: true }; // Actual SDK handoff, not proof that restart finished.
    },
    dispose() { disposed = true; observed = undefined; initializationError = undefined; },
  };
}
