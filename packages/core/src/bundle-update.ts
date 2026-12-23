import { MizarError } from './errors.ts';
import { deferManifestPoll, navigationPending, navigationHandoffs } from './bundle-lifecycle.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
export interface BundleResumeEntry { url: string; pane?: 'auto' | 'single' | 'detail' }
export interface BundleResumeSnapshot { v: 1; appId: string; environment: string; stack: BundleResumeEntry[]; state?: Record<string, string> }
export interface BundleUpdateState {
  mode: 'native-manifest' | 'platform-managed'; enabled: boolean; pending: boolean;
  /** Content hash prefix/builtin on native, unavailable on platform-managed mini-programs. */
  current: string | null; awaitingBoot: boolean | null; resume?: BundleResumeSnapshot;
}
export interface BundleUpdateAPI {
  setBundleResumeState(name: string, value: string | null): void;
  getBundleResumeState(name: string): string | null;
  getBundleUpdateState(): Promise<BundleUpdateState>;
  checkBundleUpdate(): Promise<void>;
  applyPendingBundle(options: { resumeStack?: BundleResumeSnapshot }): Promise<{ applied: boolean }>;
  reportBundleBooted(): Promise<void>;
}
export interface BundleUpdatePort {
  getBundleUpdateState(deferPoll?: () => void, navigationPending?: () => void): Promise<unknown>;
  checkBundleUpdate(): Promise<unknown>;
  applyPendingBundle(options: { resumeStack?: BundleResumeSnapshot; afterNavigation?: true }): Promise<unknown>;
  reportBundleBooted(): Promise<unknown>;
}
export function bundleResumeState(input: unknown): Record<string, string> {
  if (!input || typeof input !== 'object' || Array.isArray(input) || Object.keys(input).length > 16) throw new MizarError('INVALID_ARGUMENT', 'Invalid lightweight UI resume state');
  const fields = sandboxFields(input, Object.keys(input)), result: Record<string, string> = {};
  for (const [key, value] of Object.entries(fields)) {
    if (!/^[A-Za-z0-9_.:-]{1,64}$/.test(key) || ['__proto__', 'constructor', 'prototype'].includes(key) || typeof value !== 'string' || sandboxUtf8Size(value) > 1024) throw new MizarError('INVALID_ARGUMENT', 'Invalid lightweight UI resume field');
    result[key] = value;
  }
  if (sandboxUtf8Size(JSON.stringify(result)) > 8192) throw new MizarError('RESOURCE_EXHAUSTED', 'Lightweight UI resume state exceeds 8 KiB');
  return result;
}
export function bundleResumeSnapshot(input: unknown, appId: string, environment: string): BundleResumeSnapshot {
  const args = sandboxFields(input, ['v', 'appId', 'environment', 'stack', 'state']);
  if (args.v !== 1 || args.appId !== appId || args.environment !== environment || !Array.isArray(args.stack) || args.stack.length < 1 || args.stack.length > 50) throw new MizarError('INVALID_ARGUMENT', 'Invalid bundle resume owner or stack');
  const stack = args.stack.map(entry => {
    const fields = sandboxFields(entry, ['url', 'pane']);
    if (typeof fields.url !== 'string' || fields.url.length > 4096 || !/^\/(?!\/)/.test(fields.url) || /[#\u0000-\u001f\\]/.test(fields.url) || fields.pane !== undefined && !['auto', 'single', 'detail'].includes(fields.pane as string)) throw new MizarError('INVALID_ARGUMENT', 'Bundle resume accepts bounded local application routes only');
    return { url: fields.url, ...(fields.pane === undefined ? {} : { pane: fields.pane as BundleResumeEntry['pane'] }) };
  });
  const snapshot: BundleResumeSnapshot = { v: 1, appId, environment, stack, ...(args.state === undefined ? {} : { state: bundleResumeState(args.state) }) };
  if (sandboxUtf8Size(JSON.stringify(snapshot)) > 65536) throw new MizarError('RESOURCE_EXHAUSTED', 'Bundle resume stack exceeds 64 KiB');
  return snapshot;
}
export function createBundleUpdateAPI(adapter: Partial<BundleUpdatePort> | undefined, appId: string, environment: string): BundleUpdateAPI {
  let localState: Record<string, string> = {}, initialized = false;
  const missing = (): never => { throw new MizarError('UNSUPPORTED', 'Bundle updating is unavailable on this host'); };
  return {
    setBundleResumeState(name, value) {
      if (typeof name !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(name) || ['__proto__', 'constructor', 'prototype'].includes(name)) throw new MizarError('INVALID_ARGUMENT', 'Invalid UI resume state name');
      const next = { ...localState }; if (value === null) delete next[name]; else next[name] = value;
      localState = bundleResumeState(next);
    },
    getBundleResumeState(name) { if (typeof name !== 'string' || !/^[A-Za-z0-9_.:-]{1,64}$/.test(name) || ['__proto__', 'constructor', 'prototype'].includes(name)) throw new MizarError('INVALID_ARGUMENT', 'Invalid UI resume state name'); return Object.prototype.hasOwnProperty.call(localState, name) ? localState[name] : null; },
    async getBundleUpdateState() {
      if (!adapter?.getBundleUpdateState) return missing();
      let deferred = false, navigationOnly = false;
      const packet = await adapter.getBundleUpdateState(() => { deferred = true; }, () => { navigationOnly = true; });
      const value = sandboxFields(packet, ['mode', 'enabled', 'pending', 'current', 'awaitingBoot', 'resume']);
      if (!['native-manifest', 'platform-managed'].includes(value.mode as string) || typeof value.enabled !== 'boolean' || typeof value.pending !== 'boolean' || value.mode === 'native-manifest' && (typeof value.current !== 'string' || !/^(?:builtin|[0-9a-f]{12})$/.test(value.current) || typeof value.awaitingBoot !== 'boolean') || value.mode === 'platform-managed' && (value.current !== null || value.awaitingBoot !== null) || value.pending && !value.enabled) throw new MizarError('SYSTEM_ERROR', 'Invalid bundle update state');
      const state = value as unknown as BundleUpdateState;
      const resume = value.resume === undefined ? undefined : bundleResumeSnapshot(value.resume, appId, environment);
      if (!initialized) { initialized = true; if (resume?.state) localState = { ...resume.state, ...localState }; }
      const result = { mode: state.mode, enabled: state.enabled, pending: state.pending, current: state.current, awaitingBoot: state.awaitingBoot, ...(resume ? { resume } : {}) };
      if (deferred) Object.defineProperty(result, deferManifestPoll, { value: true });
      if (navigationOnly && state.mode === 'native-manifest' && state.enabled && !state.pending) {
        Object.defineProperty(result, navigationPending, { value: true });
      }
      return result;
    },
    async checkBundleUpdate() { if (!adapter?.checkBundleUpdate) return missing(); if (await adapter.checkBundleUpdate() !== null) throw new MizarError('SYSTEM_ERROR', 'Invalid bundle check acknowledgement'); },
    async applyPendingBundle(input) {
      const options = sandboxFields(input, ['resumeStack']);
      const parsed = options.resumeStack === undefined ? undefined : bundleResumeSnapshot(options.resumeStack, appId, environment);
      const resumeStack = parsed ? bundleResumeSnapshot({ ...parsed, state: { ...localState, ...parsed.state } }, appId, environment) : undefined;
      if (!adapter?.applyPendingBundle) return missing();
      const afterNavigation = navigationHandoffs.delete(input);
      const packet = sandboxFields(await adapter.applyPendingBundle(resumeStack
        ? { resumeStack, ...(afterNavigation ? { afterNavigation: true } : {}) } : {}), ['applied']);
      if (typeof packet.applied !== 'boolean') throw new MizarError('SYSTEM_ERROR', 'Invalid bundle activation acknowledgement');
      return { applied: packet.applied };
    },
    async reportBundleBooted() { if (!adapter?.reportBundleBooted) return missing(); if (await adapter.reportBundleBooted() !== null) throw new MizarError('SYSTEM_ERROR', 'Invalid bundle boot acknowledgement'); },
  };
}
