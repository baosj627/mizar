import { MizarError } from '../../core/src/errors.ts';
import { fileAccessOperations } from '../../core/src/file-access.ts';
import type { FileAccessPort } from '../../core/src/file-access.ts';
import { sandboxFields, sandboxUtf8Size } from '../../core/src/sandbox-files.mjs';
import { managedFileWriteId } from './managed-file-write.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
const uuid = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
export function createLynxFileAccess(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>): FileAccessPort & { capabilities(): Record<typeof fileAccessOperations[number], boolean>; dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined, acceptedGrants = new Set<string>(), pendingPickers = new Set<string>();
  const owner = `documents-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  let sequence = 0, disposed = false;
  const detached = (operation: string, options: object) => { try { bridge?.invoke?.(operation, JSON.stringify(options), () => undefined); } catch { /* Native context teardown retains physical cleanup obligations. */ } };
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Document adapter was retired'); };
  const available = (operation: typeof fileAccessOperations[number]) => !!caller && !disposed && operations.has(operation) && (operation !== 'chooseFileAccess' || operations.has('releaseFileAccess') && operations.has('cancelFileAccess')) && (operation !== 'exportManagedFile' || operations.has('cancelFileAccess')) && (operation !== 'importFileAccess' || operations.has('releaseFiles'));
  const gate = async (operation: typeof fileAccessOperations[number]) => { await ready; active(); if (!available(operation)) throw new MizarError('UNSUPPORTED', 'The host has not declared this system document operation'); };
  const freshGrant = (value: unknown): string | undefined => {
    const g = value && typeof value === 'object' ? Object.getOwnPropertyDescriptor(value, 'grant') : undefined;
    const id = g && 'value' in g && g.value && typeof g.value === 'object' ? Object.getOwnPropertyDescriptor(g.value, 'id') : undefined;
    return id && 'value' in id && typeof id.value === 'string' && uuid.test(id.value) ? id.value : undefined;
  };
  const releaseLateGrant = (namespace: string, value: unknown) => { const id = freshGrant(value); if (id && !acceptedGrants.has(namespace + id)) detached('releaseFileAccess', { namespace, grantId: id }); };
  const releaseLateFile = (value: unknown) => { const id = managedFileWriteId(value); if (id && !ownedFiles.has(id)) detached('releaseFiles', { ids: [id] }); };
  return {
    capabilities: () => Object.fromEntries(fileAccessOperations.map(operation => [operation, available(operation)])) as Record<typeof fileAccessOperations[number], boolean>,
    async chooseFileAccess(input) {
      await gate('chooseFileAccess'); const requestId = `${owner}-${++sequence}`; pendingPickers.add(requestId);
      try {
        const raw = await caller!.call('invoke', ['chooseFileAccess', JSON.stringify({ ...input, requestId })], input.timeout + 1000, value => releaseLateGrant(input.namespace, value));
        try { active(); const id = freshGrant(raw); if (!id || acceptedGrants.has(input.namespace + id)) throw new MizarError('MEDIA_ERROR', 'System picker reused or omitted a document grant'); acceptedGrants.add(input.namespace + id); return raw; }
        catch (error) { releaseLateGrant(input.namespace, raw); throw error; }
      } catch (error) { detached('cancelFileAccess', { requestId }); throw error; }
      finally { pendingPickers.delete(requestId); }
    },
    async listFileAccess(input) { await gate('listFileAccess'); const raw = await caller!.call('invoke', ['listFileAccess', JSON.stringify(input)]); active(); const fields = sandboxFields(raw, ['grants']); if (!Array.isArray(fields.grants) || fields.grants.length > 64) throw new MizarError('MEDIA_ERROR', 'Invalid bounded document registry'); for (let i = 0; i < fields.grants.length; i++) { const descriptor = Object.getOwnPropertyDescriptor(fields.grants, String(i)); if (descriptor && 'value' in descriptor) { const id = freshGrant({ grant: descriptor.value }); if (id) acceptedGrants.add(input.namespace + id); } } return raw; },
    async releaseFileAccess(input) { await gate('releaseFileAccess'); const raw = await caller!.call('invoke', ['releaseFileAccess', JSON.stringify(input)]); active(); const fields = sandboxFields(raw, ['released', 'scope', 'osPermissionRevoked']); if (typeof fields.released !== 'boolean' || fields.scope !== 'namespace' || fields.osPermissionRevoked !== false) throw new MizarError('MEDIA_ERROR', 'Document release returned invalid scope'); acceptedGrants.delete(input.namespace + input.grantId); return raw; },
    async importFileAccess(input) {
      await gate('importFileAccess'); const raw = await caller!.call('invoke', ['importFileAccess', JSON.stringify(input)], 120000, releaseLateFile);
      try { active(); const fields = sandboxFields(raw, ['id', 'path', 'size', 'name', 'mimeType']), id = managedFileWriteId(fields); if (!id || ownedFiles.has(id) || typeof fields.path !== 'string' || !fields.path || sandboxUtf8Size(fields.path) > 8192 || /[\u0000-\u001f\u007f]/.test(fields.path) || !Number.isSafeInteger(fields.size) || Number(fields.size) < 0 || Number(fields.size) > input.maxBytes) throw new MizarError('MEDIA_ERROR', 'Document import did not return a new bounded owned file'); ownedFiles.add(id); return raw; }
      catch (error) { releaseLateFile(raw); throw error; }
    },
    async exportManagedFile(input) {
      await gate('exportManagedFile'); const requestId = `${owner}-${++sequence}`; pendingPickers.add(requestId);
      try { const raw = await caller!.call('invoke', ['exportManagedFile', JSON.stringify({ ...input, requestId, timeout: 120000 })], 121000); active(); return raw; }
      catch (error) { detached('cancelFileAccess', { requestId }); throw error; }
      finally { pendingPickers.delete(requestId); }
    },
    dispose() { if (disposed) return; disposed = true; for (const requestId of pendingPickers) detached('cancelFileAccess', { requestId }); pendingPickers.clear(); caller?.dispose(); },
  };
}
