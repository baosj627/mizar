import { unknownRuntimeInfo, validateRuntimeEngineReceipt } from '../../core/src/runtime-info.ts';
import type { RuntimeInfo, RuntimeWebAssemblyInfo } from '../../core/src/runtime-info.ts';
import type { createBridgeCaller } from './shared.ts';

const own = (value: unknown, key: string): unknown => {
  if (!value || typeof value !== 'object') return undefined;
  const property = Object.getOwnPropertyDescriptor(value, key);
  return property && Object.prototype.hasOwnProperty.call(property, 'value') ? property.value : undefined;
};
type ModuleConstructor = new (bytes: Uint8Array) => unknown;
type InstanceConstructor = new (module: unknown) => { exports: { add?: (a: number, b: number) => unknown } };

/** Fixed bounded module, no imports, loops, memories, network or arbitrary payload. */
export function probeRuntimeWebAssembly(value: unknown): RuntimeWebAssemblyInfo {
  const Module = own(value, 'Module'), Instance = own(value, 'Instance');
  const moduleConstructor = typeof Module === 'function', instanceConstructor = typeof Instance === 'function';
  if (!moduleConstructor || !instanceConstructor) return Object.freeze({ moduleConstructor, instanceConstructor, basicExecution: 'unavailable', executionThread: 'background' });
  try {
    const bytes = new Uint8Array([
      0, 97, 115, 109, 1, 0, 0, 0,
      1, 7, 1, 96, 2, 127, 127, 1, 127,
      3, 2, 1, 0, 7, 7, 1, 3, 97, 100, 100, 0, 0,
      10, 9, 1, 7, 0, 32, 0, 32, 1, 106, 11,
    ]);
    const module = new (Module as ModuleConstructor)(bytes);
    const instance = new (Instance as InstanceConstructor)(module);
    const add = instance.exports?.add;
    const passed = typeof add === 'function' && add(19, 23) === 42 && add(-1, 1) === 0;
    return Object.freeze({ moduleConstructor, instanceConstructor, basicExecution: passed ? 'passed' : 'failed', executionThread: 'background' });
  } catch {
    // Existence is not execution support; do not forward engine messages/paths.
    return Object.freeze({ moduleConstructor, instanceConstructor, basicExecution: 'failed', executionThread: 'background' });
  }
}

export function createLynxRuntimeInfo(ready: Promise<void>, operations: ReadonlySet<string>,
  caller: ReturnType<typeof createBridgeCaller> | undefined, active: () => void) {
  let pending: Promise<RuntimeInfo> | undefined;
  return function getRuntimeInfo(): Promise<RuntimeInfo> {
    active();
    if (!pending) {
      pending = (async () => {
        await ready; active();
        if (!operations.has('getRuntimeInfo') || !caller) return unknownRuntimeInfo('lynx');
        const receipt = validateRuntimeEngineReceipt(await caller.call('invoke', ['getRuntimeInfo', '{}']));
        active();
        // Current native operation is Android-only. Other hosts remain unknown;
        // a WebAssembly global in an old/browser-backed host is not enough.
        const wasm = probeRuntimeWebAssembly(typeof WebAssembly === 'undefined' ? undefined : WebAssembly);
        return Object.freeze({ target: 'lynx' as const, ...receipt, wasm });
      })();
      void pending.catch(() => { pending = undefined; });
    }
    return pending;
  };
}

