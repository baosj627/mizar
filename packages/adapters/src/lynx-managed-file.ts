import { MizarError } from '../../core/src/errors.ts';
import { managedFileWriteId, managedFileWriteInput, managedFileWriteReceipt } from './managed-file-write.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
import type { TransformManagedFileOptions } from '../../core/src/types.ts';

export function createLynxManagedFileWriter(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>) {
  let disposed = false;
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Managed byte writer was disposed'); };
  const releaseLate = (value: unknown) => {
    const id = managedFileWriteId(value);
    // A rejected/late packet must never revoke an already accepted resource.
    if (!id || ownedFiles.has(id)) return;
    try { bridge?.invoke?.('releaseFiles', JSON.stringify({ ids: [id] }), () => undefined); } catch { /* Native runtime teardown retains cleanup obligations. */ }
  };
  const available = () => !disposed && !!caller && ['writeManagedFile', 'readFile', 'releaseFiles'].every(operation => operations.has(operation));
  return {
    available,
    async transformManagedFile(input: Required<TransformManagedFileOptions>) {
      active(); await ready; active();
      if (!caller || !operations.has('transformManagedFile') || !operations.has('releaseFiles'))
        throw new MizarError('UNSUPPORTED', 'Managed transforms and cleanup are not declared by this host');
      if (input.fileIds.some(id => !ownedFiles.has(id))) throw new MizarError('INVALID_ARGUMENT', 'Foreign or released file');
      const raw = await caller.call('invoke', ['transformManagedFile', JSON.stringify(input)], 120000, releaseLate);
      try {
        active();
        if (input.fileIds.some(id => !ownedFiles.has(id))) throw new MizarError('CANCELLED', 'Input file was released');
        const size = raw && typeof raw === 'object' ? Object.getOwnPropertyDescriptor(raw, 'size')?.value : undefined;
        if (typeof size !== 'number' || !Number.isSafeInteger(size) || size < 0 || size > input.maxBytes)
          throw new MizarError('MEDIA_ERROR', 'Invalid managed transform size');
        const file = managedFileWriteReceipt(raw, size);
        if (ownedFiles.has(file.id) || !/^[A-Za-z0-9_.:-]{1,256}$/.test(file.id))
          throw new MizarError('MEDIA_ERROR', 'Managed transform did not return a fresh resource');
        ownedFiles.add(file.id);
        return file;
      } catch (error) { releaseLate(raw); throw error; }
    },
    async writeManagedFile(input: { data: string; encoding: 'base64' }) {
      active(); const { data, encoding, size } = managedFileWriteInput(input);
      await ready; active();
      if (!caller || !operations.has('writeManagedFile') || !operations.has('releaseFiles')) throw new MizarError('UNSUPPORTED', 'Owned byte registration and cleanup are not declared by this host');
      const raw = await caller.call('invoke', ['writeManagedFile', JSON.stringify({ data, encoding })], 5000, releaseLate);
      try {
        active(); const file = managedFileWriteReceipt(raw, size);
        if (ownedFiles.has(file.id)) throw new MizarError('MEDIA_ERROR', 'Managed byte writer reused an already-owned resource id');
        ownedFiles.add(file.id); return file;
      } catch (error) { releaseLate(raw); throw error; }
    },
    dispose() { if (disposed) return; disposed = true; caller?.dispose(); },
  };
}
