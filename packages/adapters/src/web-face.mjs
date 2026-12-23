// MediaPipe Tasks/BlazeFace (Apache-2.0), lazy local assets. No CDN, upload,
// identity matching, recognition template or persistence of face geometry.
import { inspectImage } from './image-codec.mjs';
const error = (code, message) => Object.assign(new Error(message), { code });
export function createWebFaceRuntime(browser, resources, options = {}) {
  const jobs = new Map(); let disposed = false, tail = Promise.resolve();
  const supported = typeof browser?.createImageBitmap === 'function' && !!browser?.document?.createElement;
  const asset = (input, fallback) => {
    const url = new URL(input || fallback, browser.document?.baseURI || browser.location?.href || 'http://localhost/');
    if (browser.location?.origin && url.origin !== browser.location.origin) throw error('INVALID_ARGUMENT', 'Face assets must use the same origin');
    return url.href;
  };
  const check = job => { if (job.cancelled || disposed) throw error('CANCELLED', 'Face detection was cancelled'); };
  const normalize = value => value?.code ? value : error('MEDIA_ERROR', 'Local face geometry detection failed');
  const point = value => typeof value === 'number' && Number.isFinite(value) ? Math.max(0, Math.min(1, value)) : undefined;
  async function detect(payload) {
    if (!payload || typeof payload !== 'object' || Object.keys(payload).some(key => !['requestId', 'fileId', 'maxFaces', 'timeout'].includes(key)) || typeof payload.requestId !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(payload.requestId) || typeof payload.fileId !== 'string' || !payload.fileId || !Number.isInteger(payload.timeout) || payload.timeout < 1 || payload.timeout > 600000 || !Number.isInteger(payload.maxFaces) || payload.maxFaces < 1 || payload.maxFaces > 32) throw error('INVALID_ARGUMENT', 'Invalid face geometry arguments');
    if (!supported) throw error('UNSUPPORTED', 'Local browser face decoding is unavailable');
    if (disposed) throw error('CANCELLED', 'Face runtime disposed');
    if (jobs.size) throw error('RESOURCE_EXHAUSTED', 'A local face detector is already active');
    const job = { cancelled: false }; jobs.set(payload.requestId, job);
    let lease;
    try { lease = resources.acquire(payload.fileId); }
    catch (failure) { jobs.delete(payload.requestId); throw failure; }
    if (!lease?.file || lease.file.size < 1 || lease.file.size > 50 * 1024 * 1024) { lease?.release(); jobs.delete(payload.requestId); throw error('RESOURCE_EXHAUSTED', 'Face input exceeds 50 MiB'); }
    let timer, settled = false;
    const result = new Promise((resolve, reject) => {
      job.reject = reason => { if (settled) return; settled = true; clearTimeout(timer); reject(reason); };
      timer = setTimeout(() => { job.cancelled = true; job.reject(error('TIMEOUT', 'Face detection timed out')); }, payload.timeout);
      const work = async () => {
        let bitmap, detector, canvas;
        try {
          check(job);
          const bytes = await lease.file.arrayBuffer(); check(job);
          if (bytes.byteLength !== lease.file.size) throw error('MEDIA_ERROR', 'Face input changed while reading');
          const declared = inspectImage(bytes).info;
          bitmap = await browser.createImageBitmap(lease.file, { imageOrientation: 'from-image' }); check(job);
          const width = bitmap.width, height = bitmap.height;
          if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1 || width > 8192 || height > 8192 || width > 24000000 / height) throw error('RESOURCE_EXHAUSTED', 'Face input exceeds pixel budget');
          if (width !== declared.width || height !== declared.height) throw error('MEDIA_ERROR', 'Face decoder did not honor the real image orientation');
          const scale = Math.min(1, 640 / Math.max(width, height));
          canvas = browser.document.createElement('canvas'); canvas.width = Math.max(1, Math.round(width * scale)); canvas.height = Math.max(1, Math.round(height * scale));
          const ctx = canvas.getContext('2d'); if (!ctx) throw error('UNSUPPORTED', 'Face image decoding is unavailable'); ctx.drawImage(bitmap, 0, 0, canvas.width, canvas.height);
          const moduleURL = asset(options.faceModuleURL, './plugins/mizar-face/vision_bundle.js');
          // The SDK is packaged as a separate local ESM asset. Let the browser
          // load this validated URL instead of creating an empty bundler context.
          const module = options.loadFaceModule ? await options.loadFaceModule(moduleURL) : await import(/* webpackIgnore: true */ moduleURL); check(job);
          const wasm = await module.FilesetResolver.forVisionTasks(asset(options.faceWasmURL, './plugins/mizar-face/wasm')); check(job);
          detector = await module.FaceDetector.createFromOptions(wasm, { baseOptions: { modelAssetPath: asset(options.faceModelURL, './plugins/mizar-face/blaze_face_short_range.tflite'), delegate: 'CPU' }, runningMode: 'IMAGE', minDetectionConfidence: .5 }); check(job);
          const actual = detector.detect(canvas); check(job);
          if (!actual || !Array.isArray(actual.detections)) throw error('MEDIA_ERROR', 'Face model returned invalid geometry');
          const names = ['right_eye', 'left_eye', 'nose_tip', 'mouth_center', 'right_ear', 'left_ear'];
          const faces = actual.detections.slice(0, payload.maxFaces).map(face => {
            const box = face.boundingBox;
            if (!box || ![box.originX, box.originY, box.width, box.height].every(Number.isFinite) || box.width <= 0 || box.height <= 0) throw error('MEDIA_ERROR', 'Face model returned invalid box');
            const x = point(box.originX / canvas.width), y = point(box.originY / canvas.height), right = point((box.originX + box.width) / canvas.width), bottom = point((box.originY + box.height) / canvas.height);
            const result = { box: { x, y, width: right - x, height: bottom - y } };
            const confidence = face.categories?.[0]?.score;
            if (Number.isFinite(confidence) && confidence >= 0 && confidence <= 1) result.confidence = confidence;
            if (Array.isArray(face.keypoints)) result.points = face.keypoints.slice(0, 6).map((keypoint, index) => {
              const x = point(keypoint.x), y = point(keypoint.y);
              if (x === undefined || y === undefined) throw error('MEDIA_ERROR', 'Face model returned invalid landmark');
              return { x, y, kind: names[index] };
            });
            return result;
          }).filter(face => face.box.width > 0 && face.box.height > 0);
          return { faces, image: { width, height }, coordinateSpace: 'image-normalized', backend: 'mediapipe-blazeface' };
        } finally {
          let cleanupFailure;
          try { await detector?.close(); } catch (failure) { cleanupFailure = failure; }
          try { await bitmap?.close?.(); } catch (failure) { cleanupFailure ??= failure; }
          try { if (canvas) canvas.width = canvas.height = 0; } catch (failure) { cleanupFailure ??= failure; }
          // A failed native/WASM release is not a physical acknowledgement.
          // Keep the slot and input pin quarantined; another request cannot
          // create a second decoder over resources whose release is unknown.
          if (cleanupFailure) { job.quarantined = true; throw error('MEDIA_ERROR', 'Local face detector resource release failed'); }
          lease.release(); jobs.delete(payload.requestId);
        }
      };
      // A cancelled job stays in the queue/file lease until real decoder/SDK work
      // and detector.close settle. A business timer never unlocks the detector.
      tail = tail.then(work, work).then(value => { if (!settled && !job.cancelled && !disposed) { settled = true; clearTimeout(timer); resolve(value); } }, value => { job.reject(normalize(value)); });
    }); return result;
  }
  const cancel = requestId => { const job = jobs.get(requestId); if (job) { job.cancelled = true; job.reject(error('CANCELLED', 'Face detection was cancelled')); } };
  return { supported: { detectFaces: supported, cancelFaceDetection: supported },
    methods: { detectFaces: detect, async cancelFaceDetection(payload) { if (!payload || Object.keys(payload).some(key => key !== 'requestId') || typeof payload.requestId !== 'string') throw error('INVALID_ARGUMENT', 'Invalid face cancellation'); cancel(payload.requestId); return null; } },
    dispose() { disposed = true; for (const id of jobs.keys()) cancel(id); },
  };
}
