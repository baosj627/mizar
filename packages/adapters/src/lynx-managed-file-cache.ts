import { MizarError } from '../../core/src/errors.ts';
import { managedCacheIds } from '../../core/src/managed-file-cache.ts';
import { validateResolvedManagedFile } from '../../core/src/app-directories.ts';
export function createLynxManagedFileCache(ready: Promise<void>, operations: Set<string>, owned: Set<string>, resolve: (input: { fileId: string }) => Promise<unknown>, release: (input: { ids: string[] }) => Promise<void>) {
  let disposed = false, physical = 0;
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Original managed-cache owner was retired'); };
  const available = () => !disposed && ['getAppDirectories', 'resolveManagedFile', 'releaseFiles'].every(name => operations.has(name));
  async function begin() { await ready; active(); if (!available()) throw new MizarError('UNSUPPORTED', 'Real owned metadata/release source is absent'); if (physical >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Too many cache metadata operations are pending'); physical++; }
  return {
    capabilities: () => ({ getManagedFileCacheInfo: available(), clearManagedFileCache: available() }),
    async getManagedFileCacheInfo() {
      await begin();
      try {
        const ids = [...owned]; if (ids.length > 256) throw new MizarError('RESOURCE_EXHAUSTED', 'Owned cache metadata list exceeds its bounded snapshot size');
        const same = () => { active(); if (owned.size !== ids.length || ids.some(id => !owned.has(id))) throw new MizarError('CANCELLED', 'The owned handle registry changed while metadata was queried'); };
        const files: { id: string; size: number }[] = [];
        for (const id of ids) { same(); const file = validateResolvedManagedFile(await resolve({ fileId: id }), id); same(); files.push({ id, size: file.size }); }
        same(); return { scope: 'runtime' as const, representation: 'owned-handles' as const, files, fileCount: files.length, totalBytes: files.reduce((sum, file) => sum + file.size, 0) };
      } finally { physical--; }
    },
    async clearManagedFileCache(input: { ids: string[] }) {
      const ids = managedCacheIds(input); await begin();
      try { if (ids.some(id => !owned.has(id))) throw new MizarError('INVALID_ARGUMENT', 'Managed cache release only accepts current runtime-owned IDs'); await release({ ids }); active(); if (ids.some(id => owned.has(id))) throw new MizarError('MEDIA_ERROR', 'Owned source release did not retire its handles'); return { scope: 'runtime' as const, releasedIds: [...ids], physicalDeletion: 'deferred-for-active-leases' as const }; }
      finally { physical--; }
    },
    dispose() { disposed = true; },
  };
}
