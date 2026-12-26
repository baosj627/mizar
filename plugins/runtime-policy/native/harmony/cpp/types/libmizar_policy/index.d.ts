export function storageJson(value: string): number;
export function network(flags: number, timeoutMs: number): number;
export function compare(left: string, right: string): number;
export function segments(pairs: Int32Array, limit: number): number;
export function cache(rows: Float64Array, ttl: number, skew: number, maximum: number): number;
