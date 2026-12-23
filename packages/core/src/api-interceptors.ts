import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { MizarErrorCode } from './types.ts';

export interface ApiInvocationMetadata {
  readonly id: number;
  readonly api: string;
  /** null means the private async boundary does not disclose its public arguments. */
  readonly argumentCount: number | null;
  /** Types only. URLs, paths, draft text, tokens and payload values are never disclosed. */
  readonly argumentKinds: readonly string[];
}
export interface ApiOutcomeMetadata extends ApiInvocationMetadata {
  readonly outcome: 'success' | 'failure';
  readonly resultKind?: string;
  readonly errorCode?: MizarErrorCode;
}
export interface ApiInterceptor {
  /** false vetoes the call. Any other return value cannot replace arguments or fabricate success. */
  invoke?(metadata: ApiInvocationMetadata): unknown | Promise<unknown>;
  /** Read-only observations. Return values and observer errors never alter the real result. */
  success?(metadata: ApiOutcomeMetadata): unknown | Promise<unknown>;
  fail?(metadata: ApiOutcomeMetadata): unknown | Promise<unknown>;
  complete?(metadata: ApiOutcomeMetadata): unknown | Promise<unknown>;
}
export interface ApiInterceptorAPI {
  addInterceptor(api: string, interceptor: ApiInterceptor): () => void;
  removeInterceptor(api: string, interceptor?: ApiInterceptor): void;
}

type Entry = { name: string; original: ApiInterceptor; hooks: ApiInterceptor; active: boolean; remove(): void };
const limits = { registrations: 128, perApi: 16, pending: 64, hookWait: 5000 } as const;
const codes = new Set<MizarErrorCode>(['NOT_INITIALIZED', 'UNSUPPORTED', 'INVALID_ARGUMENT', 'NETWORK_ERROR', 'TIMEOUT', 'CANCELLED', 'STORAGE_ERROR', 'NAVIGATION_ERROR', 'PLUGIN_ERROR', 'PERMISSION_DENIED', 'SYSTEM_ERROR', 'MEDIA_ERROR', 'RESOURCE_EXHAUSTED']);
const invalid = () => new MizarError('INVALID_ARGUMENT', 'Expected an interceptable asynchronous API and supported data hooks', { operation: 'addInterceptor' });
const cancelled = () => new MizarError('CANCELLED', 'API interception owner was disposed', { operation: 'interceptor' });
function own(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined;
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined;
}
function kind(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'array';
  return typeof value;
}

/**
 * Runtime-private async dispatch boundary, inspired by uni's async interceptor
 * lifecycle and the migrated request client's before/after observers. This is
 * deliberately not uni's writable args/returnValue compatibility mode. Actual
 * calls remain inside the original facade validators, permissions and adapters.
 */
export function createInterceptorRegistry(allowedOperations: readonly string[]) {
  const allowed = new Set(allowedOperations);
  for (const value of allowed) if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9]{0,127}$/.test(value)) throw invalid();
  const entries = new Set<Entry>();
  const pending = new Set<(error: MizarError) => void>();
  let disposed = false, sequence = 0;
  const active = () => { if (disposed) throw cancelled(); };
  const name = (value: unknown) => { if (typeof value !== 'string' || value !== '*' && !allowed.has(value)) throw invalid(); };

  function addInterceptor(api: string, interceptor: ApiInterceptor): () => void {
    active(); name(api);
    let hooks: ApiInterceptor;
    try {
      hooks = sandboxFields(interceptor, ['invoke', 'success', 'fail', 'complete']) as ApiInterceptor;
      if (!Object.keys(hooks).length || Object.values(hooks).some(value => typeof value !== 'function')) throw invalid();
    } catch { throw invalid(); }
    if (entries.size >= limits.registrations || [...entries].filter(entry => entry.name === api).length >= limits.perApi) {
      throw new MizarError('RESOURCE_EXHAUSTED', 'Release unused API interceptors before registering another', { operation: 'addInterceptor' });
    }
    const entry: Entry = { name: api, original: interceptor, hooks, active: true,
      remove() { if (!entry.active) return; entry.active = false; entries.delete(entry); },
    };
    entries.add(entry);
    return entry.remove;
  }
  function removeInterceptor(api: string, interceptor?: ApiInterceptor): void {
    if (disposed) return;
    name(api);
    for (const entry of [...entries]) if (entry.name === api && (interceptor === undefined || interceptor === entry.original)) entry.remove();
  }
  async function dispatch<T>(api: string, args: readonly unknown[] | undefined, actualValidatedCall: () => T | Promise<T>): Promise<T> {
    active();
    if (!allowed.has(api)) throw new MizarError('INVALID_ARGUMENT', 'API is not an asynchronous interception boundary', { operation: 'interceptor' });
    if (typeof actualValidatedCall !== 'function' || args !== undefined && (!Array.isArray(args) || args.length > 32)) throw invalid();
    const kinds: string[] = [];
    for (let index = 0; index < (args?.length ?? 0); index++) {
      const descriptor = Object.getOwnPropertyDescriptor(args, String(index));
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw invalid();
      kinds.push(kind(descriptor.value));
    }
    const selected = [...entries].filter(entry => entry.name === api || entry.name === '*');
    // No-hook calls keep the original boundary's scheduling, cancellation and
    // quota ownership. In particular, this path starts work synchronously here.
    if (!selected.length) return actualValidatedCall();
    if (pending.size >= limits.pending) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many pending intercepted API calls', { operation: 'interceptor' });
    const metadata: ApiInvocationMetadata = Object.freeze({ id: ++sequence, api, argumentCount: args === undefined ? null : args.length, argumentKinds: Object.freeze(kinds) });
    let rejectDisposed!: (error: MizarError) => void;
    const cancellation = new Promise<never>((_, reject) => { rejectDisposed = reject; });
    pending.add(rejectDisposed);
    let deadline = Date.now() + limits.hookWait;
    async function hook(entry: Entry, phase: keyof ApiInterceptor, value: ApiInvocationMetadata | ApiOutcomeMetadata): Promise<unknown> {
      active();
      if (!entry.active || !entry.hooks[phase]) return;
      const remaining = deadline - Date.now();
      if (remaining <= 0) throw new MizarError('TIMEOUT', 'API interceptor exceeded its bounded wait', { operation: 'interceptor' });
      let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => reject(new MizarError('TIMEOUT', 'API interceptor exceeded its bounded wait', { operation: 'interceptor' })), remaining); });
      try {
        return await Promise.race([Promise.resolve().then(() => {
          active();
          if (!entry.active) return;
          return entry.hooks[phase]!(value as ApiOutcomeMetadata);
        }), cancellation, timeout]);
      } finally { if (timer !== undefined) clearTimeout(timer); }
    }
    async function observe(phase: 'success' | 'fail' | 'complete', value: ApiOutcomeMetadata): Promise<void> {
      for (const entry of selected) {
        if (disposed) return;
        try { await hook(entry, phase, value); } catch { /* Read-only observer failures cannot rewrite the outcome. */ }
      }
    }
    try {
      let result: T;
      try {
        for (const entry of selected) if (await hook(entry, 'invoke', metadata) === false) throw new MizarError('CANCELLED', 'API call was vetoed by an interceptor', { operation: api });
        active();
        result = await Promise.race([Promise.resolve().then(() => { active(); return actualValidatedCall(); }), cancellation]);
      } catch (error) {
        if (disposed) throw cancelled();
        // No original error message/stack/cause goes to observers. This avoids
        // disclosing credentials echoed by a transport, OS or application hook.
        const code = own(error, 'code');
        const value: ApiOutcomeMetadata = Object.freeze({ ...metadata, outcome: 'failure', errorCode: codes.has(code as MizarErrorCode) ? code as MizarErrorCode : 'SYSTEM_ERROR' });
        deadline = Date.now() + limits.hookWait;
        await observe('fail', value); await observe('complete', value); active();
        throw error instanceof MizarError ? error : new MizarError('SYSTEM_ERROR', 'API interception or operation failed', { operation: api });
      }
      const value: ApiOutcomeMetadata = Object.freeze({ ...metadata, outcome: 'success', resultKind: kind(result) });
      deadline = Date.now() + limits.hookWait;
      await observe('success', value); await observe('complete', value); active();
      return result;
    } finally { pending.delete(rejectDisposed); }
  }
  return { addInterceptor, removeInterceptor, dispatch,
    dispose() {
      if (disposed) return;
      disposed = true;
      for (const entry of [...entries]) entry.remove();
      for (const reject of pending) reject(cancelled());
      pending.clear();
    },
  };
}
