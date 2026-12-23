// Copyright 2026 Mizar. All rights reserved.
// Reused MizarCameraView AVRecorder FD/AAC/AVC surface pipeline. The host keeps
// its existing CaptureSession lease across PhotoSession/VideoSession changes.
import { common } from '@kit.AbilityKit';
import { camera } from '@kit.CameraKit';
import { media } from '@kit.MediaKit';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { CaptureFiles, MizarCaptureError } from './MizarCapture';

export interface CameraVideo { id: string; path: string; size: number; type: string; mimeType?: string; duration: number; width: number; height: number; hasAudio: boolean }
export class MizarCameraRecording {
  id: string = util.generateRandomUUID(false); output: camera.VideoOutput | undefined;
  private recorder: media.AVRecorder | undefined; private fd: fileIo.File | undefined;
  private files: CaptureFiles; private path: string; private check: () => void; private quarantine: () => void;
  private recorderStarted: boolean = false; private outputStarted: boolean = false; private timer: number = -1;
  private work: Promise<CameraVideo> | undefined; private file: CameraVideo | undefined; private claimed: boolean = false;
  private onError: ((error: BusinessError) => void) | undefined; maxDuration: number;
  private releaseUnknown: boolean = false;
  constructor(context: common.UIAbilityContext, files: CaptureFiles, maxDuration: number, check: () => void, quarantine: () => void) {
    this.files = files; this.maxDuration = maxDuration; this.path = `${files.ownedMediaDirectory()}/mizar-camera-video-${this.id}.mp4.part`; this.check = check; this.quarantine = quarantine;
  }
  async prepare(manager: camera.CameraManager, profile: camera.VideoProfile, failure: (error: BusinessError) => void): Promise<void> {
    if (!this.files.reserveDownload(this.id, 50 * 1024 * 1024)) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Managed video quota exhausted.');
    this.fd = fileIo.openSync(this.path, fileIo.OpenMode.CREATE | fileIo.OpenMode.READ_WRITE | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW);
    this.recorder = await media.createAVRecorder(); this.check(); this.onError = failure; this.recorder.on('error', failure);
    const fps = Math.max(15, Math.min(30, profile.frameRateRange.max));
    const config: media.AVRecorderConfig = {
      audioSourceType: media.AudioSourceType.AUDIO_SOURCE_TYPE_MIC,
      videoSourceType: media.VideoSourceType.VIDEO_SOURCE_TYPE_SURFACE_YUV,
      profile: { audioBitrate: 64000, audioChannels: 1, audioCodec: media.CodecMimeType.AUDIO_AAC, audioSampleRate: 48000,
        fileFormat: media.ContainerFormatType.CFT_MPEG_4, videoBitrate: Math.max(1000000, Math.min(8000000, profile.size.width * profile.size.height * 4)),
        videoCodec: media.CodecMimeType.VIDEO_AVC, videoFrameWidth: profile.size.width, videoFrameHeight: profile.size.height, videoFrameRate: fps },
      url: `fd://${this.fd.fd}`
    };
    await this.recorder.prepare(config); this.check(); const surface = await this.recorder.getInputSurface(); this.check();
    this.output = manager.createVideoOutput(profile, surface); this.output.on('error', failure);
  }
  async start(autoFinish: () => void): Promise<void> {
    if (!this.output || !this.recorder) throw new MizarCaptureError('MEDIA_ERROR', 'Recorder pipeline is incomplete.');
    await this.output.start(); this.outputStarted = true; this.check();
    await this.recorder.start(); this.recorderStarted = true; this.check();
    this.timer = setTimeout(autoFinish, this.maxDuration * 1000);
  }
  finish(retire: () => Promise<void>, discard: boolean = false): Promise<CameraVideo> {
    if (this.work) return this.work;
    if (this.timer >= 0) clearTimeout(this.timer); this.timer = -1;
    this.work = this.finalize(retire, discard); this.work.catch((_error: Error): void => {}); return this.work;
  }
  claim(): void { this.claimed = true; }
  unsafe(): boolean { return this.releaseUnknown; }
  discardUnclaimed(): void { if (this.file && !this.claimed) { this.files.discardCaptureFile(this.id, this.path); this.file = undefined; } }
  private async finalize(retire: () => Promise<void>, discard: boolean): Promise<CameraVideo> {
    let failed: boolean = false, registered: boolean = false;
    try {
      if (this.output && this.outputStarted) { try { await this.output.stop(); this.outputStarted = false; } catch (_) { failed = true; } }
      if (this.recorder && this.recorderStarted) { try { await this.recorder.stop(); this.recorderStarted = false; } catch (_) { failed = true; } }
      try { await retire(); } catch (_) { failed = true; }
      if (this.output) { try { if (this.onError) this.output.off('error', this.onError); await this.output.release(); this.output = undefined; } catch (_) { failed = true; } }
      if (this.recorder) { try { if (this.onError) this.recorder.off('error', this.onError); await this.recorder.release(); this.recorder = undefined; } catch (_) { failed = true; } }
      if (this.fd) { try { fileIo.closeSync(this.fd); this.fd = undefined; } catch (_) { failed = true; } }
      if (failed) { this.releaseUnknown = true; this.quarantine(); throw new MizarCaptureError('MEDIA_ERROR', 'Camera recording resources could not be released.'); }
      if (discard) throw new MizarCaptureError('CANCELLED', 'Camera recording cancelled.');
      this.check(); const stat = fileIo.statSync(this.path);
      if (!stat.isFile() || !Number.isSafeInteger(stat.size) || stat.size < 1 || stat.size > 50 * 1024 * 1024) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Recorded video exceeds byte limits.');
      const metadata = await this.metadata(stat.size); this.check();
      const verified = fileIo.statSync(this.path);
      if (!verified.isFile() || verified.size !== stat.size) throw new MizarCaptureError('MEDIA_ERROR', 'Recorded video changed before registration.');
      const finalPath = this.path.slice(0, -5); fileIo.renameSync(this.path, finalPath); this.path = finalPath;
      if (!this.files.registerDownload(this.id, this.path)) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Recorded video could not be registered.');
      registered = true; this.file = { id: this.id, path: fileUri.getUriFromPath(this.path), size: stat.size, type: 'video',
        duration: metadata.duration, width: metadata.width, height: metadata.height, hasAudio: true, mimeType: metadata.mimeType };
      return this.file;
    } finally {
      // Keep reservation and file quarantined if a native resource is not known
      // released. Normal failed/cancelled outputs use the existing cleanup ledger.
      if (!registered && !failed && !this.releaseUnknown) this.files.discardCaptureFile(this.id, this.path);
    }
  }
  private async metadata(size: number): Promise<CameraVideoMetadata> {
    let extractor: media.AVMetadataExtractor | undefined, file: fileIo.File | undefined;
    try {
      extractor = await media.createAVMetadataExtractor(); this.check(); file = fileIo.openSync(this.path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW);
      extractor.fdSrc = { fd: file.fd, offset: 0, length: size }; const metadata = await extractor.fetchMetadata(); this.check();
      if (!['yes', 'true', '1'].includes(metadata.hasVideo ?? '') || !['yes', 'true', '1'].includes(metadata.hasAudio ?? '')) throw new MizarCaptureError('MEDIA_ERROR', 'Recorded file has no confirmed video and audio tracks.');
      const width = this.metric(metadata.videoWidth), height = this.metric(metadata.videoHeight), duration = this.metric(metadata.duration) / 1000;
      if (!Number.isInteger(width) || !Number.isInteger(height) || width > 8192 || height > 8192 || width * height > 24000000 || duration > this.maxDuration + 1) throw new MizarCaptureError('RESOURCE_EXHAUSTED', 'Recorded video exceeds geometry or duration limits.');
      if (metadata.mimeType !== undefined && !/^video\/[a-z0-9.+-]{1,64}$/.test(metadata.mimeType)) throw new MizarCaptureError('MEDIA_ERROR', 'Recorded video MIME is invalid.');
      return { width: width, height: height, duration: duration, mimeType: metadata.mimeType };
    } finally {
      let failed: boolean = false;
      if (extractor) { try { await extractor.release(); } catch (_) { failed = true; } }
      if (file) { try { fileIo.closeSync(file); } catch (_) { failed = true; } }
      if (failed) { this.releaseUnknown = true; this.quarantine(); throw new MizarCaptureError('MEDIA_ERROR', 'Recorded metadata resources could not be released.'); }
    }
  }
  private metric(value?: string): number { if (!value || value.length > 32 || !/^[0-9]+(?:\.[0-9]+)?$/.test(value) || !Number.isFinite(Number(value)) || Number(value) <= 0) throw new MizarCaptureError('MEDIA_ERROR', 'Recorded video contains invalid metadata.'); return Number(value); }
}
interface CameraVideoMetadata { width: number; height: number; duration: number; mimeType?: string }
