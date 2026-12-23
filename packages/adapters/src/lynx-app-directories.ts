import { MizarError } from '../../core/src/errors.ts';
import { validateAppDirectories, validateResolvedManagedFile } from '../../core/src/app-directories.ts';
import type { AppDirectoriesPort } from '../../core/src/app-directories.ts';
import { createBridgeCaller } from './shared.ts';
import type { MizarRuntimeBridge } from './shared.ts';
export function createLynxAppDirectories(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>, ownedFiles: Set<string>): AppDirectoriesPort & { capabilities(): { getAppDirectories: boolean; resolveFilePath: boolean }; dispose(): void } {
  const caller = bridge ? createBridgeCaller(bridge, 5000) : undefined; let disposed = false;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Application directory adapter was retired'); };
  const available = () => !disposed && !!caller && operations.has('getAppDirectories');
  return {
    capabilities: () => ({ getAppDirectories: available(), resolveFilePath: available() && operations.has('resolveManagedFile') }),
    async getAppDirectories(input) { await ready; active(); if (!available()) throw new MizarError('UNSUPPORTED', 'Host application directories are not declared'); const raw = await caller!.call('invoke', ['getAppDirectories', JSON.stringify(input)]); active(); return validateAppDirectories(raw); },
    async resolveManagedFile(input) {
      await ready; active(); if (!available() || !operations.has('resolveManagedFile')) throw new MizarError('UNSUPPORTED', 'Host owned-file resolution is not declared');
      if (!ownedFiles.has(input.fileId)) throw new MizarError('INVALID_ARGUMENT', 'The file belongs to another runtime or has been released');
      const raw = await caller!.call('invoke', ['resolveManagedFile', JSON.stringify(input)]); active();
      if (!ownedFiles.has(input.fileId)) throw new MizarError('CANCELLED', 'The borrowed file was released during resolution');
      return validateResolvedManagedFile(raw, input.fileId);
    },
    dispose() { if (disposed) return; disposed = true; caller?.dispose(); },
  };
}
