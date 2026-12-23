import { MizarError } from './errors.ts';
import { sandboxFields, sandboxBase64Size, sandboxDecodeBytes } from './sandbox-files.mjs';

/** Private owned-source transport. No absolute path or URL is a public grant. */
export interface UploadSnapshotPort {
  uploadSnapshotAvailable?(): boolean;
  prepareUploadSnapshot?(wire: { requestId: string; fileId: string; maxBytes: number; timeout: number }): Promise<unknown>;
  readUploadSnapshot?(wire: { snapshotId: string; offset: number; length: number }): Promise<unknown>;
  releaseUploadSnapshot?(wire: { snapshotId: string }): Promise<unknown>;
  cancelUploadSnapshotPrepare?(wire: { requestId: string }): Promise<unknown>;
}
export interface UploadSnapshotSource {
  size: number;
  sha256: string;
  read(offset: number, length: number): Promise<ArrayBuffer>;
  /** Only the actual private unlink/source-FD ACK retires this lease. */
  close(): void | Promise<void>;
}
export const MAX_UPLOAD_SNAPSHOT_BYTES = 52428800;
let sequence = 0;
type PhysicalSnapshotLease = { port: UploadSnapshotPort; requestId: string; snapshotId?: string; release?: () => Promise<void> };
const physical = new Set<PhysicalSnapshotLease>();
const identity = (value: unknown): value is string => typeof value === 'string' && /^[A-Za-z0-9._:-]{1,256}$/.test(value);
const failure = () => new MizarError('MEDIA_ERROR', 'Owned upload snapshot or its exact cleanup did not complete');
export function uploadSnapshotAvailable(port?: UploadSnapshotPort): boolean {
  return port?.uploadSnapshotAvailable?.() === true && ['prepareUploadSnapshot', 'readUploadSnapshot', 'releaseUploadSnapshot', 'cancelUploadSnapshotPrepare'].every(name => typeof port[name as keyof UploadSnapshotPort] === 'function');
}
export function uploadSnapshotRequestId(): string { return `upload-snapshot-${++sequence}`; }
/** Logical abort does not refund a worker. A late prepared snapshot is released
 * through the captured original port, including after runtime replacement. */
export async function prepareUploadSnapshotSource(port: UploadSnapshotPort, fileId: string, timeout: number, signal: AbortSignal, requestId: string): Promise<UploadSnapshotSource> {
  if (!uploadSnapshotAvailable(port)) throw new MizarError('UNSUPPORTED', 'Disk upload snapshots are not declared by this host');
  if (physical.size >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'At most four actual disk upload snapshots may be held');
  const lease: PhysicalSnapshotLease = { port, requestId }; physical.add(lease); let snapshotId: string | undefined, transferred = false, unknown = false;
  const abort = () => { try { void Promise.resolve(port.cancelUploadSnapshotPrepare!({ requestId })).catch(() => {}); } catch { /* Native teardown also owns cancellation, never physical refund. */ } };
  signal.addEventListener('abort', abort, { once: true });
  const release = async () => {
    if (!snapshotId) throw failure();
    const raw = await port.releaseUploadSnapshot!({ snapshotId });
    const receipt = sandboxFields(raw, ['released']);
    if (Object.keys(receipt).length !== 1 || receipt.released !== true) throw failure();
    physical.delete(lease);
  };
  // Unknown retirement retains the actual original port and prepared authority,
  // not merely a numeric admission counter after its call stack has unwound.
  lease.release = release;
  try {
    if (signal.aborted) throw new MizarError('CANCELLED', 'Upload snapshot was cancelled');
    const raw = await port.prepareUploadSnapshot!({ requestId, fileId, maxBytes: MAX_UPLOAD_SNAPSHOT_BYTES, timeout });
    // A recognizable returned authority is retained before any further check.
    const field = raw && typeof raw === 'object' ? Object.getOwnPropertyDescriptor(raw, 'snapshotId') : undefined;
    if (field && 'value' in field && identity(field.value)) {
      const candidate = field.value;
      if ([...physical].some(held => held !== lease && held.port === port && held.snapshotId === candidate)) {
        // The alleged new authority may really be an already delivered source.
        // Never run invalid-result release on it or refund unknown new work.
        unknown = true; throw failure();
      }
      snapshotId = lease.snapshotId = candidate;
    }
    let value: Record<string, unknown>;
    try { value = sandboxFields(raw, ['snapshotId', 'size', 'sha256']); } catch { if (!snapshotId) unknown = true; throw failure(); }
    if (Object.keys(value).length !== 3 || !snapshotId || value.snapshotId !== snapshotId || !Number.isSafeInteger(value.size) || Number(value.size) < 0 || Number(value.size) > MAX_UPLOAD_SNAPSHOT_BYTES || typeof value.sha256 !== 'string' || !/^[0-9a-f]{64}$/.test(value.sha256)) { if (!snapshotId) unknown = true; throw failure(); }
    if (signal.aborted) throw new MizarError('CANCELLED', 'Upload snapshot was cancelled');
    const size = value.size as number, sha256 = value.sha256;
    let retired = false, closing: Promise<void> | undefined;
    const source: UploadSnapshotSource = {
      size, sha256,
      async read(offset, length) {
        if (retired) throw new MizarError('CANCELLED', 'Upload snapshot was retired');
        if (!Number.isSafeInteger(offset) || !Number.isSafeInteger(length) || offset < 0 || length < 1 || length > 65536 || offset > size - length) throw new MizarError('INVALID_ARGUMENT', 'Upload reads must remain inside a bounded snapshot');
        const raw = await port.readUploadSnapshot!({ snapshotId: snapshotId!, offset, length });
        if (retired) throw new MizarError('CANCELLED', 'Upload snapshot was retired');
        let value: Record<string, unknown>;
        try { value = sandboxFields(raw, ['offset', 'base64', 'size']); if (Object.keys(value).length !== 3 || value.offset !== offset || value.size !== length || typeof value.base64 !== 'string' || sandboxBase64Size(value.base64) !== length) throw failure(); return sandboxDecodeBytes(value.base64); }
        catch { throw failure(); }
      },
      close() { retired = true; return closing ??= release().catch(() => { unknown = true; throw failure(); }); },
    };
    transferred = true; return source;
  } catch (error) {
    if (error && typeof error === 'object' && Object.getOwnPropertyDescriptor(error, 'physicalPending')?.value === true) unknown = true;
    throw error;
  } finally {
    signal.removeEventListener('abort', abort);
    if (!transferred) {
      if (snapshotId) { try { await release(); } catch { unknown = true; } }
      // A normal typed native rejection promises its worker cleanup completed.
      // Unknown successful receipt/cleanup cannot be refunded by cancellation.
      if (!unknown) physical.delete(lease);
    }
  }
}
