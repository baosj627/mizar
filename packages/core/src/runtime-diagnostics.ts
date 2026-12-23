import { MizarError } from './errors.ts';
import { createLoggerFactory } from './logger.ts';

export type RuntimeDiagnosticKind = 'error' | 'unhandledRejection' | 'pageNotFound';
export type RuntimeDiagnosticSource = 'vue' | 'window' | 'worker' | 'weixin' | 'alipay' | 'framework' | 'lynx';
export interface NativeRuntimeDiagnosticsPort {
  prepare(): Promise<void>;
  capabilities(): { error: boolean; unhandledRejection: boolean };
  subscribe(listener: (value: unknown) => void): () => void;
  /** Private native owner lifetime, not a second business error event. */
  onRetire?(listener: () => void): () => void;
}
/** Attach only the actual SDK callback. Never replace Promise or suppress the SDK reporter. */
export function connectNativeRuntimeDiagnostics(owner: RuntimeDiagnosticsOwner, port?: NativeRuntimeDiagnosticsPort): () => void {
  let retired = false, stop: (() => void) | undefined, offRetire:(()=>void)|undefined,source: ReturnType<RuntimeDiagnosticsOwner['attach']> | undefined;
  const clean = () => { const previousStop = stop, previousSource = source;stop=undefined;source=undefined;try{previousStop?.();}catch{/* Removal failure cannot advertise a live diagnostic source. */}finally{previousSource?.dispose();} };
  const retire=()=>{if(retired)return;retired=true;try{offRetire?.();}catch{}offRetire=undefined;clean();};
  if(port?.onRetire)try{offRetire=port.onRetire(retire);if(retired){offRetire();offRetire=undefined;}}catch{retire();}
  if (port) void Promise.resolve().then(() => retired ? undefined : port.prepare()).then(() => {
    if (retired) return;
    const caps = port.capabilities();
    if (caps.error !== true) return;
    source = owner.attach('lynx', caps.unhandledRejection === true ? ['error', 'unhandledRejection'] : ['error']);
    stop = port.subscribe(value => {
      if (retired) return;
      const kind = own(value, 'kind'), message = own(value, 'message'), stack = own(value, 'stack');
      if (typeof message !== 'string' || message.length > 2048 || (stack !== null && stack !== undefined && (typeof stack !== 'string' || stack.length > 4096))) return;
      const error = { message, stack };
      if (kind === 'unhandledRejection' && caps.unhandledRejection === true) source?.unhandledRejection(error);
      else if (kind === 'error') source?.error(error, 'Lynx SDK callback');
    });
    if(typeof stop!=='function')throw new MizarError('SYSTEM_ERROR','Native diagnostics did not return its listener owner');
    // An actual SDK callback may synchronously retire the runtime while its
    // subscription is still returning the exact physical unsubscribe handle.
    if(retired)clean();
  }).catch(() => { clean(); });
  return retire;
}
export interface RuntimeErrorEvent {
  readonly kind: 'error' | 'unhandledRejection';
  readonly source: RuntimeDiagnosticSource;
  readonly timestamp: number;
  readonly message: string;
  readonly stack: string | null;
  readonly info: string | null;
}
export interface PageNotFoundEvent {
  readonly kind: 'pageNotFound';
  readonly source: RuntimeDiagnosticSource;
  readonly timestamp: number;
  /** Application path only. Route query values are intentionally omitted. */
  readonly path: string;
  readonly isEntryPage: boolean;
}
export interface RuntimeDiagnosticsCapabilities {
  readonly error: boolean;
  readonly unhandledRejection: boolean;
  readonly pageNotFound: boolean;
  readonly sources: readonly RuntimeDiagnosticSource[];
}
export interface RuntimeDiagnosticsAPI {
  getRuntimeDiagnosticsCapabilities(): RuntimeDiagnosticsCapabilities;
  onError(listener: (event: RuntimeErrorEvent) => void | Promise<void>): () => void;
  onUnhandledRejection(listener: (event: RuntimeErrorEvent) => void | Promise<void>): () => void;
  onPageNotFound(listener: (event: PageNotFoundEvent) => void | Promise<void>): () => void;
}
export type NavigationDiagnostic = { kind: 'error'; error: unknown; info?: string } | { kind: 'pageNotFound'; path: string; isEntryPage?: boolean };
type DiagnosticEvent = RuntimeErrorEvent | PageNotFoundEvent;
type Listener = (event: DiagnosticEvent) => void | Promise<void>;
export interface RuntimeDiagnosticsOwner extends RuntimeDiagnosticsAPI {
  attach(source: RuntimeDiagnosticSource, kinds: readonly RuntimeDiagnosticKind[]): {
    error(value: unknown, info?: string): void;
    unhandledRejection(value: unknown): void;
    pageNotFound(path: string, isEntryPage?: boolean): void;
    dispose(): void;
  };
  dispose(): void;
}
const owners = new WeakMap<object, RuntimeDiagnosticsOwner>();
/** Bootstrap-private association; never a second business capability facade. */
export function registerRuntimeDiagnostics(runtime: object, owner: RuntimeDiagnosticsOwner) { owners.set(runtime, owner); }
export function unregisterRuntimeDiagnostics(runtime: object) { owners.delete(runtime); }
export function attachRuntimeDiagnostics(runtime: object, source: RuntimeDiagnosticSource, kinds: readonly RuntimeDiagnosticKind[]) {
  const owner = owners.get(runtime);
  if (!owner) throw new MizarError('CANCELLED', 'The diagnostic runtime has retired');
  return owner.attach(source, kinds);
}
function own(value: unknown, key: string): unknown {
  if (!value || typeof value !== 'object') return undefined;
  try { const descriptor = Object.getOwnPropertyDescriptor(value, key); return descriptor && Object.prototype.hasOwnProperty.call(descriptor, 'value') ? descriptor.value : undefined; }
  catch { return undefined; }
}
/** No storage, network, raw Promise, component instance, request, or route query. */
export function createRuntimeDiagnosticsAPI(): RuntimeDiagnosticsOwner {
  let disposed = false, delivering = false;
  const bindings = new Set<{ source: RuntimeDiagnosticSource; kinds: Set<RuntimeDiagnosticKind>; active: boolean }>();
  const listeners = new Map<RuntimeDiagnosticKind, Set<Listener>>();
  const logs = createLoggerFactory();
  const sanitizer = logs.create({ tag: 'runtime', maxEntries: 1, maxEntryBytes: 8192, maxBytes: 8192 });
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'The diagnostic runtime has retired'); };
  function safe(value: unknown, fallback: string): string {
    sanitizer.clear(); sanitizer.error(typeof value === 'string' ? value : fallback);
    const text = sanitizer.getEntries()[0]?.message ?? fallback; sanitizer.clear(); return text;
  }
  function capabilities(): RuntimeDiagnosticsCapabilities {
    const has = (kind: RuntimeDiagnosticKind) => !disposed && [...bindings].some(binding => binding.active && binding.kinds.has(kind));
    return { error: has('error'), unhandledRejection: has('unhandledRejection'), pageNotFound: has('pageNotFound'), sources: [...new Set([...bindings].filter(binding => binding.active).map(binding => binding.source))] };
  }
  function subscribe(kind: RuntimeDiagnosticKind, listener: Listener): () => void {
    active(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'A diagnostic listener must be a function');
    if (!capabilities()[kind]) throw new MizarError('UNSUPPORTED', 'No actual diagnostic source is attached for this event');
    if ([...listeners.values()].reduce((count, set) => count + set.size, 0) >= 64) throw new MizarError('RESOURCE_EXHAUSTED', 'Diagnostic listener limit reached');
    let entries = listeners.get(kind); if (!entries) { entries = new Set(); listeners.set(kind, entries); } entries.add(listener);
    return () => { entries!.delete(listener); };
  }
  function publish(binding: { active: boolean }, event: DiagnosticEvent) {
    if (disposed || !binding.active || delivering) return;
    delivering = true;
    try {
      const entries = listeners.get(event.kind);
      for (const listener of [...(entries ?? [])]) {
        if (disposed || !binding.active) break; if (!entries!.has(listener)) continue;
        try { void Promise.resolve(listener(Object.freeze({ ...event }))).catch(() => {}); } catch { /* Consumer failure must not create an error-reporting loop. */ }
      }
    } finally { delivering = false; }
  }
  return {
    getRuntimeDiagnosticsCapabilities() { active(); return capabilities(); },
    onError: listener => subscribe('error', listener as Listener),
    onUnhandledRejection: listener => subscribe('unhandledRejection', listener as Listener),
    onPageNotFound: listener => subscribe('pageNotFound', listener as Listener),
    attach(source, kinds) {
      active();
      if (!['vue', 'window', 'worker', 'weixin', 'alipay', 'framework', 'lynx'].includes(source) || !Array.isArray(kinds) || kinds.length < 1 || kinds.length > 3 || kinds.some(kind => !['error', 'unhandledRejection', 'pageNotFound'].includes(kind))) throw new MizarError('INVALID_ARGUMENT', 'Invalid diagnostic source');
      if (bindings.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', 'Diagnostic source limit reached');
      const binding = { source, kinds: new Set(kinds), active: true }; bindings.add(binding);
      function error(kind: 'error' | 'unhandledRejection', value: unknown, info?: string) {
        if (disposed || !binding.active || !binding.kinds.has(kind) || delivering) return;
        const message = typeof value === 'string' ? value : own(value, 'message');
        const stack = own(value, 'stack');
        publish(binding, { kind, source, timestamp: Date.now(), message: safe(message, 'Runtime error (non-string details omitted)'), stack: typeof stack === 'string' ? safe(stack, '') : null, info: typeof info === 'string' ? safe(info.slice(0, 128), '') : null });
      }
      return {
        error: (value, info) => error('error', value, info), unhandledRejection: value => error('unhandledRejection', value),
        pageNotFound(path, isEntryPage = false) {
          if (disposed || !binding.active || !binding.kinds.has('pageNotFound') || typeof path !== 'string') return;
          publish(binding, { kind: 'pageNotFound', source, timestamp: Date.now(), path: safe(path.split(/[?#]/)[0]!.slice(0, 1024), 'Unknown route'), isEntryPage: isEntryPage === true });
        },
        dispose() { binding.active = false; bindings.delete(binding); },
      };
    },
    dispose() { if (disposed) return; disposed = true; for (const binding of bindings) binding.active = false; bindings.clear(); listeners.clear(); logs.dispose(); },
  };
}
