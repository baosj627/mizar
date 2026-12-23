import { MizarError, normalizeMizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import { createCancellationController } from './cancellation.ts';
import type { CaptureOptions, MizarAdapter } from './types.ts';
import type { DetectFacesOptions, FaceDetectionResult, DetectedFace, FacePoint, FacePose } from './face-types.ts';

export function detectFacesOptions(input: DetectFacesOptions): DetectFacesOptions & { timeout: number; maxFaces: number } {
  const args = sandboxFields(input, ['fileId', 'maxFaces', 'timeout', 'signal']) as DetectFacesOptions;
  if (typeof args.fileId !== 'string' || !args.fileId || args.fileId.length > 256) throw new MizarError('INVALID_ARGUMENT', 'Face detection requires an owned fileId');
  const timeout = args.timeout ?? 30000, maxFaces = args.maxFaces ?? 8;
  if (!Number.isInteger(timeout) || timeout < 1 || timeout > 600000 || !Number.isInteger(maxFaces) || maxFaces < 1 || maxFaces > 32) throw new MizarError('INVALID_ARGUMENT', 'Invalid face detection limits');
  if (args.signal !== undefined && (!args.signal || typeof args.signal.aborted !== 'boolean' || typeof args.signal.addEventListener !== 'function' || typeof args.signal.removeEventListener !== 'function')) throw new MizarError('INVALID_ARGUMENT', 'Face signal must be an AbortSignal');
  return { fileId: args.fileId, maxFaces, timeout, ...(args.signal ? { signal: args.signal } : {}) };
}
const finite = (value: unknown): value is number => typeof value === 'number' && Number.isFinite(value);
export function faceDetectionResult(input: unknown, maximum = 8): FaceDetectionResult {
  if (!input || typeof input !== 'object') throw new MizarError('MEDIA_ERROR', 'Face backend returned no geometry');
  const value = input as FaceDetectionResult;
  if (value.coordinateSpace !== 'image-normalized' || typeof value.backend !== 'string' || !value.backend || value.backend.length > 80 || !value.image || !Number.isInteger(value.image.width) || !Number.isInteger(value.image.height) || value.image.width < 1 || value.image.height < 1 || value.image.width > 8192 || value.image.height > 8192 || value.image.width > 24000000 / value.image.height || !Array.isArray(value.faces) || value.faces.length > 32) throw new MizarError('MEDIA_ERROR', 'Face backend returned invalid geometry metadata');
  const faces = value.faces.map((face): DetectedFace => {
    const box = face?.box;
    if (!box || ![box.x, box.y, box.width, box.height].every(finite) || box.x < 0 || box.y < 0 || box.width <= 0 || box.height <= 0 || box.x + box.width > 1.000001 || box.y + box.height > 1.000001) throw new MizarError('MEDIA_ERROR', 'Face backend returned invalid bounding box');
    if (face.confidence !== undefined && (!finite(face.confidence) || face.confidence < 0 || face.confidence > 1)) throw new MizarError('MEDIA_ERROR', 'Face confidence must be real and bounded');
    let points: FacePoint[] | undefined;
    if (face.points !== undefined) {
      if (!Array.isArray(face.points) || face.points.length > 512) throw new MizarError('MEDIA_ERROR', 'Face backend returned too many landmarks');
      points = face.points.map(point => {
        if (!point || !finite(point.x) || !finite(point.y) || point.x < 0 || point.y < 0 || point.x > 1 || point.y > 1 || point.kind !== undefined && (typeof point.kind !== 'string' || !/^[a-z0-9_-]{1,40}$/.test(point.kind))) throw new MizarError('MEDIA_ERROR', 'Face backend returned invalid landmark');
        return { x: point.x, y: point.y, ...(point.kind ? { kind: point.kind } : {}) };
      });
    }
    let pose: FacePose | undefined;
    if (face.pose !== undefined) {
      if (!face.pose || !['degrees', 'normalized'].includes(face.pose.unit) || [face.pose.pitch, face.pose.yaw, face.pose.roll].some(angle => angle !== undefined && (!finite(angle) || Math.abs(angle) > (face.pose!.unit === 'normalized' ? 1 : 360)))) throw new MizarError('MEDIA_ERROR', 'Face backend returned invalid pose');
      pose = { ...face.pose };
    }
    return { box: { ...box }, ...(points ? { points } : {}), ...(pose ? { pose } : {}), ...(face.confidence === undefined ? {} : { confidence: face.confidence }) };
  });
  return { faces: faces.slice(0, maximum), image: { width: value.image.width, height: value.image.height }, coordinateSpace: 'image-normalized', backend: value.backend };
}
export function createFaceAPI(adapter: MizarAdapter | undefined) {
  let disposed = false; const cancels = new Set<() => void>(); const running = new Set<object>();
  return {
    async detectFaces(input: DetectFacesOptions): Promise<FaceDetectionResult> {
      const options = detectFacesOptions(input);
      if (disposed || options.signal?.aborted) throw new MizarError('CANCELLED', 'Face detection was cancelled');
      if (running.size) throw new MizarError('RESOURCE_EXHAUSTED', 'Face backend is still processing the previous request');
      const backend = (adapter as MizarAdapter & { detectFaces?: (options: DetectFacesOptions) => Promise<unknown> })?.detectFaces;
      if (!backend) throw new MizarError('UNSUPPORTED', 'Face geometry detection is unavailable');
      const controller = createCancellationController(), job = {}; running.add(job);
      return new Promise((resolve, reject) => {
        let settled = false;
        const cleanup = () => { clearTimeout(timer); cancels.delete(cancel); options.signal?.removeEventListener('abort', cancel); };
        const cancel = () => { if (settled) return; settled = true; cleanup(); reject(new MizarError('CANCELLED', 'Face detection was cancelled')); controller.abort(); };
        const timer = setTimeout(() => { if (!settled) { settled = true; cleanup(); reject(new MizarError('TIMEOUT', 'Face detection timed out')); controller.abort(); } }, options.timeout);
        cancels.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        Promise.resolve().then(() => { if (!settled) return backend.call(adapter, { ...options, signal: controller.signal }); }).then(value => { if (!settled && !disposed) { const result = faceDetectionResult(value, options.maxFaces); settled = true; cleanup(); resolve(result); } }, error => { if (!settled) { settled = true; cleanup(); reject(normalizeMizarError(error, 'MEDIA_ERROR', 'detectFaces')); } }).catch(error => { if (!settled) { settled = true; cleanup(); reject(normalizeMizarError(error, 'MEDIA_ERROR', 'detectFaces')); } }).finally(() => running.delete(job));
      });
    },
    dispose() { disposed = true; for (const cancel of [...cancels]) cancel(); },
  };
}
