import { cp, mkdtemp, rename, rm } from 'node:fs/promises';
import { basename, resolve } from 'node:path';

// Stage a complete fresh artifact before replacing a previous generated one.
// In particular, recursive cp alone would leave deleted resources in an .app.
export async function archiveArtifact(source, output, recursive) {
  const artifact = resolve(output, basename(source));
  const temporary = await mkdtemp(resolve(output, '.archive-'));
  const fresh = resolve(temporary, basename(source));
  const previous = resolve(temporary, 'previous');
  let backedUp = false, archived = false;
  try {
    await cp(source, fresh, { recursive });
    try { await rename(artifact, previous); backedUp = true; }
    catch (error) { if (error.code !== 'ENOENT') throw error; }
    try { await rename(fresh, artifact); archived = true; }
    catch (error) { if (backedUp) { await rename(previous, artifact); backedUp = false; } throw error; }
    return artifact;
  } finally {
    // Only this freshly created archive temporary directory is removed.
    // If an OS-level restore itself failed, preserve the previous artifact for
    // recovery rather than deleting the only remaining copy in cleanup.
    if (!backedUp || archived) await rm(temporary, { recursive: true, force: true });
  }
}
