import { pasteboard } from '@kit.BasicServicesKit';
import { image } from '@kit.ImageKit';
import { fileIo } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { MizarManagedFileWriter, ManagedWriteFiles } from './MizarManagedFileWriter';
import { TransferFiles } from './MizarTransfer';
import { MizarImageProcessor, ImageArgs } from './MizarImageProcessor';

interface ClipboardArgs { fileId?: string; maxBytes?: number; timeout?: number }
interface ClipboardFile { id: string; path: string; size: number }
interface ClipboardManagedImage extends ClipboardFile { name?: string; mimeType: string; type: string; width: number; height: number }
interface ClipboardTypes { types: string[]; source: string; metadataOnly: boolean }
interface ClipboardRead { image: ClipboardManagedImage | null; source: string }
interface ClipboardWritten { written: boolean; source: string }
export interface ClipboardImageFiles extends ManagedWriteFiles, TransferFiles {
  /** Retire only this helper's new intermediate/output, using the managed journal. */
  retireClipboardFile(id: string): boolean;
}
export class MizarClipboardError extends Error {
  code: string;
  constructor(code: string) { super('Clipboard image operation did not complete.'); this.code = code; }
}
class ClipboardJob {
  owner: MizarClipboardImage; deadline: number; maximum: number; timer: number = -1; terminal: boolean = false;
  raw: string = ''; normalized: string = ''; sourceId: string = ''; leased: boolean = false;
  fd: fileIo.File | undefined; pixels: image.PixelMap | undefined; packer: image.ImagePacker | undefined; decoder: image.ImageSource | undefined;
  pinned: boolean = false;
  resolve: (value: Object) => void; reject: (error: MizarClipboardError) => void;
  constructor(owner: MizarClipboardImage, maximum: number, timeout: number, resolve: (value: Object) => void, reject: (error: MizarClipboardError) => void) {
    this.owner = owner; this.maximum = maximum; this.deadline = Date.now() + timeout; this.resolve = resolve; this.reject = reject;
  }
  cancel(code: string): void { if (this.terminal) return; this.terminal = true; if (this.timer !== -1) clearTimeout(this.timer); this.timer = -1; this.reject(new MizarClipboardError(code)); }
}

/** Manual foreground paste only. No listener, background read, URL fetch, new
 * image codec, or raw external file handoff. SDK release failure retains its
 * physical work slot/owned references rather than pretending cleanup succeeded.
 */
export class MizarClipboardImage {
  static operations: string[] = ['getClipboardTypes', 'getClipboardImage', 'setClipboardImage'];
  private static jobs: Set<ClipboardJob> = new Set<ClipboardJob>();
  private files: ClipboardImageFiles; private writer: MizarManagedFileWriter; private images: MizarImageProcessor;
  private foreground: () => boolean; private readData: () => Promise<pasteboard.PasteData>; private disposed: boolean = false;
  constructor(files: ClipboardImageFiles, writer: MizarManagedFileWriter, images: MizarImageProcessor, foreground: () => boolean, readData: () => Promise<pasteboard.PasteData>) {
    this.files = files; this.writer = writer; this.images = images; this.foreground = foreground; this.readData = readData;
  }
  static handles(action: string): boolean { return MizarClipboardImage.operations.includes(action); }
  private check(job?: ClipboardJob): void {
    if (this.disposed || !this.foreground() || job?.terminal) throw new MizarClipboardError('CANCELLED');
    if (job && Date.now() >= job.deadline) throw new MizarClipboardError('TIMEOUT');
  }
  private bounded(value: number | undefined, fallback: number, maximum: number): number {
    if (value === undefined) return fallback;
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new MizarClipboardError('INVALID_ARGUMENT'); return value;
  }
  async invoke(action: string, json: string): Promise<Object> {
    this.check(); let args: ClipboardArgs;
    try { args = JSON.parse(json) as ClipboardArgs; } catch (_) { throw new MizarClipboardError('INVALID_ARGUMENT'); }
    if (!args || typeof args !== 'object' || Array.isArray(args)) throw new MizarClipboardError('INVALID_ARGUMENT');
    if (action === 'getClipboardTypes') {
      if (Object.keys(args).length !== 0) throw new MizarClipboardError('INVALID_ARGUMENT');
      const board = pasteboard.getSystemPasteboard(), types: string[] = [];
      // hasDataType is metadata-only; getData is intentionally not used here.
      if (board.hasDataType(pasteboard.MIMETYPE_TEXT_PLAIN)) types.push('text');
      if (board.hasDataType(pasteboard.MIMETYPE_TEXT_HTML)) types.push('html');
      if (board.hasDataType(pasteboard.MIMETYPE_PIXELMAP)) types.push('image');
      if (board.hasDataType(pasteboard.MIMETYPE_TEXT_URI)) types.push('uri');
      if (!types.length && await board.hasData()) types.push('other'); this.check();
      const result: ClipboardTypes = { types: types, source: 'harmony-pasteboard', metadataOnly: true }; return result;
    }
    if (!MizarClipboardImage.handles(action)) throw new MizarClipboardError('UNSUPPORTED');
    const write = action === 'setClipboardImage', allowed: string[] = write ? ['fileId'] : ['maxBytes', 'timeout'];
    if (Object.keys(args).some((key: string): boolean => !allowed.includes(key))) throw new MizarClipboardError('INVALID_ARGUMENT');
    if (write && (Object.keys(args).length !== 1 || typeof args.fileId !== 'string' || !/^[A-Za-z0-9_.:-]{1,256}$/.test(args.fileId))) throw new MizarClipboardError('INVALID_ARGUMENT');
    const maximum = this.bounded(args.maxBytes, 2097152, 2097152), timeout = this.bounded(args.timeout, 120000, 120000);
    if (MizarClipboardImage.jobs.size >= 4) throw new MizarClipboardError('RESOURCE_EXHAUSTED');
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarClipboardError) => void): void => {
      const job = new ClipboardJob(this, maximum, timeout, resolve, reject); MizarClipboardImage.jobs.add(job);
      job.timer = setTimeout((): void => job.cancel('TIMEOUT'), timeout); this.run(job, write, args.fileId ?? '');
    });
  }
  private dimensions(width: number, height: number): void {
    if (!Number.isSafeInteger(width) || !Number.isSafeInteger(height) || width < 1 || height < 1) throw new MizarClipboardError('MEDIA_ERROR');
    if (width > 8192 || height > 8192 || width * height > 24000000) throw new MizarClipboardError('RESOURCE_EXHAUSTED');
  }
  private managed(value: Object | null, source: string, maximum: number): ClipboardManagedImage {
    if (!value || typeof value !== 'object' || Array.isArray(value)) throw new MizarClipboardError('MEDIA_ERROR');
    const result = value as ClipboardManagedImage;
    if (typeof result.id !== 'string' || !/^[A-Za-z0-9_.:-]{1,256}$/.test(result.id) || result.id === source || typeof result.path !== 'string' || !result.path.length || result.path.length > 8192 || result.type !== 'image' || result.mimeType !== 'image/png' || !Number.isSafeInteger(result.size)) throw new MizarClipboardError('MEDIA_ERROR');
    this.dimensions(result.width, result.height); if (result.size < 1 || result.size > maximum) throw new MizarClipboardError('RESOURCE_EXHAUSTED'); return result;
  }
  private readOwned(job: ClipboardJob, id: string): ArrayBuffer {
    this.check(job); const path = this.files.acquireTransferFile(id); if (!path) throw new MizarClipboardError('INVALID_ARGUMENT'); job.sourceId = id; job.leased = true;
    const before = fileIo.lstatSync(path); if (!before.isFile() || !Number.isSafeInteger(before.size) || before.size < 8 || before.size > job.maximum) throw new MizarClipboardError('RESOURCE_EXHAUSTED');
    job.fd = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW); const actual = fileIo.statSync(job.fd.fd);
    if (!actual.isFile() || actual.ino !== before.ino || actual.size !== before.size) throw new MizarClipboardError('MEDIA_ERROR');
    const bytes = new Uint8Array(actual.size); let offset = 0;
    while (offset < bytes.byteLength) { this.check(job); const part = new ArrayBuffer(Math.min(65536, bytes.byteLength - offset)); const read = fileIo.readSync(job.fd.fd, part); if (!Number.isSafeInteger(read) || read < 1 || read > part.byteLength) throw new MizarClipboardError('MEDIA_ERROR'); bytes.set(new Uint8Array(part, 0, read), offset); offset += read; }
    const after = fileIo.statSync(job.fd.fd); if (after.ino !== actual.ino || after.size !== actual.size) throw new MizarClipboardError('MEDIA_ERROR');
    return bytes.buffer;
  }
  private async normalize(job: ClipboardJob, source: string): Promise<ClipboardManagedImage> {
    this.check(job); const args: ImageArgs = { requestId: util.generateRandomUUID(false), fileId: source, format: 'png', timeout: Math.max(1, job.deadline - Date.now()) };
    const value = await this.images.invoke('compressImage', args);
    // Capture the newly created id before later validation/cancellation so it
    // cannot escape cleanup; a reused caller input is never retired by us.
    if (value && typeof value === 'object' && !Array.isArray(value)) { const output = value as ClipboardFile; if (typeof output.id === 'string' && output.id !== source) job.normalized = output.id; }
    const result = this.managed(value, source, job.maximum); this.check(job); return result;
  }
  private async run(job: ClipboardJob, write: boolean, source: string): Promise<void> {
    let result: Object | undefined; let code: string = ''; let handoff: boolean = false;
    try {
      this.check(job); const board = pasteboard.getSystemPasteboard();
      if (write) {
        const normalized = await this.normalize(job, source), bytes = this.readOwned(job, normalized.id);
        if (bytes.byteLength !== normalized.size) throw new MizarClipboardError('MEDIA_ERROR');
        job.decoder = image.createImageSource(bytes); job.pixels = await job.decoder.createPixelMap(); this.check(job);
        const info = await job.pixels.getImageInfo(); this.dimensions(info.size.width, info.size.height); this.check(job);
        await board.setData(pasteboard.createData(pasteboard.MIMETYPE_PIXELMAP, job.pixels)); this.check(job);
        const value: ClipboardWritten = { written: true, source: 'harmony-pasteboard' }; result = value;
      } else if (!board.hasDataType(pasteboard.MIMETYPE_PIXELMAP)) {
        const value: ClipboardRead = { image: null, source: 'harmony-pasteboard' }; result = value;
      } else {
        const data = await this.readData(); this.check(job);
        job.pixels = data.getPrimaryPixelMap(); if (!job.pixels) throw new MizarClipboardError('SYSTEM_ERROR');
        const info = await job.pixels.getImageInfo(); this.check(job); this.dimensions(info.size.width, info.size.height);
        job.packer = image.createImagePacker(); const packed = await job.packer.packToData(job.pixels, { format: 'image/png', quality: 100, bufferSize: job.maximum }); this.check(job);
        if (!(packed instanceof ArrayBuffer) || packed.byteLength < 8) throw new MizarClipboardError('MEDIA_ERROR'); if (packed.byteLength > job.maximum) throw new MizarClipboardError('RESOURCE_EXHAUSTED');
        const input = new Uint8Array(packed); let raw: ClipboardFile;
        try { raw = await this.writer.invoke(JSON.stringify({ data: new util.Base64Helper().encodeToStringSync(input), encoding: 'base64' })) as ClipboardFile; } finally { input.fill(0); }
        if (!raw || typeof raw.id !== 'string' || !raw.id.length) throw new MizarClipboardError('MEDIA_ERROR'); job.raw = raw.id; this.check(job);
        const normalized = await this.normalize(job, job.raw); const value: ClipboardRead = { image: normalized, source: 'harmony-pasteboard' }; result = value; handoff = true;
      }
    } catch (error) { code = error instanceof MizarClipboardError ? error.code : typeof (error as MizarClipboardError).code === 'string' ? (error as MizarClipboardError).code : 'MEDIA_ERROR'; }
    // Every native resource gets one release attempt. An uncertain close/release
    // is held in this installation's bounded physical slot until process exit.
    if (job.fd) { const file = job.fd; job.fd = undefined; try { fileIo.closeSync(file); } catch (_) { job.fd = file; job.pinned = true; code = 'MEDIA_ERROR'; } }
    if (job.packer) { const packer = job.packer; job.packer = undefined; try { await packer.release(); } catch (_) { job.packer = packer; job.pinned = true; code = 'MEDIA_ERROR'; } }
    if (job.pixels) { const pixels = job.pixels; job.pixels = undefined; try { await pixels.release(); } catch (_) { job.pixels = pixels; job.pinned = true; code = 'MEDIA_ERROR'; } }
    if (job.decoder) { const decoder = job.decoder; job.decoder = undefined; try { await decoder.release(); } catch (_) { job.decoder = decoder; job.pinned = true; code = 'MEDIA_ERROR'; } }
    if (job.leased && !job.fd) { try { this.files.releaseTransferFile(job.sourceId); job.leased = false; } catch (_) { job.pinned = true; code = 'MEDIA_ERROR'; } }
    try { if (job.raw && !this.files.retireClipboardFile(job.raw)) { job.pinned = true; code = 'MEDIA_ERROR'; } } catch (_) { job.pinned = true; code = 'MEDIA_ERROR'; }
    try { this.check(job); } catch (error) { if (!code) code = (error as MizarClipboardError).code; }
    if (!handoff || code) { try { if (job.normalized && !this.files.retireClipboardFile(job.normalized)) { job.pinned = true; code = 'MEDIA_ERROR'; } } catch (_) { job.pinned = true; code = 'MEDIA_ERROR'; } }
    if (!job.pinned) MizarClipboardImage.jobs.delete(job);
    if (job.timer !== -1) clearTimeout(job.timer); job.timer = -1;
    if (job.terminal) return; job.terminal = true;
    if (code || !result) job.reject(new MizarClipboardError(code || 'MEDIA_ERROR')); else job.resolve(result);
  }
  dispose(): void { this.disposed = true; MizarClipboardImage.jobs.forEach((job: ClipboardJob): void => { if (job.owner === this) job.cancel('CANCELLED'); }); }
}
