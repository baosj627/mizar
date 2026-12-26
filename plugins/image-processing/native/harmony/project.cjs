'use strict';
const { stage, replace, advertise } = require('../../../../hosts/harmony/hvigor/mizar-rust.cjs');

function projectProcessor(source) {
  const marker = '        // MIZAR_IMAGE_DECODE_HOOK: only an enabled image processor can return a prepared PixelMap here.';
  if (source.split(marker).length !== 2) throw new Error('Missing Harmony image decoder extension point');
  const next = replace(source, '// MIZAR_IMAGE_LAYER_HOOK: an enabled compositor may render this exact-size layer here.', `if (layer.width === sw && layer.height === sh) {
        const drawn = await blitLayer(pixels, output, layer.x!, layer.y!, sw, sh, layer.opacity ?? 1, layer.transform);
        if (drawn === null) { task.cleanupUnknown = true; throw new MizarImageError('MEDIA_ERROR', 'Native layer cleanup not acknowledged.'); }
        task.check();
        if (drawn) return;
      }`);
  const withQr = replace(next, '// MIZAR_QR_MATRIX_HOOK', `const drawn = await drawQr(output, layer.cells!, layer.modules!, layer.x!, layer.y!, layer.size!);
          if (drawn === null) { task.cleanupUnknown = true; throw new MizarImageError('MEDIA_ERROR', 'Native QR cleanup not acknowledged.'); }
          task.check();
          if (drawn) continue;`);
  return "import { resizeJpeg, cropPixels, blitLayer, drawQr } from './MizarRustImage';\n" + withQr.replace(marker, `        if (task.action === 'cropImage' && orientation === 1 && fit === 1 && (format === 'png' || mime === 'image/jpeg')) {
          pixels = await cropPixels(source, width, height, rect.x, rect.y, outWidth, outHeight,
            (): void => task.check(), (map: image.PixelMap): Promise<boolean> => this.releasePixels(task, map),
            (): void => { task.cleanupUnknown = true; throw new MizarImageError('MEDIA_ERROR', 'Native crop cleanup not acknowledged.'); });
          task.check();
        } else if (task.action === 'compressImage' && mime === 'image/jpeg' && format === 'jpeg' && orientation === 1 && fit < 1) {
          task.stage = '缩放图片';
          pixels = await resizeJpeg(source, width, height, outWidth, outHeight,
            (): void => task.check(), (map: image.PixelMap): Promise<boolean> => this.releasePixels(task, map),
            (): void => { task.cleanupUnknown = true; throw new MizarImageError('MEDIA_ERROR', 'Native resize cleanup not acknowledged.'); });
          task.check();
        }`);
}

// CLI, DevEco and the isolated ASCII mirror all consume the same verified
// source projection. Removing the opt-in prunes the archive and N-API glue.
function projectPixels(source) {
  const next = replace(source, "'writeImagePixels','cancelImagePixels'", "'writeImagePixels','cancelImagePixels','filterImagePixels'");
  return "import { filterPixels } from './MizarRustImage';\n" +
    replace(next, '// MIZAR_PIXEL_FILTER', `if (job.action === 'filterImagePixels') {
      await filterPixels(job.decoded, job.raw, width, height, stride, orientation, srgb.alphaType,
        job.args.filter!, job.args.amount ?? 0);
    } else`);
}

function project(root, writes) {
  if (!stage(root, writes, 'image-processing', 'image', 'MizarRustImage.ets')) return;
  const base = 'src/main/ets/module/';
  for (const [file, transform] of [['MizarImageProcessor.ets', projectProcessor], ['MizarImagePixels.ets', projectPixels]]) {
    writes.set(base + file, Buffer.from(transform(writes.get(base + file).toString())));
  }
  advertise(writes, 'filterImagePixels');
  advertise(writes, 'composeQrMatrixV1');
}
module.exports = { project, projectProcessor, projectPixels };
