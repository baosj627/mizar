import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { TransferFiles } from './MizarTransfer';
import * as nativeFile from 'libmizar_file.so';

interface HashArgs { fileId: string }
interface HashReceipt { sha256: string; crc32: string; size: number }
export class FileHashError extends Error {
  code: string;
  constructor(code: string) { super('Managed file digest failed.'); this.code = code; }
}

let running = 0;

// The existing checkpoint copy loop owns every fd, deadline and failure.
// Choose an engine once, before the first chunk; never accept a partial hash.
export class CheckpointPrefix {
  private state: ArrayBuffer = new ArrayBuffer(128);
  private output: ArrayBuffer = new ArrayBuffer(36);
  private fallback: cryptoFramework.Md | undefined = undefined;
  constructor() {
    if (!nativeFile.prefix(this.state, this.output, -1)) this.fallback = cryptoFramework.createMd('SHA256');
  }
  updateSync(part: cryptoFramework.DataBlob): void {
    if (this.fallback) { this.fallback.updateSync(part); return; }
    if (part.data.byteOffset !== 0 || part.data.byteLength < 1 ||
        !nativeFile.prefix(this.state, part.data.buffer as ArrayBuffer, part.data.byteLength)) throw new FileHashError('MEDIA_ERROR');
  }
  digestSync(): cryptoFramework.DataBlob {
    if (this.fallback) return this.fallback.digestSync();
    if (!nativeFile.prefix(this.state, this.output, 0)) throw new FileHashError('MEDIA_ERROR');
    return { data: new Uint8Array(this.output, 0, 32) };
  }
}

interface TransformArgs { fileIds: string[]; operation: string; maxBytes: number }
interface TransformResult { id: string; path: string; size: number }
export async function transformManaged(files: TransferFiles, directory: string, json: string,
  active: () => boolean): Promise<TransformResult> {
  let args: TransformArgs;
  try {
    if (typeof json !== 'string' || json.length > 16384) throw new Error();
    args = JSON.parse(json) as TransformArgs;
    if (!args || Object.keys(args).length !== 3 || !Array.isArray(args.fileIds) ||
        args.fileIds.length < 1 || args.fileIds.length > 32 ||
        !['merge', 'gzip', 'gunzip'].includes(args.operation) || args.operation !== 'merge' && args.fileIds.length !== 1 ||
        !Number.isSafeInteger(args.maxBytes) || args.maxBytes < 1 || args.maxBytes > 134217728) throw new Error();
  } catch (_) { throw new FileHashError('INVALID_ARGUMENT'); }
  if (!active()) throw new FileHashError('CANCELLED');
  if (running >= 2) throw new FileHashError('RESOURCE_EXHAUSTED');
  const id = util.generateRandomUUID(false).toLowerCase();
  const path = directory + '/mizar-transfer-' + id + (args.operation === 'gzip' ? '.gz' : '.bin');
  let reserved = false;
  const paths: string[] = [];
  running++;
  try {
    for (const key of args.fileIds) {
      if (typeof key !== 'string' || !key.length || key.length > 256) throw new FileHashError('INVALID_ARGUMENT');
      const source = files.acquireTransferFile(key);
      if (!source) throw new FileHashError('INVALID_ARGUMENT');
      paths.push(source);
    }
    if (!files.reserveDownload(id, args.maxBytes)) throw new FileHashError('RESOURCE_EXHAUSTED');
    reserved = true;
    const size = await nativeFile.transform(['merge', 'gzip', 'gunzip'].indexOf(args.operation), paths, path, args.maxBytes);
    if (!active()) throw new FileHashError('CANCELLED');
    if (size === -2) throw new FileHashError('RESOURCE_EXHAUSTED');
    if (size === undefined || size < 0 || size > args.maxBytes || !Number.isSafeInteger(size)) throw new FileHashError('MEDIA_ERROR');
    const result: TransformResult = { id: id, path: fileUri.getUriFromPath(path), size: size };
    if (!files.registerDownload(id, path)) throw new FileHashError('MEDIA_ERROR');
    reserved = false;
    return result;
  } finally {
    try { if (reserved) files.discardCaptureFile(id, path); }
    finally {
      for (let i = 0; i < paths.length; i++) files.releaseTransferFile(args.fileIds[i]);
      running--;
    }
  }
}

function parseId(json: string): string {
  try {
    if (typeof json === 'string' && json.length <= 4096) {
      const args = JSON.parse(json) as HashArgs;
      if (args && typeof args === 'object' && !Array.isArray(args) && Object.keys(args).length === 1 &&
          typeof args.fileId === 'string' && args.fileId.length > 0 && args.fileId.length <= 256) return args.fileId;
    }
  } catch (_) {}
  throw new FileHashError('INVALID_ARGUMENT');
}

export async function hashManaged(files: TransferFiles, json: string, active: () => boolean): Promise<HashReceipt> {
  const id = parseId(json);
  if (!active()) throw new FileHashError('CANCELLED');
  if (running >= 2) throw new FileHashError('RESOURCE_EXHAUSTED');
  const path = files.acquireTransferFile(id);
  if (!path) throw new FileHashError('INVALID_ARGUMENT');
  running++;
  try {
    const initial = await fileIo.lstat(path);
    if (!initial.isFile() || initial.isSymbolicLink()) throw new FileHashError('INVALID_ARGUMENT');
    if (!Number.isSafeInteger(initial.size) || initial.size < 0 || initial.size > 268435456) throw new FileHashError('RESOURCE_EXHAUSTED');
    if (!active()) throw new FileHashError('CANCELLED');
    const file = await fileIo.open(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
    let receipt: HashReceipt;
    try {
      const opened = await fileIo.stat(file.fd);
      if (!opened.isFile() || opened.ino !== initial.ino || opened.size !== initial.size) throw new FileHashError('MEDIA_ERROR');
      if (!active()) throw new FileHashError('CANCELLED');
      const digest = await nativeFile.hash(file.fd, opened.size);
      if (!digest || !/^[0-9a-f]{72}$/.test(digest)) throw new FileHashError('MEDIA_ERROR');
      const after = await fileIo.lstat(path);
      if (!after.isFile() || after.ino !== opened.ino || after.size !== opened.size) throw new FileHashError('MEDIA_ERROR');
      receipt = { sha256: digest.slice(0, 64), crc32: digest.slice(64), size: opened.size };
    } finally {
      // The worker borrows only the open descriptor, not the path or JS id.
      // Never retire the file owner while a native read is outstanding.
      await fileIo.close(file);
    }
    if (!active()) throw new FileHashError('CANCELLED');
    return receipt;
  } catch (error) {
    if (error instanceof FileHashError) throw error;
    throw new FileHashError('MEDIA_ERROR');
  } finally {
    running--;
    files.releaseTransferFile(id);
  }
}
