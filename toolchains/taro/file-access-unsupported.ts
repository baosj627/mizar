// Taro-only current native protocol has no actual provider.
// Exact facade, input validation and owner retirement; no OS calls/permissions.
import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields, sandboxUtf8Size } from '../../packages/core/src/sandbox-files.mjs';
import { storageInspectionNamespace } from '../../packages/core/src/storage-inspection.mjs';
import type { MizarAdapter, MizarErrorCode, ManagedFile } from '../../packages/core/src/types.ts';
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
export function createFileAccessAPI(_adapter:MizarAdapter|undefined,namespace:string,run:Runner,assertActive:()=>void):FileAccessAPI{
  storageInspectionNamespace(namespace);const unavailable=()=>{assertActive();throw new MizarError('UNSUPPORTED','This target has no durable native document grant provider');};
  return {async chooseFileAccess(input={}){assertActive();const raw=fields(input,['timeout','extensions'],'INVALID_ARGUMENT'),timeout=raw.timeout===undefined?120000:raw.timeout;if(!Number.isSafeInteger(timeout)||Number(timeout)<1||Number(timeout)>600000)throw new MizarError('INVALID_ARGUMENT','Invalid document picker timeout');
      if(raw.extensions!==undefined){if(!Array.isArray(raw.extensions)||raw.extensions.length<1||raw.extensions.length>20)throw new MizarError('INVALID_ARGUMENT','Invalid document suffixes');for(let index=0;index<raw.extensions.length;index++){const descriptor=Object.getOwnPropertyDescriptor(raw.extensions,String(index));if(!descriptor||!('value'in descriptor)||typeof descriptor.value!=='string'||!/^[a-z0-9]{1,16}$/.test(descriptor.value))throw new MizarError('INVALID_ARGUMENT','Invalid document suffix');}}
      return run('chooseFileAccess','MEDIA_ERROR',unavailable);},
    listFileAccess:()=>run('listFileAccess','MEDIA_ERROR',unavailable),
    async importFileAccess(input){assertActive();const raw=fields(input,['grantId','maxBytes'],'INVALID_ARGUMENT');grantId(raw.grantId,'INVALID_ARGUMENT');const maximum=raw.maxBytes===undefined?52428800:raw.maxBytes;if(!Number.isSafeInteger(maximum)||Number(maximum)<1||Number(maximum)>52428800)throw new MizarError('INVALID_ARGUMENT','Invalid document import byte limit');return run('importFileAccess','MEDIA_ERROR',unavailable);},
    async releaseFileAccess(input){assertActive();grantId(fields(input,['grantId'],'INVALID_ARGUMENT').grantId,'INVALID_ARGUMENT');return run('releaseFileAccess','MEDIA_ERROR',unavailable);},
    async exportManagedFile(input){assertActive();const raw=fields(input,['fileId','suggestedName','mimeType'],'INVALID_ARGUMENT');text(raw.fileId,256,'INVALID_ARGUMENT');const name=text(raw.suggestedName,255,'INVALID_ARGUMENT'),mime=text(raw.mimeType,127,'INVALID_ARGUMENT');if(/[\/\\]/.test(name)||name==='.'||name==='..'||!/^[a-zA-Z0-9!#$&^_.+-]+\/[a-zA-Z0-9!#$&^_.+-]+$/.test(mime))throw new MizarError('INVALID_ARGUMENT','Export requires a filename and concrete MIME type');return run('exportManagedFile','MEDIA_ERROR',unavailable);}};
}

