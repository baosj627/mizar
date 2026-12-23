import { MizarError } from './errors.ts';
import { opaqueHash } from './opaque-hash.mjs';
import { SANDBOX_FILE_BYTES, SVGA_INPUT_BYTES, svgaInputBase64Size } from './sandbox-files.mjs';
import { validateTransferUrl } from './transfer.ts';
import type { createTransferAPI } from './transfer.ts';
import type { MizarTarget, SandboxAPI, SandboxFileInfo } from './types.ts';
import type { SvgaFilePort } from './svga.ts';

export interface SvgaSourceInput {
  url: string;
  cache: boolean;
  signal: AbortSignal;
  timeout: number;
  /** One bounded retry after a cached source fails the real decoder. */
  refresh?: boolean;
}
export interface SvgaSource {
  base64: string;
  fromCache: boolean;
  /** Persist only after the actual renderer has accepted these bytes. */
  commit(): Promise<void>;
  invalidate(): Promise<void>;
}
export interface SvgaSourceLoader { read(input: SvgaSourceInput): Promise<SvgaSource> }

const MAX_BYTES = SVGA_INPUT_BYTES;
const CACHE_BYTES = 24 * 1024 * 1024;
const CACHE_FILES = 32;
// Keep at most one active and one queued persistence candidate. Decoded
// bytes can be large; a slow sandbox must not accumulate an entire gift feed.
const MAX_PENDING_WRITES = 2;
const CACHE_PATH = /^[0-9a-f]{64}\.svga$/;

function active(signal: AbortSignal): void {
  if (signal.aborted) throw new MizarError('CANCELLED', 'SVGA source loading was cancelled');
}
function bytes(value: unknown, expectedSize?: number): { base64: string; size: number } {
  const record = value as { base64?: unknown; size?: unknown } | undefined;
  try {
    const size = svgaInputBase64Size(record?.base64);
    if (size < 6 || size > MAX_BYTES || size !== record?.size || expectedSize !== undefined && size !== expectedSize) throw Error();
    return { base64: record!.base64 as string, size };
  } catch {
    throw new MizarError('MEDIA_ERROR', 'SVGA source must contain canonical bytes of at most 8 MiB');
  }
}

/**
 * The injected sandbox has a dedicated, opaque SVGA cache namespace. App uses
 * its durable sandbox; Web uses the existing IndexedDB sandbox implementation.
 * Neither the URL nor an arbitrary filesystem path crosses the renderer port.
 */
export function createSvgaSourceLoader(options: {
  target: MizarTarget;
  sandbox: Pick<SandboxAPI, 'readFile' | 'writeFile' | 'listFiles' | 'removeFile'>;
  transfer: Pick<ReturnType<typeof createTransferAPI>, 'downloadFile' | 'releaseFiles'>;
  readManagedFile?: SvgaFilePort['readManagedFile'];
  development: boolean;
}): SvgaSourceLoader {
  // Cache writes and evictions cannot interleave within this runtime. Failed
  // storage never poisons the queue or turns a successful playback into failure.
  let cacheTail: Promise<void> = Promise.resolve();
  const pendingWrites = new Map<string, string>();
  function cacheWork(work: () => Promise<void>): Promise<void> {
    const pending = cacheTail.then(work);
    cacheTail = pending.catch(() => {});
    return pending;
  }
  async function optionalCache(signal: AbortSignal, work: () => Promise<void>): Promise<void> {
    active(signal);
    try { await cacheWork(work); } catch { /* Persistent cache is best effort. */ }
    active(signal);
  }

  return {
    async read(input) {
      if (!input || typeof input.cache !== 'boolean' || input.refresh !== undefined && typeof input.refresh !== 'boolean'
        || !Number.isInteger(input.timeout) || input.timeout < 1 || input.timeout > 600000
        || !input.signal || typeof input.signal.aborted !== 'boolean' || typeof input.signal.addEventListener !== 'function'
        || typeof input.signal.removeEventListener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Invalid SVGA source options');
      const url = validateTransferUrl(input.url, options.development === true);
      const signal = input.signal;
      const enabled = input.cache && (options.target === 'lynx' || options.target === 'web');
      const path = enabled ? `${opaqueHash(url)}.svga` : '';
      active(signal);

      const invalidate = (original?: string) => enabled ? optionalCache(signal, async () => {
        active(signal);
        if (original !== undefined) {
          // Do not erase a newer, already validated replacement from another
          // owner that happened to share this URL while the old decode failed.
          const current = await options.sandbox.readFile({ path, encoding: 'base64' });
          active(signal);
          if (current.data !== original) return;
        }
        active(signal);
        await options.sandbox.removeFile({ path });
        active(signal);
      }) : Promise.resolve();

      if (enabled && input.refresh !== true) {
        // A second instance of the same gift need not download it again
        // while its already renderer-validated bytes are being persisted.
        const pending = pendingWrites.get(path);
        if (pending !== undefined) return { base64: pending, fromCache: true, commit: async () => {}, invalidate: () => invalidate(pending) };
        try {
          active(signal);
          const cached = await options.sandbox.readFile({ path, encoding: 'base64' });
          active(signal);
          const source = bytes({ base64: cached.data, size: cached.size });
          return { base64: source.base64, fromCache: true, commit: async () => { active(signal); }, invalidate: () => invalidate(source.base64) };
        } catch { /* Missing, malformed or unavailable cache falls back to transport. */ }
        active(signal);
      }

      if (!options.readManagedFile) throw new MizarError('UNSUPPORTED', 'Owned SVGA source bytes are unavailable');
      let downloadId: string | undefined;
      let source: { base64: string; size: number };
      try {
        active(signal);
        const downloaded = await options.transfer.downloadFile({
          url, signal, timeout: input.timeout, maxBytes: MAX_BYTES,
          ...(options.development ? { allowInsecureLocalhost: true } : {}),
        });
        // Capture ownership before checking cancellation so cleanup also covers
        // a transfer that completed just as its caller stopped the animation.
        downloadId = downloaded.file.id;
        active(signal);
        if (downloaded.statusCode < 200 || downloaded.statusCode >= 300) throw new MizarError('NETWORK_ERROR', `SVGA source request failed with HTTP ${downloaded.statusCode}`);
        if (downloaded.file.size > MAX_BYTES) throw new MizarError('RESOURCE_EXHAUSTED', 'SVGA source exceeds 8 MiB');
        active(signal);
        // Keep the original bridge message for small files on existing hosts.
        const managed = await options.readManagedFile(downloaded.file.size > SANDBOX_FILE_BYTES
          ? { fileId: downloadId, maxBytes: MAX_BYTES, purpose: 'svga' } : { fileId: downloadId, maxBytes: SANDBOX_FILE_BYTES });
        active(signal);
        source = bytes(managed, downloaded.file.size);
      } finally {
        // Cleanup must run even after cancellation; only our own download ID is
        // released. createTransferAPI separately owns late cancelled receipts.
        if (downloadId) try { await options.transfer.releaseFiles({ ids: [downloadId] }); } catch { /* Preserve the actual download/decode error. */ }
      }
      active(signal);
      let commitPromise: Promise<void> | undefined;
      const commit = async () => {
        active(signal);
        if (!enabled || source.size > SANDBOX_FILE_BYTES) return;
        if (!commitPromise) {
          if (pendingWrites.has(path) || pendingWrites.size >= MAX_PENDING_WRITES) return;
          pendingWrites.set(path, source.base64);
        }
        commitPromise ??= optionalCache(signal, async () => {
          active(signal);
          const listing = await options.sandbox.listFiles();
          active(signal);
          const files: SandboxFileInfo[] = listing.files.filter(file => CACHE_PATH.test(file.path));
          if (files.some(file => file.path === path)) {
            try {
              active(signal);
              const existing = await options.sandbox.readFile({ path, encoding: 'base64' });
              active(signal);
              if (existing.size === source.size && existing.data === source.base64) return;
            } catch { /* A corrupt or interrupted entry is replaced below. */ }
            active(signal);
          }
          const others = files.filter(file => file.path !== path).sort((left, right) => left.lastModified - right.lastModified || left.path.localeCompare(right.path));
          let totalBytes = others.reduce((total, file) => total + file.size, 0);
          let totalFiles = others.length;
          for (const oldest of others) {
            if (totalFiles + 1 <= CACHE_FILES && totalBytes + source.size <= CACHE_BYTES) break;
            active(signal);
            await options.sandbox.removeFile({ path: oldest.path });
            active(signal);
            totalBytes -= oldest.size;
            totalFiles--;
          }
          active(signal);
          await options.sandbox.writeFile({ path, data: source.base64, encoding: 'base64' });
          active(signal);
        }).finally(() => { pendingWrites.delete(path); });
        await commitPromise;
        active(signal);
      };
      return { base64: source.base64, fromCache: false, commit, invalidate: () => invalidate() };
    },
  };
}
