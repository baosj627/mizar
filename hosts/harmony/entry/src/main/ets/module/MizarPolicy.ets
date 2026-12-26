export class MizarPolicy {
  static readonly available: boolean = false;
  static storageJson(value: string): boolean {
    return false;
  }
  static network(flags: number, timeoutMs: number): number {
    return -1;
  }
  static compare(left: string, right: string): number {
    return -2;
  }
  static segments(pairs: Int32Array, limit: number): number {
    return -1;
  }
  static cache(rows: Float64Array, ttl: number, skew: number, maximum: number): number {
    return -1;
  }
}
