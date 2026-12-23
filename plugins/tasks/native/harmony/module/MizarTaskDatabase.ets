// Copyright 2026 Mizar. All rights reserved.
// Adapted from MizarCoroutineModule.executeDb: private StoreConfig and finally
// close. Bound prepared batches, rollback, typed rows and quotas are additions.
import { common } from '@kit.AbilityKit';
import { relationalStore } from '@kit.ArkData';
import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { deviceInfo } from '@kit.BasicServicesKit';
import { hilog } from '@kit.PerformanceAnalysisKit';
import BuildProfile from 'BuildProfile';
import { NativeTaskArgs, SqlValue, SqlBlob, SqlResult, DatabaseResult, DatabaseVersionResult,
  MizarNativeTaskError, taskBytes, taskUnicode, taskSqlKind, validateNativeTask, isDatabaseAction } from './MizarTaskPolicy';
import { MizarWorkerTask, nativeTaskDigest } from './MizarTaskContext';
function databaseFailure(stage: string, code: number): void {
  // Worker diagnostics never include SQL, arguments, database names or paths.
  if (!BuildProfile.DEBUG) return;
  const nativeCode = typeof code === 'number' && Number.isSafeInteger(code) ? code : 0;
  try { hilog.warn(0x0000, 'MizarTaskDatabase', 'stage=%{public}s code=%{public}d', stage, nativeCode); } catch (_) { /* Diagnostics cannot change task settlement. */ }
}
function hashName(value: string): string { return nativeTaskDigest(new util.TextEncoder().encodeInto(value)); }
function stat(path: string): fileIo.Stat | undefined {
  try { return fileIo.lstatSync(path); } catch (error) { if ((error as BusinessError).code === 13900002) return undefined; databaseFailure('stat', (error as BusinessError).code); throw new MizarNativeTaskError('STORAGE_ERROR'); }
}
function directory(path: string): void {
  let info = stat(path);
  if (!info) { try { fileIo.mkdirSync(path); } catch (_) { /* Concurrent own-directory creation: verify below. */ } info = stat(path); }
  if (!info || info.isSymbolicLink() || !info.isDirectory()) throw new MizarNativeTaskError('STORAGE_ERROR');
}
function databasePlugin(context: common.UIAbilityContext): string {
  // Only our signed package's fixed extension is loadable; no business path or
  // SQL can select a library. Harmony uses arm64/arm in bundleCodeDir/libs.
  const abi = deviceInfo.abiList.split(',')[0].trim();
  const architecture = abi === 'arm64-v8a' ? 'arm64' : abi === 'armeabi-v7a' ? 'arm' : abi === 'x86_64' ? 'x86_64' : '';
  if (!architecture || !context.bundleCodeDir) throw new MizarNativeTaskError('STORAGE_ERROR');
  return context.bundleCodeDir + '/libs/' + architecture + '/libmizartaskdbguard.so';
}
function databaseLocation(context: common.UIAbilityContext, args: NativeTaskArgs): relationalStore.StoreConfig {
  // StoreConfig.customDir is relative to databaseDir/rdb, not databaseDir.
  // Keep the native store identity unchanged; guards inspect its real location.
  const rdb = context.databaseDir + '/rdb', root = rdb + '/mizar-tasks-v1', namespace = hashName(args.namespace!), name = hashName(args.database!);
  const existing = stat(root + '/' + namespace + '/' + name + '.db');
  // Logical readonly batches must not create an empty database or reserve a
  // name when the requested database is absent.
  if (args.readOnly && (!existing || existing.isSymbolicLink() || !existing.isFile())) throw new MizarNativeTaskError('STORAGE_ERROR');
  directory(context.databaseDir); directory(rdb); directory(root); const path = root + '/' + namespace; directory(path);
  const identities = new Set<string>();
  for (const file of fileIo.listFileSync(path)) {
    if (/^[0-9a-f]{64}\.slot$/.test(file)) { directory(path + '/' + file); identities.add(file.slice(0, 64)); }
    else if (/^[0-9a-f]{64}\.db(?:-wal|-shm|-journal|-dwr|-compare)?$/.test(file)) {
      const info = stat(path + '/' + file);
      if (!info || info.isSymbolicLink() || !info.isFile() || (file.endsWith('.db') && info.size > 16777216)) throw new MizarNativeTaskError('STORAGE_ERROR');
      identities.add(file.slice(0, 64));
    } else throw new MizarNativeTaskError('STORAGE_ERROR');
  }
  if (identities.size > 8) throw new MizarNativeTaskError('STORAGE_ERROR');
  // Atomically reserved logical DB slots survive failed opens: no unbounded
  // name probing can create an unlimited number of database files. Existing
  // stores also count when an older host reserved its slot outside /rdb.
  const slot = path + '/' + name + '.slot';
  if (!stat(slot)) { if (!identities.has(name) && identities.size >= 8) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED'); directory(slot); }
  else directory(slot);
  return { name: name + '.db', customDir: 'mizar-tasks-v1/' + namespace, securityLevel: relationalStore.SecurityLevel.S1,
    allowRebuild: false, pluginLibs: [databasePlugin(context)] };
}
function executableSql(sql: string): string {
  // The independent lexer already validated this statement. Transaction.execute
  // rejects leading comments; strip that prefix only, never literals or binds.
  return sql.replace(/^(?:\s+|--[^\n]*(?:\n|$)|\/\*[\s\S]*?\*\/)+/, '');
}
async function pragmaNumber(transaction: relationalStore.Transaction, sql: string): Promise<number> {
  const value = await transaction.execute(sql);
  if (typeof value !== 'number') throw new MizarNativeTaskError('STORAGE_ERROR');
  const number = value as number;
  if (!Number.isSafeInteger(number)) throw new MizarNativeTaskError('STORAGE_ERROR');
  return number;
}
function parameter(value: SqlValue): relationalStore.ValueType {
  // ArkTS does not narrow this object-containing union through a combined OR
  // predicate. Return each scalar as its actual SDK value type, and decode only
  // the independently validated SqlBlob branch into Uint8Array.
  if (value === null) return null;
  if (typeof value === 'string') return value as string;
  if (typeof value === 'number') return value as number;
  const blob = value as SqlBlob;
  return new util.Base64Helper().decodeSync(blob.data);
}
async function scalar(transaction: relationalStore.Transaction, sql: string): Promise<string> {
  const result = await transaction.querySql(sql);
  try { if (!result.goToNextRow()) throw new MizarNativeTaskError('STORAGE_ERROR'); return result.getString(0); }
  finally { result.close(); }
}
async function valueAt(result: relationalStore.ResultSet, index: number): Promise<SqlValue> {
  const type = await result.getColumnType(index);
  if (type === relationalStore.ColumnType.NULL) return null;
  if (type === relationalStore.ColumnType.INTEGER) {
    // Reading as text first avoids accepting a rounded 64-bit native integer.
    const text = result.getString(index), number = Number(text);
    if (!/^-?(?:0|[1-9][0-9]*)$/.test(text) || !Number.isSafeInteger(number)) throw new MizarNativeTaskError('STORAGE_ERROR'); return number;
  }
  if (type === relationalStore.ColumnType.REAL) {
    const number = result.getDouble(index);
    // Match the public SqlValue contract before COMMIT, including a SQLite REAL
    // whose double happens to be an integral but unsafe JS number (e.g. 1e20).
    if (!Number.isFinite(number) || (Number.isInteger(number) && !Number.isSafeInteger(number))) throw new MizarNativeTaskError('STORAGE_ERROR');
    return number;
  }
  if (type === relationalStore.ColumnType.TEXT) { const text = result.getString(index); taskUnicode(text, 'STORAGE_ERROR'); if (taskBytes(text) > 1048576) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED'); return text; }
  if (type === relationalStore.ColumnType.BLOB) {
    const bytes = result.getBlob(index); if (bytes.byteLength > 786432) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
    const blob: SqlBlob = { type: 'blob', data: new util.Base64Helper().encodeToStringSync(bytes) }; return blob;
  }
  throw new MizarNativeTaskError('STORAGE_ERROR');
}

/** Called only inside ThreadWorker. All store and ResultSet ownership stays here. */
export async function executeWorkerTask(action: string, json: string, context: common.UIAbilityContext,
  task: MizarWorkerTask): Promise<Object> {
  // The worker independently validates the serialized boundary.
  const args = validateNativeTask(action, json); task.check();
  if (!isDatabaseAction(action)) throw new MizarNativeTaskError('UNSUPPORTED');
  let store: relationalStore.RdbStore | null = null, transaction: relationalStore.Transaction | null = null, committed = false;
  let stage = 'location';
  try {
    const config = databaseLocation(context, args); task.check(); stage = 'open'; store = await relationalStore.getRdbStore(context, config); task.check();
    // RdbStore.querySql uses a pooled reader, even after beginTransaction on
    // the writer. Keep every query, PRAGMA and write on this owned connection.
    stage = 'begin'; transaction = await store.createTransaction(); task.check();
    stage = 'configure'; await transaction.execute('PRAGMA query_only=OFF'); task.check();
    stage = 'page-size';
    const pageSize = await pragmaNumber(transaction, 'PRAGMA page_size');
    if (!Number.isSafeInteger(pageSize) || pageSize < 512 || pageSize > 65536) throw new MizarNativeTaskError('STORAGE_ERROR');
    stage = 'page-limit';
    const maximum = Math.floor(16777216 / pageSize), installed = await pragmaNumber(transaction, 'PRAGMA max_page_count=' + maximum.toString());
    if (installed < 1 || installed > maximum) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
    // Foreign keys must already be enabled before BEGIN: setting that PRAGMA
    // inside an active SQLite transaction is a no-op. Never silently weaken it.
    stage = 'foreign-keys';
    if (await transaction.execute('PRAGMA foreign_keys') !== 1) throw new MizarNativeTaskError('STORAGE_ERROR');
    if (args.readOnly) { stage = 'readonly'; await transaction.execute('PRAGMA query_only=ON'); }
    task.check();
    let currentVersion = 0;
    if (action === 'getDatabaseVersion' || action === 'migrateDatabase') {
      stage = 'version'; currentVersion = await pragmaNumber(transaction, 'PRAGMA user_version'); task.check();
      if (!Number.isInteger(currentVersion) || currentVersion < 0 || currentVersion > 2147483647 || (action === 'migrateDatabase' && currentVersion !== args.fromVersion!)) throw new MizarNativeTaskError('STORAGE_ERROR');
    }
    const output: DatabaseResult = { results: [] }; let rowCount = 0;
    for (const statement of args.statements!) {
      task.check(); const parameters: relationalStore.ValueType[] = statement.parameters.map(parameter);
      const item: SqlResult = { columns: [], rows: [], rowsAffected: 0, lastInsertRowId: null };
      if (statement.kind === 'query') {
        stage = 'query';
        const rows = await transaction.querySql(statement.sql, parameters);
        try {
          task.check(); item.columns = rows.columnNames.slice();
          if (item.columns.length > 128) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
          for (const column of item.columns) taskUnicode(column, 'STORAGE_ERROR');
          while (rows.goToNextRow()) {
            task.check(); if (++rowCount > 1000) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
            const row: SqlValue[] = []; for (let index = 0; index < item.columns.length; index++) { row.push(await valueAt(rows, index)); task.check(); }
            item.rows.push(row);
            if (taskBytes(JSON.stringify({ results: output.results.concat([item]) })) > 1048576) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
          }
        } finally { rows.close(); }
      } else {
        const verb = taskSqlKind(statement); stage = 'execute'; await transaction.execute(executableSql(statement.sql), parameters); task.check();
        if (['INSERT', 'UPDATE', 'DELETE', 'REPLACE'].includes(verb)) {
          stage = 'changes'; const changed = Number(await scalar(transaction, 'SELECT CAST(changes() AS TEXT)'));
          if (!Number.isSafeInteger(changed) || changed < 0) throw new MizarNativeTaskError('STORAGE_ERROR'); item.rowsAffected = changed;
          if (changed > 0 && (verb === 'INSERT' || verb === 'REPLACE')) {
            stage = 'row-id'; const rowId = await scalar(transaction, 'SELECT CAST(last_insert_rowid() AS TEXT)');
            if (!/^-?(?:0|[1-9][0-9]*)$/.test(rowId)) throw new MizarNativeTaskError('STORAGE_ERROR'); item.lastInsertRowId = rowId;
          }
        }
      }
      output.results.push(item); task.check();
      if (taskBytes(JSON.stringify(output)) > 1048576) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
    }
    if (action === 'migrateDatabase') {
      task.check(); stage = 'migrate-version'; await transaction.execute('PRAGMA user_version=' + args.toVersion!.toString()); task.check();
      if (await transaction.execute('PRAGMA user_version') !== args.toVersion!) throw new MizarNativeTaskError('STORAGE_ERROR');
      output.fromVersion = args.fromVersion!; output.toVersion = args.toVersion!;
    }
    task.check(); stage = 'reset-readonly'; await transaction.execute('PRAGMA query_only=OFF'); task.check();
    stage = 'commit'; await transaction.commit(); committed = true; transaction = null;
    if (action === 'getDatabaseVersion') { const version: DatabaseVersionResult = { version: currentVersion }; return version; }
    return output;
  } catch (error) {
    databaseFailure(stage, (error as BusinessError).code);
    if (transaction && !committed) {
      let resetFailed = false;
      try { await transaction.execute('PRAGMA query_only=OFF'); } catch (resetError) { resetFailed = true; databaseFailure('reset-readonly', (resetError as BusinessError).code); }
      try { await transaction.rollback(); } catch (rollbackError) { databaseFailure('rollback', (rollbackError as BusinessError).code); throw new MizarNativeTaskError('STORAGE_ERROR'); }
      if (resetFailed) throw new MizarNativeTaskError('STORAGE_ERROR');
    }
    if (error instanceof MizarNativeTaskError) throw error;
    // SQL, parameters, private paths and platform messages never escape.
    const code = (error as BusinessError).code;
    throw new MizarNativeTaskError([14800026, 14800029, 14800031, 14800047].includes(code) ? 'RESOURCE_EXHAUSTED' : 'STORAGE_ERROR');
  } finally {
    if (store) { try { await store.close(); } catch (error) { databaseFailure('close', (error as BusinessError).code); if (!committed) throw new MizarNativeTaskError('STORAGE_ERROR'); } }
  }
}
