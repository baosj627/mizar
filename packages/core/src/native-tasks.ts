import { MizarError, normalizeMizarError } from './errors.ts';
import { createCancellationController } from './cancellation.ts';
import { sandboxMizarError } from './sandbox.ts';
import { databaseOptions, databaseVersionOptions, databaseMigrationOptions, nativeDigestOptions, databaseValue, TASK_INPUT_BYTES } from './native-tasks-validation.mjs';
import { sandboxBase64Size, sandboxUtf8Size } from './sandbox-files.mjs';
import type { MizarAdapter, NativeTaskAPI, NativeTaskStats, NativeTaskBackend, DatabaseResult, DatabaseStatement } from './types.ts';
const backends = new Set<NativeTaskBackend>(['android-threadpool', 'ios-gcd', 'harmony-worker']);
const bad = (): never => { throw new MizarError('STORAGE_ERROR', 'Invalid database response'); };
function ownDatabaseField(input: unknown, name: string): unknown {
  if (!input || typeof input !== 'object') bad();
  const field = Object.getOwnPropertyDescriptor(input, name);
  if (!field || !('value' in field)) bad();
  return field!.value;
}
export function validateDatabaseResult(value: unknown, statements: DatabaseStatement[]): DatabaseResult {
  const result = value as DatabaseResult;
  if (!result || !Array.isArray(result.results) || result.results.length !== statements.length) bad();
  let rows = 0;
  const results = result.results.map((entry, index) => {
    if (!entry || !Array.isArray(entry.columns) || entry.columns.length > 128 || entry.columns.some(column => typeof column !== 'string') || !Array.isArray(entry.rows)
      || !Number.isSafeInteger(entry.rowsAffected) || entry.rowsAffected < 0 || entry.lastInsertRowId !== null && (typeof entry.lastInsertRowId !== 'string' || !/^-?\d{1,20}$/.test(entry.lastInsertRowId))) bad();
    if (statements[index].kind === 'query' ? entry.rowsAffected !== 0 || entry.lastInsertRowId !== null : entry.columns.length !== 0 || entry.rows.length !== 0) bad();
    if (entry.rowsAffected === 0 && entry.lastInsertRowId !== null) bad();
    rows += entry.rows.length; if (rows > 1000) bad();
    return { columns: [...entry.columns], rows: entry.rows.map(row => { if (!Array.isArray(row) || row.length !== entry.columns.length) bad(); return row.map(databaseValue); }), rowsAffected: entry.rowsAffected, lastInsertRowId: entry.lastInsertRowId };
  });
  if (sandboxUtf8Size(JSON.stringify({ results })) > TASK_INPUT_BYTES) bad(); return { results };
}
export function validateNativeStats(value: unknown): NativeTaskStats {
  const stats = value as NativeTaskStats;
  if (!stats || !backends.has(stats.backend) || typeof stats.disposed !== 'boolean' || stats.pending > 32 || stats.running > 4 || ['pending', 'running', 'succeeded', 'failed', 'cancelled'].some(key => !Number.isSafeInteger(stats[key as keyof NativeTaskStats]) || Number(stats[key as keyof NativeTaskStats]) < 0)) {
    throw new MizarError('SYSTEM_ERROR', 'Invalid native task statistics');
  }
  return { pending: stats.pending, running: stats.running, succeeded: stats.succeeded, failed: stats.failed, cancelled: stats.cancelled, disposed: stats.disposed, backend: stats.backend };
}
export function createNativeTaskAPI(adapter: MizarAdapter | undefined, namespace: string): NativeTaskAPI & { dispose(): void } {
  const pending = new Set<() => void>(); let disposed = false;
  async function invoke<T>(operation: 'executeDatabase' | 'getDatabaseVersion' | 'migrateDatabase' | 'runNativeTask', payload: any, validate: (value: unknown) => T): Promise<T> {
    if (disposed || payload.signal?.aborted) throw new MizarError('CANCELLED', 'Native task cancelled');
    const method = adapter?.[operation]; if (!method) throw new MizarError('UNSUPPORTED', `${operation} is unavailable`);
    return new Promise((resolve, reject) => {
      let settled = false; const signal = payload.signal;
      const controller = createCancellationController();
      let timer: ReturnType<typeof setTimeout> | undefined;
      const cleanup = () => { if (timer !== undefined) clearTimeout(timer); pending.delete(cancel); signal?.removeEventListener('abort', cancel); };
      const fail = (error: MizarError) => { if (settled) return; settled = true; cleanup(); reject(error); controller?.abort(error); };
      const cancel = () => fail(new MizarError('CANCELLED', 'Native task cancelled'));
      pending.add(cancel); signal?.addEventListener('abort', cancel, { once: true });
      if (signal?.aborted) { cancel(); return; }
      if (payload.timeout > 0) timer = setTimeout(() => fail(new MizarError('TIMEOUT', 'Native task deadline exceeded')), payload.timeout);
      Promise.resolve().then(() => settled ? undefined : (method as Function).call(adapter, { ...payload, signal: controller?.signal ?? signal })).then(value => {
        if (settled) return;
        try { const result = validate(value); settled = true; cleanup(); resolve(result); }
        catch (error) { fail(new MizarError(operation !== 'runNativeTask' ? 'STORAGE_ERROR' : 'SYSTEM_ERROR', 'Invalid native task response', { cause: error })); }
      }, error => fail(normalizeMizarError(error, operation !== 'runNativeTask' ? 'STORAGE_ERROR' : 'SYSTEM_ERROR', operation)));
    });
  }
  return {
    async executeDatabase(options) { try { const value = databaseOptions(options, namespace); return invoke('executeDatabase', value, reply => validateDatabaseResult(reply, value.statements)); } catch (error) { throw sandboxMizarError(error, 'executeDatabase'); } },
    async getDatabaseVersion(options) {
      try { const value = databaseVersionOptions(options, namespace); return invoke('getDatabaseVersion', value, reply => {
        if (!reply || typeof reply !== 'object' || Reflect.ownKeys(reply).length !== 1) bad();
        const version = ownDatabaseField(reply, 'version');
        if (typeof version !== 'number' || !Number.isInteger(version) || version < 0 || version > 2147483647) bad();
        return { version: version as number };
      }); } catch (error) { throw sandboxMizarError(error, 'getDatabaseVersion'); }
    },
    async migrateDatabase(options) {
      try { const value = databaseMigrationOptions(options, namespace); return invoke('migrateDatabase', value, reply => {
        if (ownDatabaseField(reply, 'fromVersion') !== value.fromVersion || ownDatabaseField(reply, 'toVersion') !== value.toVersion) bad();
        const result = validateDatabaseResult(reply, value.statements);
        return { ...result, fromVersion: value.fromVersion, toVersion: value.toVersion };
      }); } catch (error) { throw sandboxMizarError(error, 'migrateDatabase'); }
    },
    async runNativeTask(options) {
      let value: ReturnType<typeof nativeDigestOptions>;
      try { value = nativeDigestOptions(options); } catch (error) { throw sandboxMizarError(error, 'runNativeTask'); }
      return invoke('runNativeTask', value, reply => {
        const result = reply as Awaited<ReturnType<NativeTaskAPI['runNativeTask']>>;
        if (!result || result.type !== 'sha256' || !/^[a-f0-9]{64}$/.test(result.hash) || result.size !== sandboxBase64Size(value.data) || !backends.has(result.backend)) throw new MizarError('SYSTEM_ERROR', 'Invalid native digest');
        return { type: 'sha256', hash: result.hash, size: result.size, backend: result.backend };
      });
    },
    async getNativeTaskStats() { if (disposed) throw new MizarError('CANCELLED', 'Native tasks disposed'); if (!adapter?.getNativeTaskStats) throw new MizarError('UNSUPPORTED', 'Native task statistics are unavailable'); return validateNativeStats(await adapter.getNativeTaskStats()); },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...pending]) cancel(); },
  };
}
