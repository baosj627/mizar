// Copyright 2026 Mizar. All rights reserved.
// Adapted from MizarCoroutineModule / MizarCoroutinePolicy: owned task lifecycle
// and private database location. SQL binding, quotas and worker isolation added.
import { util } from '@kit.ArkTS';

export interface SqlBlob { type: string; data: string }
export type SqlValue = null | string | number | SqlBlob;
export interface SqlStatement { kind: string; sql: string; parameters: SqlValue[] }
export interface NativeTaskArgs {
  taskId: string; timeout: number; type?: string; data?: string; encoding?: string;
  namespace?: string; database?: string; readOnly?: boolean; statements?: SqlStatement[];
  fromVersion?: number; toVersion?: number;
}
export interface SqlResult { columns: string[]; rows: SqlValue[][]; rowsAffected: number; lastInsertRowId: string | null }
export interface DatabaseResult { results: SqlResult[]; fromVersion?: number; toVersion?: number }
export interface DatabaseVersionResult { version: number }
export function isDatabaseAction(action: string): boolean { return ['executeDatabase', 'getDatabaseVersion', 'migrateDatabase'].includes(action); }
export interface ShaResult { type: string; hash: string; size: number; backend: string }
export class MizarNativeTaskError extends Error {
  code: string;
  constructor(code: string) { super('Native task operation failed.'); this.code = code; }
}
export function taskKeys(value: Object, allowed: string[]): void {
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  for (const key of Object.keys(value)) if (!allowed.includes(key)) throw new MizarNativeTaskError('INVALID_ARGUMENT');
}
export function taskUnicode(value: string, code: string = 'INVALID_ARGUMENT'): void {
  if (typeof value !== 'string') throw new MizarNativeTaskError(code);
  for (let index = 0; index < value.length; index++) {
    const current = value.charCodeAt(index);
    if (current >= 0xD800 && current <= 0xDBFF) {
      const next = value.charCodeAt(++index); if (!(next >= 0xDC00 && next <= 0xDFFF)) throw new MizarNativeTaskError(code);
    } else if (current >= 0xDC00 && current <= 0xDFFF) throw new MizarNativeTaskError(code);
  }
}
export function taskBytes(value: string): number { taskUnicode(value); return new util.TextEncoder().encodeInto(value).byteLength; }
export function taskBase64Size(value: string, maximum: number): number {
  if (typeof value !== 'string' || value.length % 4 !== 0) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  if (value.length > Math.ceil(maximum / 3) * 4) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
  if (!value.length) return 0;
  const padding = value.endsWith('==') ? 2 : value.endsWith('=') ? 1 : 0;
  const alphabet = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/';
  for (let index = 0; index < value.length - padding; index++) if (alphabet.indexOf(value.charAt(index)) < 0) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  const last = alphabet.indexOf(value.charAt(value.length - padding - 1));
  if ((padding === 2 && (last & 15) !== 0) || (padding === 1 && (last & 3) !== 0)) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  const size = value.length / 4 * 3 - padding;
  if (size > maximum) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED'); return size;
}

/** Tokens, not regexp SQL stripping: literals/comments never become commands. */
export function taskSqlTokens(sql: string): string[] {
  if (typeof sql !== 'string' || !sql.trim().length || taskBytes(sql) > 8192) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  const tokens: string[] = []; let index = 0;
  while (index < sql.length) {
    const c = sql.charAt(index), next = sql.charAt(index + 1);
    if (c === '\u0000') throw new MizarNativeTaskError('INVALID_ARGUMENT');
    if (/\s/.test(c)) { index++; continue; }
    if (c === '-' && next === '-') { index += 2; while (index < sql.length && sql.charAt(index) !== '\n') index++; continue; }
    if (c === '/' && next === '*') {
      const end = sql.indexOf('*/', index + 2); if (end < 0) throw new MizarNativeTaskError('INVALID_ARGUMENT'); index = end + 2; continue;
    }
    if (c === "'" || c === '"' || c === '`' || c === '[') {
      const quote = c === '[' ? ']' : c; let word = '', closed = false; index++;
      while (index < sql.length) {
        const current = sql.charAt(index++);
        if (current === quote) {
          if (sql.charAt(index) === quote && quote !== ']') { word += quote; index++; continue; }
          closed = true; break;
        }
        if (current === '\u0000') throw new MizarNativeTaskError('INVALID_ARGUMENT'); word += current;
      }
      if (!closed) throw new MizarNativeTaskError('INVALID_ARGUMENT');
      tokens.push(c === "'" ? '<LITERAL>' : '<IDENTIFIER>' + word.toUpperCase()); continue;
    }
    if (/[A-Za-z_]/.test(c)) {
      let word = c; index++; while (index < sql.length && /[A-Za-z0-9_]/.test(sql.charAt(index))) word += sql.charAt(index++);
      tokens.push(word.toUpperCase()); continue;
    }
    tokens.push(c); index++;
  }
  if (tokens[tokens.length - 1] === ';') tokens.pop();
  if (!tokens.length || tokens.includes(';')) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  return tokens;
}
export function taskSqlKind(statement: SqlStatement): string {
  taskKeys(statement, ['kind', 'sql', 'parameters']);
  const tokens = taskSqlTokens(statement.sql);
  for (let index = 0; index + 1 < tokens.length; index++) if (tokens[index] === 'WITHOUT' && tokens[index + 1] === 'ROWID') throw new MizarNativeTaskError('INVALID_ARGUMENT');
  for (const token of tokens) {
    const word = token.startsWith('<IDENTIFIER>') ? token.substring(12) : token;
    if (['ATTACH', 'DETACH', 'PRAGMA', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE',
      'LOAD_EXTENSION', 'READFILE', 'WRITEFILE', 'EVAL', 'FTS3_TOKENIZER'].includes(word) || word.startsWith('PRAGMA_')) {
      throw new MizarNativeTaskError('INVALID_ARGUMENT');
    }
  }
  if (statement.kind === 'query') { if (tokens[0] !== 'SELECT') throw new MizarNativeTaskError('INVALID_ARGUMENT'); }
  else if (statement.kind === 'exec') {
    const verb = tokens[0];
    const ddl = (verb === 'CREATE' && (tokens[1] === 'TABLE' || tokens[1] === 'INDEX' || (tokens[1] === 'UNIQUE' && tokens[2] === 'INDEX'))) ||
      (verb === 'ALTER' && tokens[1] === 'TABLE') || (verb === 'DROP' && (tokens[1] === 'TABLE' || tokens[1] === 'INDEX'));
    if (!ddl && !['INSERT', 'UPDATE', 'DELETE', 'REPLACE'].includes(verb)) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  } else throw new MizarNativeTaskError('INVALID_ARGUMENT');
  if (!Array.isArray(statement.parameters) || statement.parameters.length > 128) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  let placeholders = 0;
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (token === ':' || token === '@' || token === '$') throw new MizarNativeTaskError('INVALID_ARGUMENT');
    if (token === '?') {
      if (index + 1 < tokens.length && /^[0-9]$/.test(tokens[index + 1])) throw new MizarNativeTaskError('INVALID_ARGUMENT'); placeholders++;
    }
  }
  if (placeholders !== statement.parameters.length) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  for (const value of statement.parameters) taskSqlValue(value);
  return tokens[0];
}
export function taskSqlValue(value: SqlValue): void {
  if (value === null) return;
  if (typeof value === 'string') { taskUnicode(value as string); return; }
  if (typeof value === 'number') {
    if (!Number.isFinite(value) || (Number.isInteger(value) && !Number.isSafeInteger(value))) throw new MizarNativeTaskError('INVALID_ARGUMENT'); return;
  }
  taskKeys(value, ['type', 'data']);
  if (value.type !== 'blob') throw new MizarNativeTaskError('INVALID_ARGUMENT'); taskBase64Size(value.data, 1048576);
}
export function validateNativeTask(action: string, json: string): NativeTaskArgs {
  if (typeof json !== 'string' || json.length > 4194304) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
  let args: NativeTaskArgs;
  try { args = JSON.parse(json) as NativeTaskArgs; } catch (_) { throw new MizarNativeTaskError('INVALID_ARGUMENT'); }
  taskKeys(args, action === 'migrateDatabase' ? ['taskId', 'namespace', 'database', 'readOnly', 'statements', 'timeout', 'fromVersion', 'toVersion'] : isDatabaseAction(action) ? ['taskId', 'namespace', 'database', 'readOnly', 'statements', 'timeout'] :
    action === 'runNativeTask' ? ['taskId', 'type', 'data', 'encoding', 'timeout'] : ['taskId']);
  if (typeof args.taskId !== 'string' || !/^[A-Za-z0-9._:-]{1,128}$/.test(args.taskId)) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  if (action === 'cancelNativeTask') return args;
  if (!Number.isInteger(args.timeout) || args.timeout < 0 || args.timeout > 2147483647) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  if (action === 'runNativeTask') {
    if (args.type !== 'sha256' || args.encoding !== 'base64') throw new MizarNativeTaskError('INVALID_ARGUMENT');
    taskBase64Size(args.data!, 2097152); return args;
  }
  if (!isDatabaseAction(action)) throw new MizarNativeTaskError('UNSUPPORTED');
  if (taskBytes(json) > 1048576) throw new MizarNativeTaskError('RESOURCE_EXHAUSTED');
  if (typeof args.namespace !== 'string' || !args.namespace.length || args.namespace.length > 1024 || !/^[\x20-\x7E]+$/.test(args.namespace) ||
    typeof args.database !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(args.database) || typeof args.readOnly !== 'boolean' ||
    !Array.isArray(args.statements) || args.statements.length > 32 || (action === 'getDatabaseVersion' ? args.statements.length !== 0 || !args.readOnly : args.statements.length < 1)) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  if (action === 'migrateDatabase' && (args.readOnly || !Number.isInteger(args.fromVersion) || args.fromVersion! < 0 || args.fromVersion! > 2147483647 || !Number.isInteger(args.toVersion) || args.toVersion! <= args.fromVersion! || args.toVersion! > 2147483647)) throw new MizarNativeTaskError('INVALID_ARGUMENT');
  for (const statement of args.statements) { taskSqlKind(statement); if (args.readOnly && statement.kind !== 'query') throw new MizarNativeTaskError('INVALID_ARGUMENT'); }
  return args;
}
