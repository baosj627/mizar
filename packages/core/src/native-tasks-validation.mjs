// The legacy coroutine facade had typed payloads but no result/binding contract.
// Reuse the existing portable sandbox codec/namespace validator; add only the
// bounded SQL and native-job envelope needed for the unified Mizar transport.
import { sandboxFields, sandboxNamespace, sandboxUtf8Size, sandboxBase64Size, sandboxEncodeUtf8, sandboxFailure } from './sandbox-files.mjs';
export const TASK_INPUT_BYTES = 1024 * 1024;
const invalid = () => { throw sandboxFailure('INVALID_ARGUMENT', 'Invalid native task arguments'); };
function array(value, maximum) {
  if (!Array.isArray(value) || value.length > maximum) invalid();
  const values = [];
  for (let i = 0; i < value.length; i++) {
    const field = Object.getOwnPropertyDescriptor(value, String(i));
    if (!field || !Object.prototype.hasOwnProperty.call(field, 'value')) invalid(); values.push(field.value);
  }
  if (Reflect.ownKeys(value).some(key => key !== 'length' && (typeof key !== 'string' || !/^(0|[1-9]\d*)$/.test(key) || Number(key) >= value.length))) invalid();
  return values;
}
export function databaseValue(value) {
  if (value === null || typeof value === 'string') { if (typeof value === 'string') { if (value.length > TASK_INPUT_BYTES) throw sandboxFailure('RESOURCE_EXHAUSTED', 'Database value exceeds its budget'); sandboxUtf8Size(value); } return value; }
  if (typeof value === 'number' && Number.isFinite(value) && (!Number.isInteger(value) || Number.isSafeInteger(value))) return value;
  if (value && typeof value === 'object' && !Array.isArray(value)) {
    const blob = sandboxFields(value, ['type', 'data']);
    if (blob.type !== 'blob') invalid(); sandboxBase64Size(blob.data); return { type: 'blob', data: blob.data };
  }
  invalid();
}
/** Tokenize quotes/comments rather than searching raw SQL or splitting on ';'. */
export function databaseSQL(sql, kind, parameterCount) {
  if (typeof sql !== 'string' || !sql || sql.length > 8192 || sandboxUtf8Size(sql) > 8192 || /[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]/.test(sql)) invalid();
  const tokens = []; let i = 0, terminated = false;
  while (i < sql.length) {
    const char = sql[i];
    if (/\s/.test(char)) { i++; continue; }
    if (sql.slice(i, i + 2) === '--') { i += 2; while (i < sql.length && sql[i] !== '\n' && sql[i] !== '\r') i++; continue; }
    if (sql.slice(i, i + 2) === '/*') { const end = sql.indexOf('*/', i + 2); if (end < 0) invalid(); i = end + 2; continue; }
    if (terminated) invalid();
    if (char === ';') { terminated = true; i++; continue; }
    if ([':', '@', '$'].includes(char) || char === '?' && /[0-9]/.test(sql[i + 1] ?? '')) invalid();
    if (["'", '"', '`', '['].includes(char)) {
      const close = char === '[' ? ']' : char; let text = ''; let done = false; i++;
      while (i < sql.length) {
        if (sql[i] === close) { if (char !== '[' && sql[i + 1] === close) { text += close; i += 2; continue; } i++; done = true; break; }
        text += sql[i++];
      }
      if (!done) invalid(); tokens.push({ value: text.toUpperCase(), quoted: true, literal: char === "'" }); continue;
    }
    const word = /^[A-Za-z_][A-Za-z0-9_]*/.exec(sql.slice(i));
    if (word) { tokens.push({ value: word[0].toUpperCase(), quoted: false }); i += word[0].length; }
    else { tokens.push({ value: char, quoted: false }); i++; }
  }
  const first = tokens[0]; if (!first || first.quoted || !['exec', 'query'].includes(kind)) invalid();
  if (kind === 'query' ? first.value !== 'SELECT' : !['CREATE', 'ALTER', 'DROP', 'INSERT', 'UPDATE', 'DELETE', 'REPLACE'].includes(first.value)) invalid();
  const uniqueIndex = first.value === 'CREATE' && tokens[1]?.value === 'UNIQUE' && !tokens[1]?.quoted && tokens[2]?.value === 'INDEX' && !tokens[2]?.quoted;
  if (['CREATE', 'DROP'].includes(first.value) && !uniqueIndex && (tokens[1]?.quoted || !['TABLE', 'INDEX'].includes(tokens[1]?.value))) invalid();
  if (first.value === 'ALTER' && (tokens[1]?.quoted || tokens[1]?.value !== 'TABLE')) invalid();
  for (let index = 0; index < tokens.length; index++) {
    const token = tokens[index];
    if (!token.literal && token.value === 'WITHOUT' && !tokens[index + 1]?.literal && tokens[index + 1]?.value === 'ROWID') invalid();
    if (!token.literal && (token.value.startsWith('PRAGMA_') || ['ATTACH', 'DETACH', 'PRAGMA', 'BEGIN', 'COMMIT', 'ROLLBACK', 'SAVEPOINT', 'RELEASE', 'VACUUM', 'LOAD_EXTENSION', 'READFILE', 'WRITEFILE', 'EVAL', 'FTS3_TOKENIZER'].includes(token.value))) invalid();
    if (['LOAD_EXTENSION', 'READFILE', 'WRITEFILE', 'EVAL', 'FTS3_TOKENIZER'].includes(token.value) && tokens[index + 1]?.value === '(') invalid();
  }
  if (parameterCount !== undefined && tokens.filter(token => !token.quoted && token.value === '?').length !== parameterCount) invalid();
  return sql;
}
export function nativeTaskTimeout(value) {
  const result = value ?? 15000;
  if (!Number.isInteger(result) || result < 0 || result > 2147483647) invalid(); return result;
}
function signal(value) {
  if (value !== undefined && (typeof value !== 'object' || value === null || typeof value.aborted !== 'boolean' || typeof value.addEventListener !== 'function' || typeof value.removeEventListener !== 'function')) invalid();
  return value;
}
export function databaseOptions(input, namespace) {
  const value = sandboxFields(input, ['database', 'statements', 'readOnly', 'timeout', 'signal']);
  if (typeof value.database !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value.database) || value.readOnly !== undefined && typeof value.readOnly !== 'boolean') invalid();
  const statements = array(value.statements, 32).map(statement => {
    const item = sandboxFields(statement, ['kind', 'sql', 'parameters']);
    if (value.readOnly && item.kind !== 'query') invalid();
    const parameters = item.parameters === undefined ? [] : array(item.parameters, 128).map(databaseValue);
    return { kind: item.kind, sql: databaseSQL(item.sql, item.kind, parameters.length), parameters };
  });
  if (!statements.length) invalid();
  const payload = { namespace: sandboxNamespace(namespace), database: value.database, readOnly: value.readOnly ?? false, statements, timeout: nativeTaskTimeout(value.timeout) };
  if (sandboxUtf8Size(JSON.stringify(payload)) > TASK_INPUT_BYTES) throw sandboxFailure('RESOURCE_EXHAUSTED', 'Database input exceeds 1 MiB');
  return { ...payload, signal: signal(value.signal) };
}
export function nativeDigestOptions(input) {
  const value = sandboxFields(input, ['type', 'data', 'encoding', 'timeout', 'signal']);
  if (value.type !== 'sha256' || value.encoding !== undefined && !['utf8', 'base64'].includes(value.encoding)) invalid();
  const data = value.encoding === 'base64' ? value.data : sandboxEncodeUtf8(value.data);
  sandboxBase64Size(data);
  return { type: 'sha256', data, encoding: 'base64', timeout: nativeTaskTimeout(value.timeout), signal: signal(value.signal) };
}
export function databaseVersionOptions(input, namespace) {
  const value = sandboxFields(input, ['database', 'timeout', 'signal']);
  if (typeof value.database !== 'string' || !/^[A-Za-z0-9_-]{1,64}$/.test(value.database)) invalid();
  return { namespace: sandboxNamespace(namespace), database: value.database, readOnly: true, statements: [], timeout: nativeTaskTimeout(value.timeout), signal: signal(value.signal) };
}
export function databaseMigrationOptions(input, namespace) {
  const value = sandboxFields(input, ['database', 'statements', 'fromVersion', 'toVersion', 'timeout', 'signal']);
  if (!Number.isInteger(value.fromVersion) || value.fromVersion < 0 || value.fromVersion > 2147483647
    || !Number.isInteger(value.toVersion) || value.toVersion <= value.fromVersion || value.toVersion > 2147483647) invalid();
  const payload = { ...databaseOptions({ database: value.database, statements: value.statements, timeout: value.timeout, signal: value.signal }, namespace), fromVersion: value.fromVersion, toVersion: value.toVersion };
  const { signal: ignored, ...wire } = payload;
  if (sandboxUtf8Size(JSON.stringify(wire)) > TASK_INPUT_BYTES) throw sandboxFailure('RESOURCE_EXHAUSTED', 'Database migration input exceeds 1 MiB');
  return payload;
}
