import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { storageInspectionNamespace } from './storage-inspection.mjs';
import type { MizarAdapter, MizarErrorCode, ManagedFile } from './types.ts';
export type FileAccessSource = 'android-saf' | 'ios-bookmark' | 'harmony-fileshare';
export interface FileAccessGrant { id: string; scope: 'external-document'; mode: 'read'; persistent: true; source: FileAccessSource; name?: string; mimeType?: string }
export interface FileAccessAPI {
  chooseFileAccess(options?: { timeout?: number; extensions?: string[] }): Promise<{ grant: FileAccessGrant }>;
  listFileAccess(): Promise<{ grants: FileAccessGrant[] }>;
  importFileAccess(options: { grantId: string; maxBytes?: number }): Promise<ManagedFile>;
  releaseFileAccess(options: { grantId: string }): Promise<{ released: boolean; scope: 'namespace'; osPermissionRevoked: false }>;
  exportManagedFile(options: { fileId: string; suggestedName: string; mimeType: string }): Promise<{ saved: true; source: 'android-saf' | 'ios-document-picker' | 'harmony-document-picker' }>;
}
/** Private ports receive the instance namespace. External URIs never cross this boundary. */
export interface FileAccessPort {
  chooseFileAccess?(options: { namespace: string; timeout: number; extensions?: string[] }): Promise<unknown>;
  listFileAccess?(options: { namespace: string }): Promise<unknown>;
  importFileAccess?(options: { namespace: string; grantId: string; maxBytes: number }): Promise<unknown>;
  releaseFileAccess?(options: { namespace: string; grantId: string }): Promise<unknown>;
  exportManagedFile?(options: { fileId: string; suggestedName: string; mimeType: string }): Promise<unknown>;
}
export const fileAccessOperations = ['chooseFileAccess', 'listFileAccess', 'importFileAccess', 'releaseFileAccess', 'exportManagedFile'] as const;
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
function fields(value: unknown, keys: string[], code: MizarErrorCode) { try { return sandboxFields(value, keys); } catch { throw new MizarError(code, 'Document fields are invalid'); } }
function text(value: unknown, maximum: number, code: MizarErrorCode): string {
  try { if (typeof value !== 'string' || !value.trim() || /[\u0000-\u001f\u007f]/.test(value) || sandboxUtf8Size(value) > maximum) throw 0; return value; } catch { throw new MizarError(code, 'Document text is invalid'); }
}
function grantId(value: unknown, code: MizarErrorCode) { if (typeof value !== 'string' || !UUID.test(value)) throw new MizarError(code, 'A valid opaque document grant is required'); return value; }
function grant(value: unknown): FileAccessGrant {
  const raw = fields(value, ['id', 'scope', 'mode', 'persistent', 'source', 'name', 'mimeType'], 'MEDIA_ERROR');
  if (raw.scope !== 'external-document' || raw.mode !== 'read' || raw.persistent !== true || typeof raw.source !== 'string' || !['android-saf', 'ios-bookmark', 'harmony-fileshare'].includes(raw.source)) throw new MizarError('MEDIA_ERROR', 'Provider did not return a durable read-only document grant');
  return { id: grantId(raw.id, 'MEDIA_ERROR'), scope: 'external-document', mode: 'read', persistent: true, source: raw.source as FileAccessSource, ...(raw.name === undefined ? {} : { name: text(raw.name, 255, 'MEDIA_ERROR') }), ...(raw.mimeType === undefined ? {} : { mimeType: text(raw.mimeType, 255, 'MEDIA_ERROR') }) };
}
async function provider(work: () => Promise<unknown>) {
  try { return await work(); } catch (error) { const descriptor = error && typeof error === 'object' ? Object.getOwnPropertyDescriptor(error, 'code') : undefined; const code = descriptor && 'value' in descriptor && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'CANCELLED', 'TIMEOUT', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'PERMISSION_DENIED', 'STORAGE_ERROR', 'SYSTEM_ERROR'].includes(descriptor.value) ? descriptor.value as MizarErrorCode : 'MEDIA_ERROR'; throw new MizarError(code, 'The system document operation did not complete'); }
}
export function createFileAccessAPI(adapter: MizarAdapter | undefined, namespace: string, run: Runner, assertActive: () => void): FileAccessAPI {
  storageInspectionNamespace(namespace);
  const unavailable = () => new MizarError('UNSUPPORTED', 'This target has no durable system document access backend');
  return {
    async chooseFileAccess(input = {}) {
      assertActive(); const raw = fields(input, ['timeout', 'extensions'], 'INVALID_ARGUMENT'), timeout = raw.timeout === undefined ? 120000 : raw.timeout;
      if (!Number.isSafeInteger(timeout) || Number(timeout) < 1 || Number(timeout) > 600000) throw new MizarError('INVALID_ARGUMENT', 'Document picker timeout must be 1 to 600000ms');
      let extensions: string[] | undefined;
      if (raw.extensions !== undefined) {
        if (!Array.isArray(raw.extensions) || !raw.extensions.length || raw.extensions.length > 20) throw new MizarError('INVALID_ARGUMENT', 'Document extensions must contain 1 to 20 suffixes');
        extensions = [];
        for (let i = 0; i < raw.extensions.length; i++) { const descriptor = Object.getOwnPropertyDescriptor(raw.extensions, String(i)); const suffix = descriptor && 'value' in descriptor ? descriptor.value : undefined; if (typeof suffix !== 'string' || !/^[a-z0-9]{1,16}$/.test(suffix)) throw new MizarError('INVALID_ARGUMENT', 'Document extensions must be lowercase ASCII suffixes'); if (!extensions.includes(suffix)) extensions.push(suffix); }
      }
      return run('chooseFileAccess', 'MEDIA_ERROR', async () => {
        if (!adapter?.chooseFileAccess || !adapter.releaseFileAccess) throw unavailable();
        const value = await provider(() => adapter.chooseFileAccess!({ namespace, timeout: timeout as number, ...(extensions ? { extensions } : {}) }));
        try { assertActive(); const result = grant(fields(value, ['grant'], 'MEDIA_ERROR').grant); return { grant: result }; }
        catch (error) { const g = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'grant') : undefined, id = g && 'value' in g && g.value && typeof g.value === 'object' ? Object.getOwnPropertyDescriptor(g.value, 'id') : undefined; if (id && 'value' in id && typeof id.value === 'string' && UUID.test(id.value)) { try { await adapter.releaseFileAccess({ namespace, grantId: id.value }); } catch { /* Native registry retains cleanup obligations. */ } } throw error; }
      });
    },
    listFileAccess: () => run('listFileAccess', 'MEDIA_ERROR', async () => {
      if (!adapter?.listFileAccess) throw unavailable(); const value = fields(await provider(() => adapter.listFileAccess!({ namespace })), ['grants'], 'MEDIA_ERROR'); assertActive();
      if (!Array.isArray(value.grants) || value.grants.length > 64) throw new MizarError('MEDIA_ERROR', 'Document registry exceeded its bound');
      const grants: FileAccessGrant[] = [];
      for (let i = 0; i < value.grants.length; i++) { const descriptor = Object.getOwnPropertyDescriptor(value.grants, String(i)); if (!descriptor || !('value' in descriptor)) throw new MizarError('MEDIA_ERROR', 'Invalid document registry'); grants.push(grant(descriptor.value)); }
      if (new Set(grants.map(value => value.id)).size !== grants.length) throw new MizarError('MEDIA_ERROR', 'Document registry contains duplicate grants'); return { grants };
    }),
    async importFileAccess(input) {
      assertActive(); const raw = fields(input, ['grantId', 'maxBytes'], 'INVALID_ARGUMENT'), id = grantId(raw.grantId, 'INVALID_ARGUMENT'), maximum = raw.maxBytes === undefined ? 52428800 : raw.maxBytes;
      if (!Number.isSafeInteger(maximum) || Number(maximum) < 1 || Number(maximum) > 52428800) throw new MizarError('INVALID_ARGUMENT', 'Document import maxBytes must be 1 to 50MiB');
      return run('importFileAccess', 'MEDIA_ERROR', async () => {
        if (!adapter?.importFileAccess || !adapter.releaseFiles) throw unavailable(); const value = await provider(() => adapter.importFileAccess!({ namespace, grantId: id, maxBytes: maximum as number }));
        try { assertActive(); const file = fields(value, ['id', 'path', 'size', 'name', 'mimeType'], 'MEDIA_ERROR'); const size = file.size; if (!Number.isSafeInteger(size) || Number(size) < 0 || Number(size) > Number(maximum)) throw new MizarError('MEDIA_ERROR', 'Document import returned invalid byte count');
          return { id: text(file.id, 256, 'MEDIA_ERROR'), path: text(file.path, 8192, 'MEDIA_ERROR'), size: size as number, ...(file.name === undefined ? {} : { name: text(file.name, 255, 'MEDIA_ERROR') }), ...(file.mimeType === undefined ? {} : { mimeType: text(file.mimeType, 255, 'MEDIA_ERROR') }) };
        } catch (error) { const descriptor = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'id') : undefined; if (descriptor && 'value' in descriptor) { try { await adapter.releaseFiles({ ids: [text(descriptor.value, 256, 'MEDIA_ERROR')] }); } catch { /* Keep original failure. */ } } throw error; }
      });
    },
    async releaseFileAccess(input) {
      assertActive(); const id = grantId(fields(input, ['grantId'], 'INVALID_ARGUMENT').grantId, 'INVALID_ARGUMENT');
      return run('releaseFileAccess', 'MEDIA_ERROR', async () => { if (!adapter?.releaseFileAccess) throw unavailable(); const value = fields(await provider(() => adapter.releaseFileAccess!({ namespace, grantId: id })), ['released', 'scope', 'osPermissionRevoked'], 'MEDIA_ERROR'); assertActive(); if (typeof value.released !== 'boolean' || value.scope !== 'namespace' || value.osPermissionRevoked !== false) throw new MizarError('MEDIA_ERROR', 'Release may only retire this namespace record'); return { released: value.released, scope: 'namespace', osPermissionRevoked: false }; });
    },
    async exportManagedFile(input) {
      assertActive(); const raw = fields(input, ['fileId', 'suggestedName', 'mimeType'], 'INVALID_ARGUMENT'), fileId = text(raw.fileId, 256, 'INVALID_ARGUMENT'), suggestedName = text(raw.suggestedName, 255, 'INVALID_ARGUMENT'), mimeType = text(raw.mimeType, 127, 'INVALID_ARGUMENT');
      if (/[/\\]/.test(suggestedName) || suggestedName === '.' || suggestedName === '..' || !/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(mimeType)) throw new MizarError('INVALID_ARGUMENT', 'Export requires a filename and concrete MIME type');
      return run('exportManagedFile', 'MEDIA_ERROR', async () => { if (!adapter?.exportManagedFile) throw unavailable(); const value = fields(await provider(() => adapter.exportManagedFile!({ fileId, suggestedName, mimeType })), ['saved', 'source'], 'MEDIA_ERROR'); assertActive(); if (value.saved !== true || typeof value.source !== 'string' || !['android-saf', 'ios-document-picker', 'harmony-document-picker'].includes(value.source)) throw new MizarError('MEDIA_ERROR', 'The system did not confirm document saving'); return { saved: true, source: value.source as 'android-saf' | 'ios-document-picker' | 'harmony-document-picker' }; });
    },
  };
}
