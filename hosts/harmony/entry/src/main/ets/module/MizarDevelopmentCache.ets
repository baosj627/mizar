import { common } from '@kit.AbilityKit';
import { fileIo } from '@kit.CoreFileKit';
import { cryptoFramework } from '@kit.CryptoArchitectureKit';
import { util } from '@kit.ArkTS';
import BuildProfile from 'BuildProfile';

export const MIZAR_DEVELOPMENT_CACHE_URL: string = 'mizar-development-cache.lynx.bundle';
export const MIZAR_DEVELOPMENT_BUNDLE_LIMIT: number = 64 * 1024 * 1024;
const MAGIC: string = 'MIZAR-DEVCACHE1\n';
const HEADER_BYTES: number = 80;

function digest(bytes: ArrayBuffer): string {
  const md = cryptoFramework.createMd('SHA256');
  md.updateSync({ data: new Uint8Array(bytes) });
  let hex = '';
  for (const value of md.digestSync().data) hex += value.toString(16).padStart(2, '0');
  return hex;
}

/** Private Debug storage, separate from OTA state and user data. A downloaded
 * candidate becomes durable current only after the host confirms its first
 * visible, ready page. Crashes, interrupted downloads and failed boots cannot
 * replace the last good package. The checksum and payload move atomically. */
export class MizarDevelopmentCache {
  private root: string = '';
  private candidateURL: string = '';
  private quarantine: fileIo.File | undefined = undefined;

  attach(context: common.UIAbilityContext): void {
    if (!BuildProfile.DEBUG || this.root.length > 0) return;
    this.root = `${context.filesDir}/mizar-development`;
  }

  // Metadata only; a positive result does not authorize using the contents.
  hasCandidate(): boolean {
    if (!BuildProfile.DEBUG || !this.directory(false)) return false;
    try {
      const info = fileIo.lstatSync(`${this.root}/current.bundle`);
      return info.isFile() && !info.isSymbolicLink() && Number.isSafeInteger(info.size) &&
        info.size > HEADER_BYTES && info.size <= HEADER_BYTES + MIZAR_DEVELOPMENT_BUNDLE_LIMIT;
    } catch (_) { return false; }
  }

  read(): ArrayBuffer | undefined {
    if (!BuildProfile.DEBUG || !this.directory(false)) return undefined;
    return this.decode(`${this.root}/current.bundle`);
  }

  stage(url: string, binary: ArrayBuffer): void {
    this.candidateURL = '';
    if (!BuildProfile.DEBUG || this.quarantine || binary.byteLength < 1 || binary.byteLength > MIZAR_DEVELOPMENT_BUNDLE_LIMIT || !this.directory(true)) return;
    try {
      const header = new util.TextEncoder().encodeInto(MAGIC + digest(binary));
      if (header.byteLength !== HEADER_BYTES) return;
      this.writeAtomically(`${this.root}/candidate.bundle`, header.buffer as ArrayBuffer, binary);
      this.candidateURL = url;
    } catch (_) { /* A cache failure must not discard a working live page. */ }
  }

  confirm(url: string): void {
    if (!BuildProfile.DEBUG || this.quarantine || this.candidateURL !== url || !this.directory(false)) return;
    try {
      if (this.decode(`${this.root}/candidate.bundle`) === undefined) return;
      fileIo.renameSync(`${this.root}/candidate.bundle`, `${this.root}/current.bundle`);
    } catch (_) { /* Keep the previous committed file on failed promotion. */ }
    finally { this.candidateURL = ''; }
  }

  discard(): void { this.candidateURL = ''; }

  private directory(create: boolean): boolean {
    if (!BuildProfile.DEBUG || this.root.length === 0 || this.quarantine) return false;
    try {
      if (!fileIo.accessSync(this.root)) {
        if (!create) return false;
        fileIo.mkdirSync(this.root);
      }
      const info = fileIo.lstatSync(this.root);
      return info.isDirectory() && !info.isSymbolicLink();
    } catch (_) { return false; }
  }

  private decode(path: string): ArrayBuffer | undefined {
    let file: fileIo.File | undefined = undefined;
    try {
      const before = fileIo.lstatSync(path);
      if (!before.isFile() || before.isSymbolicLink() || !Number.isSafeInteger(before.size) || before.size <= HEADER_BYTES || before.size > HEADER_BYTES + MIZAR_DEVELOPMENT_BUNDLE_LIMIT) return undefined;
      file = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
      const opened = fileIo.statSync(file.fd);
      if (!opened.isFile() || opened.ino !== before.ino || opened.size !== before.size) return undefined;
      const headerBytes = this.readBytes(file, HEADER_BYTES, 0);
      const binary = this.readBytes(file, opened.size - HEADER_BYTES, HEADER_BYTES);
      if (headerBytes === undefined || binary === undefined) return undefined;
      const after = fileIo.statSync(file.fd);
      if (after.ino !== opened.ino || after.size !== opened.size) return undefined;
      const header = util.TextDecoder.create('utf-8').decodeToString(new Uint8Array(headerBytes));
      return header === MAGIC + digest(binary) ? binary : undefined;
    } catch (_) { return undefined; }
    finally {
      if (file !== undefined) {
        try { fileIo.closeSync(file); } catch (_) { this.quarantine = file; return undefined; }
      }
    }
  }

  private readBytes(file: fileIo.File, size: number, start: number): ArrayBuffer | undefined {
    const bytes = new Uint8Array(size);
    const chunk = new ArrayBuffer(Math.min(65536, size));
    let offset = 0;
    while (offset < size) {
      const limit = Math.min(chunk.byteLength, size - offset);
      const length = fileIo.readSync(file.fd, chunk, { offset: start + offset, length: limit });
      if (!Number.isSafeInteger(length) || length < 1 || length > limit) return undefined;
      bytes.set(new Uint8Array(chunk, 0, length), offset); offset += length;
    }
    return bytes.buffer;
  }

  private writeAtomically(path: string, header: ArrayBuffer, binary: ArrayBuffer): void {
    const temp = `${this.root}/write-${util.generateRandomUUID(true)}.tmp`;
    const file = fileIo.openSync(temp, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.NOFOLLOW);
    let closed = false;
    try {
      let position = 0;
      for (const bytes of [header, binary]) {
        let offset = 0;
        while (offset < bytes.byteLength) {
          const chunk = bytes.slice(offset, Math.min(bytes.byteLength, offset + 65536));
          const written = fileIo.writeSync(file.fd, chunk, { offset: position });
          if (!Number.isSafeInteger(written) || written < 1 || written > chunk.byteLength) throw new Error('Cache write incomplete.');
          offset += written; position += written;
        }
      }
      fileIo.fsyncSync(file.fd);
      fileIo.closeSync(file); closed = true;
      if (!this.directory(false)) throw new Error('Cache directory unavailable.');
      fileIo.renameSync(temp, path);
    } finally {
      if (!closed) {
        try { fileIo.closeSync(file); closed = true; } catch (_) { this.quarantine = file; }
      }
      if (closed) { try { if (fileIo.accessSync(temp)) fileIo.unlinkSync(temp); } catch (_) {} }
    }
  }
}
