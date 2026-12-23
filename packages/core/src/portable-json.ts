import { MizarError } from './errors.ts';
import { sandboxUtf8Size } from './sandbox-files.mjs';
/** Internal strict JSON snapshot. It never invokes getters or user toJSON hooks. */
export function serializePortableJson(input: unknown, limits: { bytes: number; nodes: number; depth: number; operation: string }): string {
  const invalid = () => new MizarError('INVALID_ARGUMENT', 'Expected bounded portable JSON data', { operation: limits.operation });
  const quota = () => new MizarError('RESOURCE_EXHAUSTED', 'Portable JSON data exceeds its quota', { operation: limits.operation });
  const seen = new Set<object>(); let nodes = 0, bytes = 0;
  function text(value: string) { if (value.length > limits.bytes) throw quota(); try { bytes += sandboxUtf8Size(value); } catch { throw invalid(); } if (bytes > limits.bytes) throw quota(); }
  function own(value: object, key: string) { const field = Object.getOwnPropertyDescriptor(value, key); if (!field || !('value' in field)) throw invalid(); return field.value; }
  function copy(value: unknown, depth: number): unknown {
    if (++nodes > limits.nodes || depth > limits.depth) throw quota();
    if (value === null || typeof value === 'boolean') return value;
    if (typeof value === 'number') { if (!Number.isFinite(value)) throw invalid(); return value; }
    if (typeof value === 'string') { text(value); return value; }
    if (!value || typeof value !== 'object' || seen.has(value)) throw invalid();
    seen.add(value);
    try {
      if (Array.isArray(value)) {
        if (value.length > limits.nodes) throw quota();
        if (Reflect.ownKeys(value).some(key => key !== 'length' && (typeof key !== 'string' || !/^\d+$/.test(key) || String(Number(key)) !== key || Number(key) >= value.length))) throw invalid();
        return Array.from({ length: value.length }, (_, index) => copy(own(value, String(index)), depth + 1));
      }
      const prototype = Object.getPrototypeOf(value);
      if (prototype !== null && Object.getPrototypeOf(prototype) !== null) throw invalid();
      const keys = Reflect.ownKeys(value); if (keys.length > limits.nodes) throw quota();
      const output = Object.create(null) as Record<string, unknown>;
      for (const key of keys) { if (typeof key !== 'string') throw invalid(); text(key); output[key] = copy(own(value, key), depth + 1); }
      return output;
    } finally { seen.delete(value); }
  }
  const value = JSON.stringify(copy(input, 0));
  if (sandboxUtf8Size(value) > limits.bytes) throw quota();
  return value;
}
