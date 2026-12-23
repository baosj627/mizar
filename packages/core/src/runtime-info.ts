import { MizarError } from './errors.ts';
import type { MizarTarget } from './types.ts';

export type RuntimeEngine = 'primjs' | 'v8' | 'unknown';
export interface RuntimeWebAssemblyInfo {
  readonly moduleConstructor: boolean | null;
  readonly instanceConstructor: boolean | null;
  /** A fixed addition module only; not a performance, SIMD or threading claim. */
  readonly basicExecution: 'not-tested' | 'unavailable' | 'passed' | 'failed';
  readonly executionThread: 'background' | 'unknown';
}
export interface RuntimeInfo {
  readonly target: MizarTarget;
  readonly mainThreadEngine: 'primjs' | 'unknown';
  readonly requestedBackgroundEngine: 'primjs' | 'v8' | null;
  readonly backgroundEngine: RuntimeEngine;
  /** Native observation matches the requested engine; never a configured/UA guess. */
  readonly engineVerified: boolean;
  readonly lynxVersion: string | null;
  readonly wasm: RuntimeWebAssemblyInfo;
}
export interface RuntimeInfoAPI { getRuntimeInfo(): Promise<RuntimeInfo> }
export interface RuntimeInfoPort { getRuntimeInfo?(): Promise<unknown> }

const own = (value: unknown, key: string): unknown => {
  if (!value || typeof value !== 'object') return undefined;
  const property = Object.getOwnPropertyDescriptor(value, key);
  return property && Object.prototype.hasOwnProperty.call(property, 'value') ? property.value : undefined;
};
const invalid = (): never => { throw new MizarError('SYSTEM_ERROR', 'Invalid runtime information receipt'); };
const engine = (value: unknown): value is RuntimeEngine => value === 'primjs' || value === 'v8' || value === 'unknown';

/** Only the exact bounded native fields are retained; no device identifiers or paths. */
export function validateRuntimeEngineReceipt(value: unknown): Omit<RuntimeInfo, 'target' | 'wasm'> {
  const mainThreadEngine = own(value, 'mainThreadEngine'), requestedBackgroundEngine = own(value, 'requestedBackgroundEngine');
  const backgroundEngine = own(value, 'backgroundEngine'), engineVerified = own(value, 'engineVerified'), lynxVersion = own(value, 'lynxVersion');
  if (mainThreadEngine !== 'primjs' && mainThreadEngine !== 'unknown') return invalid();
  if (requestedBackgroundEngine !== null && requestedBackgroundEngine !== 'primjs' && requestedBackgroundEngine !== 'v8') return invalid();
  if (!engine(backgroundEngine) || typeof engineVerified !== 'boolean'
    || engineVerified !== (backgroundEngine !== 'unknown' && backgroundEngine === requestedBackgroundEngine)) return invalid();
  if (lynxVersion !== null && (typeof lynxVersion !== 'string' || !/^[0-9][A-Za-z0-9._+-]{0,63}$/.test(lynxVersion))) return invalid();
  return { mainThreadEngine, requestedBackgroundEngine, backgroundEngine, engineVerified, lynxVersion };
}
export function unknownRuntimeInfo(target: MizarTarget): RuntimeInfo {
  return Object.freeze({ target, mainThreadEngine: 'unknown', requestedBackgroundEngine: null, backgroundEngine: 'unknown',
    engineVerified: false, lynxVersion: null, wasm: Object.freeze({ moduleConstructor: null, instanceConstructor: null,
      basicExecution: 'not-tested', executionThread: 'unknown' }) });
}
export function validateRuntimeInfo(value: unknown, target: MizarTarget): RuntimeInfo {
  if (own(value, 'target') !== target) return invalid();
  const receipt = validateRuntimeEngineReceipt(value), wasm = own(value, 'wasm');
  const moduleConstructor = own(wasm, 'moduleConstructor'), instanceConstructor = own(wasm, 'instanceConstructor');
  const basicExecution = own(wasm, 'basicExecution'), executionThread = own(wasm, 'executionThread');
  if (![null, true, false].includes(moduleConstructor as null | boolean) || ![null, true, false].includes(instanceConstructor as null | boolean)) return invalid();
  if (basicExecution !== 'not-tested' && basicExecution !== 'unavailable' && basicExecution !== 'passed' && basicExecution !== 'failed') return invalid();
  if (executionThread !== 'background' && executionThread !== 'unknown') return invalid();
  if (basicExecution === 'not-tested') {
    if (moduleConstructor !== null || instanceConstructor !== null || executionThread !== 'unknown') return invalid();
  } else {
    if (target !== 'lynx' || executionThread !== 'background' || typeof moduleConstructor !== 'boolean' || typeof instanceConstructor !== 'boolean') return invalid();
    if (basicExecution === 'unavailable' ? moduleConstructor && instanceConstructor : !moduleConstructor || !instanceConstructor) return invalid();
  }
  return Object.freeze({ target, ...receipt, wasm: Object.freeze({ moduleConstructor: moduleConstructor as boolean | null,
    instanceConstructor: instanceConstructor as boolean | null, basicExecution, executionThread }) });
}

/** Lazy, coalesced per Mizar owner. No polling and no startup/image-path probes. */
export function createRuntimeInfoReader(port: RuntimeInfoPort | undefined, target: MizarTarget) {
  let pending: Promise<RuntimeInfo> | undefined;
  return function read(): Promise<RuntimeInfo> {
    if (!pending) {
      pending = Promise.resolve().then(async () => port?.getRuntimeInfo
        ? validateRuntimeInfo(await port.getRuntimeInfo(), target) : unknownRuntimeInfo(target));
      void pending.catch(() => { pending = undefined; });
    }
    return pending;
  };
}

