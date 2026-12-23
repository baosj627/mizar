import { media } from '@kit.MediaKit';
import { image } from '@kit.ImageKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { DocumentFileLease } from './MizarDocumentAccess';
import { PixelFiles } from './MizarMediaContracts';

interface VideoArgs { requestId?: string; fileId?: string; timeout?: number; time?: number; maxWidth?: number; maxHeight?: number; maxInputBytes?: number; quality?: number | string }
interface VideoInfo { width: number; height: number; encodedWidth: number; encodedHeight: number; orientation: number; duration: number; size: number; mimeType: string; hasAudio: boolean }
interface VideoOutput { id: string; path: string; name: string; size: number; type: string; mimeType: string; width: number; height: number; duration?: number; compressed?: boolean }
interface VideoCancel { requested: boolean }
export class MizarVideoProcessingError extends Error { code: string; constructor(code: string) { super('Owned video processing did not complete'); this.code = code; } }
class VideoJob {
  owner: MizarVideoProcessing; files: PixelFiles; action: string; args: VideoArgs; lease: DocumentFileLease | undefined;
  input: fileIo.File | undefined; frameInput: fileIo.File | undefined; outputFile: fileIo.File | undefined;
  extractor: media.AVMetadataExtractor | undefined; generator: media.AVImageGenerator | undefined;
  transcoder: media.AVTranscoder | undefined; pixels: image.PixelMap | undefined; packer: image.ImagePacker | undefined;
  sourceIdentity: fileIo.Stat | undefined; outputIdentity: fileIo.Stat | undefined;
  outputId: string = ''; output: string = ''; reserved: boolean = false; discardStarted: boolean = false;
  cancelled: boolean = false; unknown: boolean = false; finished: boolean = false; prepared: boolean = false;
  deadline: number; timer: number = -1;
  resolve: (value: Object) => void; reject: (error: MizarVideoProcessingError) => void;
  constructor(owner: MizarVideoProcessing, files: PixelFiles, action: string, args: VideoArgs, resolve: (value: Object) => void, reject: (error: MizarVideoProcessingError) => void) { this.owner = owner; this.files = files; this.action = action; this.args = args; this.resolve = resolve; this.reject = reject; this.deadline = Date.now() + (args.timeout ?? 30000); }
}
/** Adapted from the original generic MizarVideoCompression/VideoThumbnail.
 * Each MediaKit reader has a separate exact FD; cancellation keeps ownership
 * until actual codec release, then FD close, then original-pool registration.
 */
export class MizarVideoProcessing {
  static readonly operations: string[] = ['getVideoInfo', 'getVideoThumbnail', 'compressVideo', 'cancelVideoProcessing'];
  private static physical: VideoJob | undefined = undefined;
  private files: PixelFiles; private disposed: boolean = false;
  constructor(files: PixelFiles) { this.files = files; }
  static handles(op: string): boolean { return MizarVideoProcessing.operations.includes(op); }
  static available(op: string): boolean {
    const metadata = canIUse('SystemCapability.Multimedia.Media.AVMetadataExtractor') && typeof media.createAVMetadataExtractor === 'function';
    if (op === 'getVideoInfo') return metadata;
    if (op === 'getVideoThumbnail') return metadata && canIUse('SystemCapability.Multimedia.Media.AVImageGenerator') && typeof media.createAVImageGenerator === 'function' && typeof image.createImagePacker === 'function';
    if (op === 'compressVideo') return metadata && canIUse('SystemCapability.Multimedia.Media.AVTranscoder') && typeof media.createAVTranscoder === 'function';
    return metadata;
  }
  private check(job?: VideoJob): void { if (job && Date.now() >= job.deadline) throw new MizarVideoProcessingError('TIMEOUT'); if (this.disposed || !this.files.active() || job?.cancelled) throw new MizarVideoProcessingError('CANCELLED'); }
  private error(e: Error): MizarVideoProcessingError { return e instanceof MizarVideoProcessingError ? e : new MizarVideoProcessingError('MEDIA_ERROR'); }
  private keys(value: Object, names: string[]): void { if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key: string): boolean => !names.includes(key))) throw new MizarVideoProcessingError('INVALID_ARGUMENT'); }
  private id(value?: string): string { if (typeof value !== 'string' || !/^[A-Za-z0-9_.:-]{1,256}$/.test(value)) throw new MizarVideoProcessingError('INVALID_ARGUMENT'); return value; }
  private number(value: number | undefined, fallback: number, low: number, high: number, integer: boolean = false): number { const n = value ?? fallback; if (typeof n !== 'number' || !Number.isFinite(n) || n < low || n > high || integer && !Number.isSafeInteger(n)) throw new MizarVideoProcessingError('INVALID_ARGUMENT'); return n; }
  invoke(action: string, json: string): Promise<Object> { try {
    if (typeof json !== 'string' || json.length > 4096) throw new MizarVideoProcessingError('INVALID_ARGUMENT'); const args = JSON.parse(json) as VideoArgs;
    if (action === 'cancelVideoProcessing') { this.keys(args, ['requestId']); const id = this.id(args.requestId), job = MizarVideoProcessing.physical, requested = job?.owner === this && job.args.requestId === id; if (requested && job) job.cancelled = true; const result: VideoCancel = { requested: requested }; return Promise.resolve(result); }
    this.check(); if (!MizarVideoProcessing.operations.includes(action) || !MizarVideoProcessing.available(action)) throw new MizarVideoProcessingError('UNSUPPORTED');
    const image = action === 'getVideoThumbnail', compress = action === 'compressVideo'; this.keys(args, image ? ['requestId', 'fileId', 'timeout', 'time', 'maxWidth', 'maxHeight', 'quality'] : compress ? ['requestId', 'fileId', 'timeout', 'quality', 'maxInputBytes'] : ['requestId', 'fileId', 'timeout']); this.id(args.requestId); const fileId = this.id(args.fileId); args.timeout = this.number(args.timeout, compress ? 120000 : 30000, 1, 600000, true);
    if (image) { args.time = this.number(args.time, 0, 0, 86400); args.maxWidth = this.number(args.maxWidth, 512, 1, 1024, true); args.maxHeight = this.number(args.maxHeight, 512, 1, 1024, true); if (args.quality !== undefined && typeof args.quality !== 'number') throw new MizarVideoProcessingError('INVALID_ARGUMENT'); args.quality = this.number(args.quality as number | undefined, 85, 1, 100, true); }
    const inputLimit = compress ? this.number(args.maxInputBytes, 52428800, 1, 100 * 1024 * 1024, true) : 52428800;
    if (compress && args.quality !== undefined && args.quality !== 'low' && args.quality !== 'medium') throw new MizarVideoProcessingError('INVALID_ARGUMENT');
    if (MizarVideoProcessing.physical) throw new MizarVideoProcessingError('RESOURCE_EXHAUSTED');
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarVideoProcessingError) => void): void => {
      const job = new VideoJob(this, this.files, action, args, resolve, reject); MizarVideoProcessing.physical = job;
      try { job.lease = this.files.acquireDocumentFileLease(fileId); if (!job.lease) throw new MizarVideoProcessingError('INVALID_ARGUMENT'); job.sourceIdentity = fileIo.lstatSync(job.lease.path); if (!job.sourceIdentity.isFile() || job.sourceIdentity.isSymbolicLink() || job.sourceIdentity.size < 1 || job.sourceIdentity.size > inputLimit) throw new MizarVideoProcessingError('RESOURCE_EXHAUSTED'); job.timer = setTimeout((): void => { job.cancelled = true; }, args.timeout!); void this.run(job); }
      catch (e) { this.finish(job, undefined, this.error(e as Error)); }
    });
  } catch (e) { return Promise.reject(this.error(e as Error)); } }
  private open(job: VideoJob): fileIo.File { const file = fileIo.openSync(job.lease!.path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW); const actual = fileIo.statSync(file.fd), original = job.sourceIdentity!; if (!actual.isFile() || actual.ino !== original.ino || actual.size !== original.size) { try { fileIo.closeSync(file); } catch (_) { job.unknown = true; } throw new MizarVideoProcessingError('MEDIA_ERROR'); } return file; }
  private positive(value?: string): number { if (value === undefined || !/^[0-9]+$/.test(value.trim())) throw new MizarVideoProcessingError('MEDIA_ERROR'); const n = Number(value); if (!Number.isSafeInteger(n) || n <= 0) throw new MizarVideoProcessingError('MEDIA_ERROR'); return n; }
  private async metadata(job: VideoJob, path?: string): Promise<VideoInfo> {
    this.check(job); const isOutput = path !== undefined; const input = isOutput ? fileIo.openSync(path!, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW) : this.open(job); job.input = input; const stat = fileIo.statSync(input.fd);
    job.extractor = await media.createAVMetadataExtractor(); this.check(job); job.extractor.fdSrc = { fd: input.fd, offset: 0, length: stat.size }; const meta = await job.extractor.fetchMetadata(); this.check(job);
    const w = this.positive(meta.videoWidth), h = this.positive(meta.videoHeight), duration = this.positive(meta.duration) / 1000; const rotation = meta.videoOrientation?.trim() || '0'; if (!['0', '90', '180', '270'].includes(rotation) || w > 8192 || h > 8192 || w * h > 24000000 || duration > 86400 || meta.hasVideo !== 'yes' || !meta.mimeType?.startsWith('video/')) throw new MizarVideoProcessingError('UNSUPPORTED');
    const orientation = Number(rotation), swap = orientation === 90 || orientation === 270; const result: VideoInfo = { width: swap ? h : w, height: swap ? w : h, encodedWidth: w, encodedHeight: h, orientation: orientation, duration: duration, size: stat.size, mimeType: meta.mimeType, hasAudio: meta.hasAudio === 'yes' };
    try { await job.extractor.release(); job.extractor = undefined; } catch (_) { job.unknown = true; throw new MizarVideoProcessingError('MEDIA_ERROR'); } try { fileIo.closeSync(input); job.input = undefined; } catch (_) { job.unknown = true; throw new MizarVideoProcessingError('MEDIA_ERROR'); } return result;
  }
  private reserve(job: VideoJob, image: boolean): void { job.outputId = util.generateRandomUUID(false); job.output = this.files.ownedMediaDirectory() + '/mizar-media-' + job.outputId + (image ? '.jpg' : '.mp4'); try { fileIo.lstatSync(job.output); throw new MizarVideoProcessingError('MEDIA_ERROR'); } catch (e) { if (e instanceof MizarVideoProcessingError || (e as BusinessError).code !== 13900002) throw e as Error; } if (!this.files.reserveDownload(job.outputId, image ? 4194304 : 52428800)) throw new MizarVideoProcessingError('RESOURCE_EXHAUSTED'); job.reserved = true; job.outputFile = fileIo.openSync(job.output, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.NOFOLLOW); job.outputIdentity = fileIo.statSync(job.outputFile.fd); if (!job.outputIdentity.isFile() || job.outputIdentity.size !== 0) throw new MizarVideoProcessingError('MEDIA_ERROR'); }
  private receipt(job: VideoJob, type: string, mime: string, width: number, height: number, duration?: number): VideoOutput { const stat = fileIo.lstatSync(job.output); if (!stat.isFile() || stat.isSymbolicLink() || stat.ino !== job.outputIdentity?.ino || stat.size < 1 || stat.size > (type === 'image' ? 4194304 : 52428800)) throw new MizarVideoProcessingError('MEDIA_ERROR'); const result: VideoOutput = { id: job.outputId, path: fileUri.getUriFromPath(job.output), name: job.output.substring(job.output.lastIndexOf('/') + 1), size: stat.size, type: type, mimeType: mime, width: width, height: height }; if (type === 'video') { result.duration = duration; result.compressed = true; } return result; }
  private async thumbnail(job: VideoJob, info: VideoInfo): Promise<VideoOutput> {
    const time = job.args.time!; if (time >= info.duration) throw new MizarVideoProcessingError('INVALID_ARGUMENT'); job.frameInput = this.open(job); job.generator = await media.createAVImageGenerator(); this.check(job); job.generator.fdSrc = { fd: job.frameInput.fd, offset: 0, length: job.sourceIdentity!.size };
    const ratio = Math.min(1, job.args.maxWidth! / info.width, job.args.maxHeight! / info.height); job.pixels = await job.generator.fetchFrameByTime(Math.floor(time * 1000000), media.AVImageQueryOptions.AV_IMAGE_QUERY_CLOSEST_SYNC, { width: Math.max(1, Math.floor(info.width * ratio)), height: Math.max(1, Math.floor(info.height * ratio)) }); this.check(job);
    let actual = await job.pixels.getImageInfo(); this.check(job); const shrink = Math.min(1, job.args.maxWidth! / actual.size.width, job.args.maxHeight! / actual.size.height); if (shrink < 1) { await job.pixels.scale(shrink, shrink); this.check(job); actual = await job.pixels.getImageInfo(); } if (actual.size.width < 1 || actual.size.height < 1 || actual.size.width > 1024 || actual.size.height > 1024) throw new MizarVideoProcessingError('RESOURCE_EXHAUSTED');
    job.packer = image.createImagePacker(); const bytes = await job.packer.packToData(job.pixels, { format: 'image/jpeg', quality: job.args.quality as number, bufferSize: 4194304, needsPackProperties: false, desiredDynamicRange: image.PackingDynamicRange.SDR }); this.check(job); if (bytes.byteLength < 1 || bytes.byteLength > 4194304) throw new MizarVideoProcessingError('RESOURCE_EXHAUSTED');
    this.reserve(job, true); let offset = 0; while (offset < bytes.byteLength) { this.check(job); const part = bytes.slice(offset, Math.min(bytes.byteLength, offset + 65536)), count = await fileIo.write(job.outputFile!.fd, part); if (count <= 0 || count > part.byteLength) throw new MizarVideoProcessingError('MEDIA_ERROR'); offset += count; } fileIo.fsyncSync(job.outputFile!.fd); const result = this.receipt(job, 'image', 'image/jpeg', actual.size.width, actual.size.height); return result;
  }
  private async compress(job: VideoJob, info: VideoInfo): Promise<VideoOutput> {
    if (info.duration > 600) throw new MizarVideoProcessingError('RESOURCE_EXHAUSTED'); this.reserve(job, false); job.input = this.open(job); job.transcoder = await media.createAVTranscoder(); this.check(job); job.transcoder.fdSrc = { fd: job.input.fd, offset: 0, length: job.sourceIdentity!.size }; job.transcoder.fdDst = job.outputFile!.fd;
    const low = job.args.quality === 'low', config: media.AVTranscoderConfig = { fileFormat: media.ContainerFormatType.CFT_MPEG_4, videoCodec: media.CodecMimeType.VIDEO_AVC, videoBitrate: low ? 1000000 : 2000000, audioCodec: media.CodecMimeType.AUDIO_AAC, audioBitrate: low ? 96000 : 128000 }; const encoder = job.transcoder;
    await new Promise<void>((resolve: () => void, reject: (error: MizarVideoProcessingError) => void): void => {
      let settled = false, poll = -1; const finish = (failure?: MizarVideoProcessingError): void => { if (settled) return; settled = true; if (poll >= 0) clearInterval(poll); if (failure) reject(failure); else resolve(); };
      encoder.on('complete', (): void => { finish(); }); encoder.on('error', (_error: BusinessError): void => { finish(new MizarVideoProcessingError('MEDIA_ERROR')); });
      poll = setInterval((): void => { try { this.check(job); if (fileIo.statSync(job.outputFile!.fd).size > 52428800) throw new MizarVideoProcessingError('RESOURCE_EXHAUSTED'); } catch (e) { job.cancelled = true; finish(this.error(e as Error)); } }, 100);
      encoder.prepare(config).then((): Promise<void> => { job.prepared = true; this.check(job); return encoder.start(); }).catch((e: Error): void => { finish(this.error(e)); });
    });
    this.check(job); try { await encoder.release(); job.transcoder = undefined; } catch (_) { job.unknown = true; throw new MizarVideoProcessingError('MEDIA_ERROR'); } fileIo.fsyncSync(job.outputFile!.fd); try { fileIo.closeSync(job.outputFile!); job.outputFile = undefined; } catch (_) { job.unknown = true; throw new MizarVideoProcessingError('MEDIA_ERROR'); } try { fileIo.closeSync(job.input); job.input = undefined; } catch (_) { job.unknown = true; throw new MizarVideoProcessingError('MEDIA_ERROR'); }
    const actual = await this.metadata(job, job.output); if (actual.duration > 600 || actual.mimeType !== 'video/mp4') throw new MizarVideoProcessingError('MEDIA_ERROR'); return this.receipt(job, 'video', 'video/mp4', actual.width, actual.height, actual.duration);
  }
  private async release(job: VideoJob): Promise<void> { if(job.unknown)return;try {
    if (job.transcoder) { if (job.cancelled && job.prepared) { try { await job.transcoder.cancel(); } catch (_) {} } await job.transcoder.release(); job.transcoder = undefined; }
    if (job.packer) { await job.packer.release(); job.packer = undefined; } if (job.pixels) { await job.pixels.release(); job.pixels = undefined; }
    if (job.generator) { await job.generator.release(); job.generator = undefined; } if (job.frameInput) { fileIo.closeSync(job.frameInput); job.frameInput = undefined; }
    if (job.extractor) { await job.extractor.release(); job.extractor = undefined; } if (job.input) { fileIo.closeSync(job.input); job.input = undefined; } if (job.outputFile) { fileIo.closeSync(job.outputFile); job.outputFile = undefined; }
  } catch (_) { job.unknown = true; } }
  private async run(job: VideoJob): Promise<void> { let result: Object | undefined = undefined, failure: MizarVideoProcessingError | undefined = undefined; try { const info = await this.metadata(job); result = job.action === 'getVideoInfo' ? info : job.action === 'getVideoThumbnail' ? await this.thumbnail(job, info) : await this.compress(job, info); this.check(job); } catch (e) { failure = this.error(e as Error); } finally { await this.release(job); this.finish(job, result, failure); } }
  private finish(job: VideoJob, result: Object | undefined, failure: MizarVideoProcessingError | undefined): void { if (job.finished) return; job.finished = true; if (job.timer >= 0) clearTimeout(job.timer); try { this.check(job); } catch (e) { failure = this.error(e as Error); } let clean = !job.unknown;
    if (clean && job.lease) { try { clean = this.files.releaseDocumentFileLease(job.lease.token); if (clean) job.lease = undefined; } catch (_) { clean = false; } }
    if (!clean) failure = new MizarVideoProcessingError('MEDIA_ERROR'); if (!failure && job.reserved) { try { if (this.files.registerDownload(job.outputId, job.output)) job.reserved = false; else failure = new MizarVideoProcessingError('MEDIA_ERROR'); } catch (_) { failure = new MizarVideoProcessingError('MEDIA_ERROR'); } }
    if (clean && job.reserved) { try { this.files.discardCaptureFile(job.outputId, job.output); job.discardStarted = true; if (this.files.releaseCapturedFile(job.outputId)) job.reserved = false; else clean = false; } catch (_) { clean = false; } }
    if (!clean) failure = new MizarVideoProcessingError('MEDIA_ERROR'); if (clean && MizarVideoProcessing.physical === job) MizarVideoProcessing.physical = undefined; if (failure) job.reject(failure); else if (result) job.resolve(result); else job.reject(new MizarVideoProcessingError('MEDIA_ERROR'));
  }
  dispose(): void { this.disposed = true; const job = MizarVideoProcessing.physical; if (job?.owner === this) job.cancelled = true; }
}
