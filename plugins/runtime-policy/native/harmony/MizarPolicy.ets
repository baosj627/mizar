import policy from 'libmizar_policy.so';

export class MizarPolicy {
  static readonly available: boolean = true;
  static storageJson(value: string): boolean {
    return policy.storageJson(value) === 1;
  }
  static network(flags: number, timeoutMs: number): number {
    return policy.network(flags, timeoutMs);
  }
  static compare(left: string, right: string): number {
    return policy.compare(left, right);
  }
  static segments(pairs: Int32Array, limit: number): number {
    if (pairs.byteOffset !== 0 || pairs.byteLength !== pairs.buffer.byteLength) return -1;
    return policy.segments(pairs, limit);
  }
  static cache(rows: Float64Array, ttl: number, skew: number, maximum: number): number {
    if (rows.byteOffset !== 0 || rows.byteLength !== rows.buffer.byteLength) return -1;
    return policy.cache(rows, ttl, skew, maximum);
  }
}
