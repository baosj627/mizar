import type Taro from '@tarojs/taro';
import { MizarError, normalizeMizarError } from '../../core/src/errors.ts';
import type { DetectFacesOptions, FaceDetectionResult, DetectedFace } from '../../core/src/face-types.ts';
import type { ManagedFile } from '../../core/src/types.ts';
import { detectFacesOptions, faceDetectionResult } from '../../core/src/face.ts';
import { inspectImage, imageLayout, paintImage } from './image-codec.mjs';
import type { TaroRuntime } from './taro.ts';

// Official static image mode, not deprecated faceDetect/identity recognition.
// Only a real updateAnchors event (including []) proves detection completion.
// https://developers.weixin.qq.com/miniprogram/dev/framework/open-ability/visionkit/face.html
type VisionFactory = (options: { track: { face: { mode: 2 } } }) => Taro.VKSession;
type FaceTaro = Omit<TaroRuntime, 'createVKSession'> & { createVKSession?: VisionFactory; createOffscreenCanvas?: typeof Taro.createOffscreenCanvas };
interface FaceFiles { acquire(id: string): { file: ManagedFile; release(): void }; temporary(data: ArrayBuffer, extension: string, check: () => void): Promise<string>; discard(paths: string[]): Promise<void> }
interface FaceJob { cancelled: boolean; reject?: (error: unknown) => void; destroy?: () => void }
const jobs = new WeakMap<object, FaceJob>();
export function createTaroFaceDetector(runtime: TaroRuntime, files: FaceFiles) {
  const taro = runtime as unknown as FaceTaro; let disposed = false; const owned = new Set<FaceJob>();
  const available = () => !!taro.createVKSession && !!taro.createOffscreenCanvas && !!taro.getFileSystemManager && taro.canIUse?.('createVKSession') === true && taro.canIUse?.('createOffscreenCanvas') === true;
  async function detectFaces(input: DetectFacesOptions): Promise<FaceDetectionResult> {
    const options = detectFacesOptions(input);
    if (disposed || options.signal?.aborted) throw new MizarError('CANCELLED', 'Face detection cancelled');
    if (!available()) throw new MizarError('UNSUPPORTED', 'Static VisionKit face detection is unavailable');
    if (jobs.has(runtime)) throw new MizarError('RESOURCE_EXHAUSTED', 'The local face detector is still active');
    const lease = files.acquire(options.fileId), job: FaceJob = { cancelled: false }; jobs.set(runtime, job); owned.add(job);
    const check = () => { if (disposed || job.cancelled) throw new MizarError('CANCELLED', 'Face detection cancelled'); };
    return new Promise((resolve, reject) => {
      let settled = false; const cleanup = () => { clearTimeout(timer); options.signal?.removeEventListener('abort', cancel); };
      job.reject = failure => { if (!settled) { settled = true; cleanup(); reject(failure); } };
      const cancel = () => { job.cancelled = true; job.reject?.(new MizarError('CANCELLED', 'Face detection cancelled')); job.destroy?.(); };
      const timer = setTimeout(() => { job.cancelled = true; job.reject?.(new MizarError('TIMEOUT', 'Face detection timed out')); job.destroy?.(); }, options.timeout);
      options.signal?.addEventListener('abort', cancel, { once: true });
      const work = async () => {
        let canvas: Taro.OffscreenCanvas | undefined, session: Taro.VKSession | undefined, scratch: string | undefined;
        let listener: ((anchors: Taro.VKFaceAnchor[]) => void) | undefined, destroyed = false, releaseFailed = false;
        const destroy = () => { if (!session || destroyed) return; try { if (listener) session.off('updateAnchors', listener); session.stop(); session.destroy(); destroyed = true; } catch { releaseFailed = true; } };
        try {
          check(); const fs = taro.getFileSystemManager!();
          const size = await new Promise<number>((yes, no) => fs.getFileInfo({ filePath: lease.file.path, success: value => yes(value.size), fail: no })); check();
          if (!Number.isSafeInteger(size) || size < 1 || size > 50 * 1024 * 1024 || size !== lease.file.size) throw new MizarError('RESOURCE_EXHAUSTED', 'Face input exceeds the byte budget');
          const bytes = await new Promise<ArrayBuffer>((yes, no) => fs.readFile({ filePath: lease.file.path, success: value => typeof value.data === 'string' ? no(new MizarError('MEDIA_ERROR', 'Face input must be binary')) : yes(value.data), fail: no })); check();
          if (bytes.byteLength !== size) throw new MizarError('MEDIA_ERROR', 'Face input changed while reading');
          const parsed = inspectImage(bytes), layout = imageLayout(parsed.info, { fileId: options.fileId, maxWidth: 640, maxHeight: 640 });
          scratch = await files.temporary(new Uint8Array(parsed.stripped()).buffer, parsed.info.mimeType === 'image/png' ? 'png' : 'jpg', check); check();
          canvas = taro.createOffscreenCanvas!({ type: '2d', width: layout.width, height: layout.height }); const source = canvas.createImage();
          await new Promise<void>((yes, no) => { source.onload = () => yes(); source.onerror = () => no(new MizarError('MEDIA_ERROR', 'Face image decoding failed')); source.src = scratch!; }); check();
          if (source.width !== parsed.info.encodedWidth || source.height !== parsed.info.encodedHeight) throw new MizarError('MEDIA_ERROR', 'Face decoder returned inconsistent dimensions');
          paintImage(canvas, source, layout, 'jpeg'); const context = canvas.getContext('2d') as CanvasRenderingContext2D; const pixels = context.getImageData(0, 0, layout.width, layout.height);
          if (pixels.data.byteLength !== layout.width * layout.height * 4) throw new MizarError('MEDIA_ERROR', 'Invalid decoded RGBA');
          session = taro.createVKSession!({ track: { face: { mode: 2 } } });
          await new Promise<void>((yes, no) => session!.start(status => { if (!status) yes(); else no(new MizarError(status === 2003001 || status === 2003002 ? 'PERMISSION_DENIED' : status === 2000002 || status === 2000003 ? 'UNSUPPORTED' : 'MEDIA_ERROR', 'Static VisionKit could not start')); })); check();
          const anchors = await new Promise<Taro.VKFaceAnchor[]>((yes, no) => {
            listener = value => Array.isArray(value) ? yes(value) : no(new MizarError('MEDIA_ERROR', 'Invalid VisionKit anchors'));
            session!.on('updateAnchors', listener); job.destroy = () => { destroy(); if (destroyed) no(new MizarError('CANCELLED', 'VisionKit session destroyed')); };
            check(); session!.detectFace({ frameBuffer: pixels.data.buffer.slice(pixels.data.byteOffset, pixels.data.byteOffset + pixels.data.byteLength) as ArrayBuffer, width: layout.width, height: layout.height, sourceType: 1, scoreThreshold: .5, modelModel: 1 });
          }); check();
          const faces: DetectedFace[] = anchors.filter(anchor => anchor.type === 3).slice(0, options.maxFaces).map(anchor => {
            const face: DetectedFace = { box: { x: anchor.origin.x, y: anchor.origin.y, width: anchor.size.width, height: anchor.size.height } };
            if (Number.isFinite(anchor.confidence) && anchor.confidence >= 0 && anchor.confidence <= 1) face.confidence = anchor.confidence;
            // Official origin/size are normalized. Optional legacy point/angle
            // packets with unknown units are never guessed or exposed as poses.
            if (Array.isArray(anchor.points) && anchor.points.length <= 512 && anchor.points.every(point => Number.isFinite(point.x) && Number.isFinite(point.y) && point.x >= 0 && point.y >= 0 && point.x <= 1 && point.y <= 1)) face.points = anchor.points.map(point => ({ x: point.x, y: point.y }));
            return face;
          });
          return faceDetectionResult({ faces, image: { width: parsed.info.width, height: parsed.info.height }, coordinateSpace: 'image-normalized', backend: 'wechat-visionkit' }, options.maxFaces);
        } finally {
          job.destroy = undefined; destroy();
          try { if (canvas) canvas.width = canvas.height = 1; } catch { releaseFailed = true; }
          try { if (scratch) await files.discard([scratch]); } catch { releaseFailed = true; }
          if (releaseFailed) throw new MizarError('MEDIA_ERROR', 'VisionKit resource release failed');
          lease.release(); owned.delete(job); if (jobs.get(runtime) === job) jobs.delete(runtime);
        }
      };
      void work().then(value => { if (!settled && !job.cancelled && !disposed) { settled = true; cleanup(); resolve(value); } }, failure => job.reject?.(normalizeMizarError(failure, 'MEDIA_ERROR', 'detectFaces')));
    });
  }
  return { available, detectFaces, dispose() { disposed = true; for (const job of owned) { job.cancelled = true; job.reject?.(new MizarError('CANCELLED', 'Face runtime disposed')); job.destroy?.(); } } };
}
