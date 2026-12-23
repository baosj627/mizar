// Copyright 2026 Mizar. All rights reserved.
// Adapted from MizarFaceCaptureView: serial CoreVision, bounded PixelMap and
// release quarantine. No identity matching, liveness, old paths or uploads.
import { faceDetector } from '@kit.CoreVisionKit';
import { image } from '@kit.ImageKit';
import { fileIo } from '@kit.CoreFileKit';
import { faceImageTransform } from './MizarFaceGeometry';
/** Existing face-only borrowed-file ports supplied by MizarSystem. The legacy
 * void release is not an acknowledgement of deferred physical deletion; it is
 * intentionally separate from ImageProcessor's token/cleanup-ACK contract. */
export interface FaceFiles {
  acquireTransferFile(id: string): string | undefined;
  releaseTransferFile(id: string): void;
}
export interface FaceArgs { requestId: string; fileId?: string; timeout?: number; maxFaces?: number }
interface FacePoint { x: number; y: number }
interface FaceBox { x: number; y: number; width: number; height: number }
interface DetectedFace { box: FaceBox; points: FacePoint[]; confidence?: number }
interface FaceSize { width: number; height: number }
interface FaceResult { faces: DetectedFace[]; image: FaceSize; coordinateSpace: string; backend: string }
export class MizarFaceError extends Error { code: string; constructor(code: string, message: string) { super(message); this.code = code; } }
class FaceTask {
  owner: MizarFaceDetector; args: FaceArgs; terminal: boolean = false; timer: number = -1;
  source: image.ImageSource | undefined; pixel: image.PixelMap | undefined; fd: fileIo.File | undefined;
  reject: (error: MizarFaceError) => void; resolve: (value: Object) => void;
  constructor(owner: MizarFaceDetector, args: FaceArgs, resolve: (value: Object) => void, reject: (error: MizarFaceError) => void) { this.owner = owner; this.args = args; this.resolve = resolve; this.reject = reject; }
  check(): void { if (this.terminal || this.owner.disposed) throw new MizarFaceError('CANCELLED', 'Face detection ended.'); }
  fail(code: string, message: string): void { if (this.terminal) return; this.terminal = true; if (this.timer >= 0) clearTimeout(this.timer); this.timer = -1; this.reject(new MizarFaceError(code, message)); }
}
export class MizarFaceDetector {
  disposed: boolean = false; private files: FaceFiles;
  private static current: FaceTask | undefined = undefined; private static quarantined: boolean = false;
  constructor(files: FaceFiles) { this.files = files; }
  static handles(action: string): boolean { return action === 'detectFaces' || action === 'cancelFaceDetection'; }
  static available(): boolean { return canIUse('SystemCapability.AI.Face.Detector'); }
  invoke(action: string, args: FaceArgs): Promise<Object | null> {
    if (!args || typeof args !== 'object' || Array.isArray(args) || typeof args.requestId !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(args.requestId)) return Promise.reject(new MizarFaceError('INVALID_ARGUMENT', 'Invalid face request.'));
    if (action === 'cancelFaceDetection') {
      if (Object.keys(args).some((key: string): boolean => key !== 'requestId')) return Promise.reject(new MizarFaceError('INVALID_ARGUMENT', 'Invalid face cancellation.'));
      const task = MizarFaceDetector.current; if (task?.owner === this && task.args.requestId === args.requestId) task.fail('CANCELLED', 'Face detection cancelled.'); return Promise.resolve(null);
    }
    if (Object.keys(args).some((key: string): boolean => !['requestId', 'fileId', 'maxFaces', 'timeout'].includes(key)) || typeof args.fileId !== 'string' || !args.fileId || args.fileId.length > 256 || !Number.isInteger(args.timeout) || (args.timeout as number) < 1 || (args.timeout as number) > 600000 || !Number.isInteger(args.maxFaces) || (args.maxFaces as number) < 1 || (args.maxFaces as number) > 32) return Promise.reject(new MizarFaceError('INVALID_ARGUMENT', 'Invalid face limits.'));
    if (!MizarFaceDetector.available()) return Promise.reject(new MizarFaceError('UNSUPPORTED', 'CoreVision geometry is unavailable.'));
    if (this.disposed) return Promise.reject(new MizarFaceError('CANCELLED', 'Face runtime disposed.'));
    if (MizarFaceDetector.current || MizarFaceDetector.quarantined) return Promise.reject(new MizarFaceError('RESOURCE_EXHAUSTED', 'Face detector is active or requires an app restart.'));
    const path = this.files.acquireTransferFile(args.fileId);
    if (!path) return Promise.reject(new MizarFaceError('INVALID_ARGUMENT', 'Face input is not owned by this runtime.'));
    return new Promise<Object>((resolve: (value: Object) => void, reject: (error: MizarFaceError) => void): void => {
      const task = new FaceTask(this, args, resolve, reject); MizarFaceDetector.current = task;
      task.timer = setTimeout((): void => task.fail('TIMEOUT', 'Face detection timed out.'), args.timeout as number); this.detect(task, path);
    });
  }
  private async detect(task: FaceTask, path: string): Promise<void> {
    let initialized = false, releaseFailed = false; let result: FaceResult | undefined;
    try {
      task.check(); task.fd = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY | fileIo.OpenMode.NOFOLLOW); const stat = fileIo.statSync(task.fd.fd);
      if (!stat.isFile() || stat.size < 1 || stat.size > 50 * 1024 * 1024) throw new MizarFaceError('RESOURCE_EXHAUSTED', 'Face input exceeds byte budget.');
      task.source = image.createImageSource(task.fd.fd); const size = task.source.getImageInfoSync().size;
      if (!this.pixels(size.width, size.height)) throw new MizarFaceError('RESOURCE_EXHAUSTED', 'Face input exceeds pixel budget.');
      const scale = Math.min(1, 640 / Math.max(size.width, size.height));
      task.pixel = await task.source.createPixelMap({ desiredSize: { width: Math.max(1, Math.round(size.width * scale)), height: Math.max(1, Math.round(size.height * scale)) }, editable: true }); task.check();
      let orientation = '1'; try { orientation = await task.source.getImageProperty(image.PropertyKey.ORIENTATION); } catch (_) {} task.check();
      const transform = faceImageTransform(orientation);
      if (transform.flipHorizontal) { await task.pixel.flip(true, false); task.check(); }
      const rotation = transform.rotation;
      if (rotation) { await task.pixel.rotate(rotation); task.check(); }
      initialized = true; if (!await faceDetector.init()) throw new MizarFaceError('MEDIA_ERROR', 'CoreVision could not initialize.'); task.check();
      const faces = await faceDetector.detect({ pixelMap: task.pixel }); task.check(); const actual = task.pixel.getImageInfoSync().size;
      if (!this.pixels(actual.width, actual.height) || actual.width > 640 || actual.height > 640) throw new MizarFaceError('MEDIA_ERROR', 'Invalid analysis dimensions.');
      const converted: DetectedFace[] = [];
      for (const face of faces.slice(0, task.args.maxFaces as number)) {
        const rect = face.rect;
        if (![rect.left, rect.top, rect.width, rect.height].every((value: number): boolean => Number.isFinite(value)) || rect.width <= 0 || rect.height <= 0) throw new MizarFaceError('MEDIA_ERROR', 'Invalid detected box.');
        const x = this.unit(rect.left / actual.width), y = this.unit(rect.top / actual.height), right = this.unit((rect.left + rect.width) / actual.width), bottom = this.unit((rect.top + rect.height) / actual.height);
        if (right <= x || bottom <= y) continue;
        const points: FacePoint[] = [];
        for (const point of face.points) { if (!Number.isFinite(point.x) || !Number.isFinite(point.y)) throw new MizarFaceError('MEDIA_ERROR', 'Invalid detected point.'); points.push({ x: this.unit(point.x / actual.width), y: this.unit(point.y / actual.height) }); }
        const found: DetectedFace = { box: { x: x, y: y, width: right - x, height: bottom - y }, points: points };
        if (Number.isFinite(face.probability) && face.probability >= 0 && face.probability <= 1) found.confidence = face.probability; converted.push(found);
      }
      const quarter = rotation === 90 || rotation === 270;
      result = { faces: converted, image: { width: quarter ? size.height : size.width, height: quarter ? size.width : size.height }, coordinateSpace: 'image-normalized', backend: 'corevision' };
    } catch (error) { if (!task.terminal) task.fail(error instanceof MizarFaceError ? error.code : 'MEDIA_ERROR', 'Local face geometry detection failed.'); }
    finally {
      if (initialized) { try { await faceDetector.release(); } catch (_) { releaseFailed = true; } }
      if (task.pixel) { try { await task.pixel.release(); } catch (_) { releaseFailed = true; } }
      if (task.source) { try { await task.source.release(); } catch (_) { releaseFailed = true; } }
      if (task.fd) { try { fileIo.closeSync(task.fd); } catch (_) { releaseFailed = true; } }
      if (releaseFailed) { MizarFaceDetector.quarantined = true; task.fail('MEDIA_ERROR', 'Face resources could not be released; restart the app.'); }
      else { this.files.releaseTransferFile(task.args.fileId as string); if (MizarFaceDetector.current === task) MizarFaceDetector.current = undefined; }
      if (!task.terminal && result) { task.terminal = true; if (task.timer >= 0) clearTimeout(task.timer); task.timer = -1; task.resolve(result); }
    }
  }
  private unit(value: number): number { return Math.max(0, Math.min(1, value)); }
  private pixels(width: number, height: number): boolean { return Number.isInteger(width) && Number.isInteger(height) && width > 0 && height > 0 && width <= 8192 && height <= 8192 && width * height <= 24000000; }
  dispose(): void { this.disposed = true; const task = MizarFaceDetector.current; if (task?.owner === this) task.fail('CANCELLED', 'Face runtime disposed.'); }
}
