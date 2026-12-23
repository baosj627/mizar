import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';

export type LoggerLevel = 'debug' | 'info' | 'warn' | 'error';
export type LoggerValue = null | boolean | number | string | readonly LoggerValue[] | { readonly [key: string]: LoggerValue };
export interface LoggerOptions {
  tag?: string;
  minLevel?: LoggerLevel;
  /** Explicit opt-in. Only sanitized snapshots, never original objects, are sent. */
  console?: boolean;
  /** Default false: callers must explicitly opt into storing sanitized details. */
  includeDetails?: boolean;
  maxEntries?: number;
  maxEntryBytes?: number;
  /** Sum of serialized UTF-8 entry bytes (metadata included). */
  maxBytes?: number;
  maxDepth?: number;
  /** Extend the built-in sensitive names; they cannot be disabled. */
  sensitiveKeys?: readonly string[];
}
export interface LoggerEntry {
  readonly sequence: number;
  readonly timestamp: number;
  readonly level: LoggerLevel;
  readonly tag: string;
  readonly message: string;
  readonly truncated: boolean;
  readonly details?: LoggerValue;
}
export interface Logger {
  debug(message: string, details?: unknown): void;
  info(message: string, details?: unknown): void;
  warn(message: string, details?: unknown): void;
  error(message: string, details?: unknown): void;
  getEntries(): readonly LoggerEntry[];
  clear(): void;
  /** Returns text only. This does not write files or invoke system sharing. */
  export(format?: 'json' | 'text'): string;
  dispose(): void;
}

const priorities: Record<LoggerLevel, number> = { debug: 0, info: 1, warn: 2, error: 3 };
const REDACTED = '[REDACTED]';
const TRUNCATED = '[Truncated]';
const sensitiveNames = ['token', 'password', 'passwd', 'pwd', 'authorization', 'authentication', 'cookie', 'secret', 'apikey', 'accesskey', 'privatekey', 'credential', 'sessionid', 'signature'];
const invalid = (message: string) => new MizarError('INVALID_ARGUMENT', message, { operation: 'createLogger' });
const cancelled = () => new MizarError('CANCELLED', 'Logger was disposed', { operation: 'logger' });
function integer(value: unknown, fallback: number, minimum: number, maximum: number, name: string): number {
  if (value === undefined) return fallback;
  if (!Number.isSafeInteger(value) || (value as number) < minimum || (value as number) > maximum) throw invalid(`${name} must be an integer within ${minimum}..${maximum}`);
  return value as number;
}
function normalized(value: string) { return value.toLowerCase().replace(/[^a-z0-9]/g, ''); }
function plain(value: object): boolean {
  const prototype = Object.getPrototypeOf(value);
  // Also accept plain records from another JS realm; do not invoke constructors
  // or user toJSON/toString hooks to establish their identity.
  return prototype === null || Object.getPrototypeOf(prototype) === null;
}
function ownValue(value: object, key: string): unknown {
  const descriptor = Object.getOwnPropertyDescriptor(value, key);
  return descriptor && 'value' in descriptor ? descriptor.value : descriptor ? '[Accessor]' : undefined;
}
function freeze<T>(value: T): T {
  if (value && typeof value === 'object') {
    for (const key of Object.keys(value)) freeze((value as Record<string, unknown>)[key]);
    Object.freeze(value);
  }
  return value;
}
/** Bounded portable Unicode handling; the reused MMKV/WFC codec counts bytes. */
function validUnicode(value: string): string {
  let result = '';
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code >= 0xd800 && code <= 0xdbff) {
      const low = value.charCodeAt(index + 1);
      if (low >= 0xdc00 && low <= 0xdfff) { result += value[index] + value[++index]; continue; }
      result += '\ufffd';
    } else result += code >= 0xdc00 && code <= 0xdfff ? '\ufffd' : value[index];
  }
  return result;
}
function fitString(value: string, bytes: number): string {
  if (sandboxUtf8Size(value) <= bytes) return value;
  let result = '', used = 0;
  for (const character of value) {
    const size = sandboxUtf8Size(character);
    if (used + size > bytes) break;
    result += character; used += size;
  }
  return result;
}

/**
 * Internal runtime-owned factory, not a second public capability facade.
 * The reference commerce source has account-operation-log routing and WFC
 * console traces, not a reusable bounded logger. Reuse its already-migrated
 * sandboxUtf8Size codec here; retain that module's migration/license notices.
 * Redaction is a safety net, not perfect DLP: never log credentials or payloads
 * as free-form messages. No automatic request/event interception or storage.
 */
export function createLoggerFactory() {
  const owners = new Set<Logger>();
  let disposed = false;
  function create(input: LoggerOptions = {}): Logger {
    if (disposed) throw cancelled();
    let options: Record<string, unknown>;
    try {
      if (!plain(input)) throw invalid('Logger options must be a plain object');
      options = sandboxFields(input, ['tag', 'minLevel', 'console', 'includeDetails', 'maxEntries', 'maxEntryBytes', 'maxBytes', 'maxDepth', 'sensitiveKeys']);
    }
    catch { throw invalid('Logger options must contain supported data fields'); }
    const minLevel = options.minLevel ?? 'info';
    if (typeof minLevel !== 'string' || !Object.prototype.hasOwnProperty.call(priorities, minLevel)) throw invalid('Unknown logger level');
    for (const name of ['console', 'includeDetails']) if (options[name] !== undefined && typeof options[name] !== 'boolean') throw invalid(`${name} must be boolean`);
    const maxEntries = integer(options.maxEntries, 200, 1, 1024, 'maxEntries');
    const maxEntryBytes = integer(options.maxEntryBytes, 8192, 512, 65536, 'maxEntryBytes');
    const maxBytes = integer(options.maxBytes, 256 * 1024, 512, 4 * 1024 * 1024, 'maxBytes');
    const maxDepth = integer(options.maxDepth, 6, 1, 16, 'maxDepth');
    if (maxEntryBytes > maxBytes) throw invalid('maxEntryBytes must not exceed maxBytes');
    if (options.tag !== undefined && (typeof options.tag !== 'string' || options.tag.length > 128 || sandboxUtf8Size(validUnicode(options.tag)) > 128)) throw invalid('Logger tag must be a string of at most 128 UTF-8 bytes');
    const additional = new Set<string>();
    if (options.sensitiveKeys !== undefined) {
      if (!Array.isArray(options.sensitiveKeys) || options.sensitiveKeys.length > 32) throw invalid('sensitiveKeys must be a bounded string array');
      for (let index = 0; index < options.sensitiveKeys.length; index++) {
        const descriptor = Object.getOwnPropertyDescriptor(options.sensitiveKeys, String(index));
        if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor, 'value')) throw invalid('Sensitive keys must be data strings');
        const item = descriptor.value;
        if (typeof item !== 'string' || item.length > 64 || !normalized(item)) throw invalid('Sensitive keys must contain 1..64 characters');
        additional.add(normalized(item));
      }
    }
    if (owners.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Release unused loggers before creating another', { operation: 'createLogger' });
    const sensitive = (key: string) => {
      const name = normalized(key);
      return additional.has(name) || sensitiveNames.some(part => name.includes(part)) || name === 'auth' || name === 'sig' || name === 'sign';
    };
    // Match sensitive keys first. Otherwise a harmless outer field such as
    // "Error: password=..." consumes the inner credential before it is scanned.
    const sensitiveField = new RegExp(`["']?([a-z0-9_.-]*(?:${[...sensitiveNames, ...additional].join('|')})[a-z0-9_.-]*|auth|sig|sign)["']?\\s*[:=]\\s*(?:"(?:\\\\.|[^"\\\\])*"|'(?:\\\\.|[^'\\\\])*'|[^\\s&;,}]+)`, 'gi');
    let truncated = false;
    function redact(value: string, bytes: number): string {
      // Do not scan/retain arbitrarily large strings. Redact before limiting the
      // output so a cut in the middle of a credential cannot expose its prefix.
      const scanLimit = Math.min(65536, Math.max(1024, maxEntryBytes * 4));
      if (value.length > scanLimit) truncated = true;
      let text = validUnicode(value.slice(0, scanLimit));
      text = text.replace(/\b([a-z][a-z0-9+.-]*:\/\/)[^/\s@]+@/gi, '$1[REDACTED]@');
      text = text.replace(/\b(?:set-cookie|cookie)\s*:[^\r\n]*/gi, `Cookie: ${REDACTED}`);
      text = text.replace(/([?&#;])([^=?&#;\s]+)=([^&#;\s]*)/g, (whole, separator: string, key: string) => {
        let decoded = key;
        try { for (let round = 0; round < 4 && decoded.includes('%'); round++) decoded = decodeURIComponent(decoded); }
        catch { return `${separator}${key}=${REDACTED}`; }
        return sensitive(decoded) ? `${separator}${key}=${REDACTED}` : whole;
      });
      text = text.replace(/\b(?:Bearer|Basic)\s+[a-z0-9._~+/=-]+/gi, REDACTED);
      text = text.replace(/\beyJ[a-z0-9_-]+\.[a-z0-9_-]+\.[a-z0-9_-]+\b/gi, REDACTED);
      text = text.replace(sensitiveField, (_whole, key: string) => `${key}=${REDACTED}`);
      text = text.replace(/["']?([a-z][a-z0-9_.-]{0,127})["']?\s*[:=]\s*(?:"(?:\\.|[^"\\])*"|'(?:\\.|[^'\\])*'|[^\s&;,}]+)/gi, (whole, key: string) => sensitive(key) ? `${key}=${REDACTED}` : whole);
      const fitted = fitString(text, bytes);
      if (fitted !== text) truncated = true;
      return fitted;
    }
    const tag = redact(options.tag as string ?? '', 128);
    const tagTruncated = truncated;
    const includeDetails = options.includeDetails === true;
    const outputToConsole = options.console === true;
    const buffer: { json: string; bytes: number }[] = [];
    let totalBytes = 0, sequence = 0, closed = false;
    function active() { if (closed || disposed) throw cancelled(); }
    function snapshot(value: unknown): LoggerValue {
      const seen = new Set<object>();
      let nodes = 0, chars = 0;
      const limit = Math.max(64, Math.min(256, maxEntryBytes / 4));
      function copy(value: unknown, depth: number): LoggerValue {
        if (++nodes > limit || chars > maxEntryBytes) { truncated = true; return TRUNCATED; }
        if (value === null || typeof value === 'boolean') return value;
        if (typeof value === 'number') return Number.isFinite(value) ? value : `[${String(value)}]`;
        if (typeof value === 'string' || typeof value === 'bigint') {
          const text = redact(String(value), Math.min(1024, maxEntryBytes / 2)); chars += text.length;
          return text;
        }
        if (value === undefined) return '[Undefined]';
        if (typeof value === 'function') return '[Function]';
        if (typeof value === 'symbol') return '[Symbol]';
        if (depth >= maxDepth) { truncated = true; return '[MaxDepth]'; }
        if (seen.has(value)) return '[Circular]';
        seen.add(value);
        try {
          if (Array.isArray(value)) {
            const result: LoggerValue[] = [];
            for (let index = 0; index < value.length; index++) {
              if (nodes >= limit || chars > maxEntryBytes) { truncated = true; result.push(TRUNCATED); break; }
              result.push(copy(ownValue(value, String(index)), depth + 1));
            }
            return result;
          }
          const result = Object.create(null) as Record<string, LoggerValue>;
          if (value instanceof Error) {
            for (const key of ['name', 'message', 'stack', 'cause']) {
              const child = ownValue(value, key);
              if (child !== undefined) result[key] = copy(child, depth + 1);
            }
            if (!result.name) result.name = 'Error';
          } else {
            if (!plain(value)) return '[Opaque Object]';
          }
          let examined = 0;
          for (const key in value) {
            if (++examined > limit || nodes >= limit || chars > maxEntryBytes) { truncated = true; result['[Truncated]'] = TRUNCATED; break; }
            if (!Object.prototype.hasOwnProperty.call(value, key)) continue;
            const safeKey = redact(key, 128); chars += safeKey.length;
            result[safeKey] = key.length > 256 || sensitive(key) ? REDACTED : copy(ownValue(value, key), depth + 1);
          }
          return result;
        } catch { return '[Uninspectable]'; }
        finally { seen.delete(value); }
      }
      return copy(value, 0);
    }
    function write(level: LoggerLevel, message: string, details?: unknown) {
      active();
      if (typeof message !== 'string') throw new MizarError('INVALID_ARGUMENT', 'Logger messages must be summary strings', { operation: 'logger' });
      if (priorities[level] < priorities[minLevel as LoggerLevel]) return;
      truncated = tagTruncated;
      let text = redact(message, Math.max(64, maxEntryBytes / 2));
      const data = includeDetails && details !== undefined ? snapshot(details) : undefined;
      let entry: LoggerEntry = { sequence: ++sequence, timestamp: Date.now(), level, tag, message: text, truncated, ...(data !== undefined ? { details: data } : {}) };
      let json = JSON.stringify(entry);
      if (sandboxUtf8Size(json) > maxEntryBytes) {
        entry = { ...entry, ...(data !== undefined ? { details: TRUNCATED } : {}), truncated: true };
        const overhead = sandboxUtf8Size(JSON.stringify({ ...entry, message: '' }));
        text = fitString(text, Math.max(0, Math.floor((maxEntryBytes - overhead) / 6)));
        entry = { ...entry, message: text };
        json = JSON.stringify(entry);
      }
      const bytes = sandboxUtf8Size(json);
      // Metadata itself is bounded, so the minimum entry quota can always fit.
      if (bytes > maxEntryBytes) throw new MizarError('RESOURCE_EXHAUSTED', 'Logger entry cannot fit its byte quota', { operation: 'logger' });
      while (buffer.length >= maxEntries || totalBytes + bytes > maxBytes) totalBytes -= buffer.shift()!.bytes;
      buffer.push({ json, bytes }); totalBytes += bytes;
      if (outputToConsole && typeof console !== 'undefined') {
        // Observers cannot break cleanup or receive mutable/raw input objects.
        try { console[level]?.(freeze(JSON.parse(json))); } catch { /* best effort */ }
      }
    }
    const logger: Logger = {
      debug: (message, details) => write('debug', message, details),
      info: (message, details) => write('info', message, details),
      warn: (message, details) => write('warn', message, details),
      error: (message, details) => write('error', message, details),
      getEntries() { active(); return freeze(buffer.map(entry => JSON.parse(entry.json) as LoggerEntry)); },
      clear() { active(); buffer.length = 0; totalBytes = 0; },
      export(format = 'json') {
        active();
        if (format !== 'json' && format !== 'text') throw new MizarError('INVALID_ARGUMENT', 'Logger export format must be json or text', { operation: 'logger' });
        if (format === 'json') return `[${buffer.map(entry => entry.json).join(',')}]`;
        return buffer.map(entry => {
          const item = JSON.parse(entry.json) as LoggerEntry;
          return `${item.timestamp} ${item.level.toUpperCase()}${item.tag ? ` [${item.tag}]` : ''} ${JSON.stringify(item.message)}${item.details !== undefined ? ` ${JSON.stringify(item.details)}` : ''}${item.truncated ? ' [truncated]' : ''}`;
        }).join('\n');
      },
      dispose() { if (closed) return; closed = true; buffer.length = 0; totalBytes = 0; owners.delete(logger); },
    };
    owners.add(logger);
    return logger;
  }
  return { create, dispose() { if (disposed) return; disposed = true; for (const owner of [...owners]) owner.dispose(); owners.clear(); } };
}
