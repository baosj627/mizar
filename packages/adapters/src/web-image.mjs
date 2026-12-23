import { IMAGE_BYTES, inspectImage, imageLayout, paintImage, imageFailure } from './image-codec.mjs';
import { createImageTaskRuntime } from './image-task.mjs';
import { imageScanTypes, imageBarcodeFormats, imageScanCandidate, readCanvasQRCode } from './image-scan.mjs';
import { compositionInputIds } from './image-composition.mjs';
import { prepareCompositionCanvas, drawCompositionLayer, compositionCanvasCapabilities } from './image-composition-canvas.mjs';
// Unknown Canvas reset retains the original node and bounded slot; no retry.
const metadataCanvases = new Set();
export function createWebImageRuntime(browser, resources) {
  let disposed = false, metadataActive = false;
  const canDecode = !!browser?.createImageBitmap && !!browser?.document?.createElement && !!browser?.Blob;
  const nativeScanner = typeof browser?.BarcodeDetector === 'function' && typeof browser.BarcodeDetector.getSupportedFormats === 'function';
  const supported = { getImageInfo: !!browser?.Blob && !!browser?.URL?.createObjectURL, compressImage: canDecode, cropImage: canDecode, composeImage: canDecode && typeof browser?.URL?.createObjectURL === 'function' && typeof browser?.URL?.revokeObjectURL === 'function', scanImage: canDecode && (nativeScanner || typeof browser?.jsQR === 'function'), saveImageToPhotosAlbum: false, cancelImageProcess: true };
  supported.getImageCompositionCapabilities = supported.composeImage;
  function getImageCompositionCapabilities() {
    if (disposed) return Promise.reject(imageFailure('CANCELLED', 'The exact Web compositor retired'));
    if (!supported.getImageCompositionCapabilities) return Promise.reject(imageFailure('UNSUPPORTED', 'No actual Web compositor is registered'));
    if (metadataActive || metadataCanvases.size >= 8) return Promise.reject(imageFailure('RESOURCE_EXHAUSTED', 'Actual metadata Canvas ownership reached its bound'));
    metadataActive = true; const job = { browser, canvas: undefined }; metadataCanvases.add(job);
    return Promise.resolve().then(() => {
      let value, failure, known = false;
      try {
        if (disposed) throw imageFailure('CANCELLED', 'The exact Web compositor retired');
        const canvas = browser.document.createElement('canvas'); job.canvas = canvas;
        if (!canvas || typeof canvas.getContext !== 'function') throw imageFailure('UNSUPPORTED', 'No actual DOM Canvas context');
        canvas.width = 1; canvas.height = 1;
        if (canvas.width !== 1 || canvas.height !== 1) throw imageFailure('MEDIA_ERROR', 'Actual metadata Canvas geometry was not established');
        const context = canvas.getContext('2d'); if (!context) throw imageFailure('UNSUPPORTED', 'No actual 2D compositor context');
        // No draw/read/encode/image load, hidden PNG, permission or URL.
        value = compositionCanvasCapabilities(context);
        if (disposed) throw imageFailure('CANCELLED', 'The exact Web compositor retired');
      } catch (error) { failure = error; }
      finally {
        if (!job.canvas) known = true;
        else try {
          job.canvas.width = 0; job.canvas.height = 0;
          if (job.canvas.width !== 0 || job.canvas.height !== 0) throw Error('Unknown Canvas reset');
          known = true;
        } catch { failure = imageFailure('MEDIA_ERROR', 'Actual metadata Canvas retirement was not acknowledged'); }
        if (known) { metadataCanvases.delete(job); metadataActive = false; }
      }
      if (failure) throw failure;
      return { ...value };
    });
  }
  async function compose(options, check) {
    const leases = new Map(); let reserve, canvas;
    try {
      for (const id of compositionInputIds(options)) leases.set(id, resources.acquire(id));
      reserve = resources.reserve(IMAGE_BYTES); check();
      canvas = browser.document.createElement('canvas'); const context = prepareCompositionCanvas(canvas, options); check();
      for (const layer of options.layers) {
        check();
        if (layer.type !== 'image') { drawCompositionLayer(context, layer); continue; }
        const file = leases.get(layer.fileId).file;
        if (!file.size || file.size > IMAGE_BYTES) throw imageFailure('RESOURCE_EXHAUSTED', 'Input image exceeds 50 MiB');
        const parsed = inspectImage(await file.arrayBuffer()); check();
        let bitmap;
        try {
          bitmap = await browser.createImageBitmap(new browser.Blob([parsed.stripped()], { type: parsed.info.mimeType }), { imageOrientation: 'from-image' }); check();
          if (bitmap.width !== parsed.info.encodedWidth || bitmap.height !== parsed.info.encodedHeight) throw imageFailure('MEDIA_ERROR', 'Decoded dimensions disagree with metadata');
          drawCompositionLayer(context, layer, bitmap, parsed.info); check();
        } finally { try { bitmap?.close(); } catch { /* Remaining owner cleanup must still run. */ } }
      }
      check();
      if (typeof canvas.toBlob !== 'function') throw imageFailure('UNSUPPORTED', 'Canvas encoding is unavailable');
      const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(imageFailure('MEDIA_ERROR', 'Composition encoding failed')), `image/${options.format}`, options.quality / 100)); check();
      if (!blob.size || blob.size > IMAGE_BYTES) throw imageFailure('RESOURCE_EXHAUSTED', 'Encoded image exceeds 50 MiB');
      if (blob.type !== `image/${options.format}`) throw imageFailure('UNSUPPORTED', 'Browser cannot encode the requested format');
      const encoded = inspectImage(await blob.arrayBuffer()); check();
      if (encoded.info.width !== options.width || encoded.info.height !== options.height || encoded.info.orientation !== 1 || encoded.info.mimeType !== blob.type) throw imageFailure('MEDIA_ERROR', 'Composition output differs from the requested image');
      const result = { ...resources.register(blob, reserve), type: 'image', width: options.width, height: options.height }; reserve = undefined; return result;
    } finally {
      try { if (canvas) { canvas.width = 0; canvas.height = 0; } } catch { /* Still release all file leases. */ }
      if (reserve) resources.unreserve(reserve);
      for (const lease of leases.values()) lease.release();
    }
  }
  const tasks = createImageTaskRuntime(browser ?? {}, async (operation, options, check) => {
    if (!supported[operation]) throw imageFailure('UNSUPPORTED', 'Browser image processing APIs are unavailable');
    if (operation === 'composeImage') return compose(options, check);
    const lease = resources.acquire(options.fileId); let reserve, bitmap, canvas;
    try {
      if (!lease.file.size || lease.file.size > IMAGE_BYTES) throw imageFailure('RESOURCE_EXHAUSTED', 'Input image exceeds 50 MiB');
      if (operation === 'compressImage' || operation === 'cropImage') reserve = resources.reserve(IMAGE_BYTES);
      const parsed = inspectImage(await lease.file.arrayBuffer()); check();
      if (operation === 'getImageInfo') return parsed.info;
      let types, detector, formats = [], fallbackQR = false;
      if (operation === 'scanImage') {
        types = imageScanTypes(options); fallbackQR = types.includes('qrCode') && typeof browser.jsQR === 'function';
        if (nativeScanner) {
          try {
            const available = await browser.BarcodeDetector.getSupportedFormats(); check();
            const requested = [...(types.includes('qrCode') ? ['qr_code'] : []), ...(types.includes('barCode') ? imageBarcodeFormats : [])];
            formats = requested.filter(format => Array.isArray(available) && available.includes(format));
            if (formats.length) detector = new browser.BarcodeDetector({ formats });
          } catch (failure) { check(); if (!fallbackQR) throw imageFailure('UNSUPPORTED', 'Native barcode format discovery is unavailable'); }
        }
        if (!detector && !fallbackQR) throw imageFailure('UNSUPPORTED', 'No decoder supports the requested image code formats');
      }
      const layout = imageLayout(parsed.info, operation === 'scanImage' ? detector ? {} : { maxWidth: 1600, maxHeight: 1600 } : options); check();
      const source = new browser.Blob([parsed.stripped()], { type: parsed.info.mimeType });
      bitmap = await browser.createImageBitmap(source, { imageOrientation: 'from-image' }); check();
      if (bitmap.width !== parsed.info.encodedWidth || bitmap.height !== parsed.info.encodedHeight) throw imageFailure('MEDIA_ERROR', 'Decoded image dimensions disagree with metadata');
      canvas = browser.document.createElement('canvas'); paintImage(canvas, bitmap, layout, operation === 'scanImage' ? 'jpeg' : options.format); check();
      if (operation === 'scanImage') {
        if (detector) {
          const codes = await detector.detect(canvas); check();
          for (const code of Array.isArray(codes) ? codes : []) {
            const result = formats.includes(code?.format) && imageScanCandidate(code.rawValue, code.format, types);
            if (result) return result;
          }
        }
        if (fallbackQR) {
          if (canvas.width > 1600 || canvas.height > 1600) paintImage(canvas, bitmap, imageLayout(parsed.info, { maxWidth: 1600, maxHeight: 1600 }), 'jpeg');
          const result = readCanvasQRCode(canvas, browser.jsQR); check(); if (result) return result;
        }
        throw imageFailure('MEDIA_ERROR', 'No requested code was found in the image');
      }
      if (typeof canvas.toBlob !== 'function') throw imageFailure('UNSUPPORTED', 'Canvas encoding is unavailable');
      const blob = await new Promise((resolve, reject) => canvas.toBlob(value => value ? resolve(value) : reject(imageFailure('MEDIA_ERROR', 'Canvas encoding failed')), `image/${options.format}`, options.quality / 100)); check();
      if (!blob.size || blob.size > IMAGE_BYTES) throw imageFailure('RESOURCE_EXHAUSTED', 'Encoded image exceeds 50 MiB');
      if (blob.type !== `image/${options.format}`) throw imageFailure('UNSUPPORTED', 'Browser cannot encode the requested format');
      const result = { ...resources.register(blob, reserve), type: 'image', width: layout.width, height: layout.height }; reserve = undefined; return result;
    } finally {
      try { bitmap?.close(); } catch { /* Preserve the operation result while releasing remaining resources. */ }
      try { if (canvas) { canvas.width = 0; canvas.height = 0; } } catch { /* A detached canvas must not leak its file lease. */ }
      if (reserve) resources.unreserve(reserve); lease.release();
    }
  }, value => { if (value?.id) resources.release(value.id); });
  async function scanImageForCapture(input) {
    const options = { ...input, scanType: imageScanTypes(input) };
    let done; const actualCompletion = new Promise(resolve => { done = resolve; });
    try { return await tasks.run('scanImage', options, done); }
    finally { await actualCompletion; }
  }
  return { supported, ...tasks, getImageCompositionCapabilities, scanImageForCapture, composeImage: input => tasks.run('composeImage', input), getImageInfo: input => tasks.run('getImageInfo', input), scanImage: input => tasks.run('scanImage', { ...input, scanType: imageScanTypes(input) }), saveImageToPhotosAlbum: input => tasks.run('saveImageToPhotosAlbum', input), compressImage: input => tasks.run('compressImage', input), cropImage: input => tasks.run('cropImage', input), dispose() { if (disposed) return; disposed = true; tasks.dispose(); } };
}
