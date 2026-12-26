import test from 'node:test';
import assert from 'node:assert/strict';
import { acquireImageTaskLease, createImageTaskRuntime } from '../packages/adapters/src/image-task.mjs';
import { createTaskQueue } from '../packages/core/src/task-queue.ts';
import { MizarError } from '../packages/core/src/errors.ts';
import { snapshotComposition } from '../packages/core/src/image-composition.mjs';
import { createAvatarCropController } from '../packages/ui/src/avatar-crop-controller.ts';

const file = id => ({ id, path: `owned://${id}`, type: 'image', size: 32 });
const image = (id, width, height, format = 'png') => ({ ...file(id), width, height, mimeType: `image/${format}` });
const tick = async () => { for (let count = 0; count < 40; count++) await Promise.resolve(); };
const deferred = () => { let resolve, reject; const promise = new Promise((yes, no) => { resolve = yes; reject = no; }); return { promise, resolve, reject }; };
const capabilities = extra => ({ version: 1, rect: true, image: true, path: true, text: true, pathCommands: true, transform: true, registeredFonts: false, coordinateSpace: 'image-pixels', maxLayers: 64, maxTextLength: 1024, maxPathCommands: 1024, ...extra });
function fixture(extra = {}, dimensions = { width: 1200, height: 800 }) {
  const config = { source: file('borrowed'), interactiveTransforms: true, aspectRatio: 4 / 3, outputWidth: 320, format: 'png', quality: 77, ...extra };
  const crops = [], compositions = [], releases = [], errors = [], receipts = [], queues = [], reads = [], previews = []; let sequence = 0, capabilityReads = 0;
  const api = {
    createTaskQueue(options) { const queue = createTaskQueue(options); queues.push(queue); return queue; },
    chooseMedia: async () => ({ files: [file('chosen')] }),
    getImageInfo: async options => { reads.push(options); return { ...dimensions, mimeType: 'image/png' }; },
    compressImage: async options => { previews.push(options); return image('preview', 1024, 683); },
    getImageCompositionCapabilities: async () => { capabilityReads++; return capabilities(); },
    cropImage: async options => {
      crops.push(options); const scale = Math.min(1, (options.maxWidth ?? options.rect.width) / options.rect.width, (options.maxHeight ?? options.rect.height) / options.rect.height);
      return image(`crop-${++sequence}`, Math.max(1, Math.floor(options.rect.width * scale)), Math.max(1, Math.floor(options.rect.height * scale)), options.format);
    },
    composeImage: async options => { snapshotComposition(options); compositions.push(options); return image(`composed-${++sequence}`, options.width, options.height, options.format); },
    releaseMedia: async ({ ids }) => { releases.push(...ids); },
  };
  const controller = createAvatarCropController(api, () => config, { error: event => errors.push(event), confirm: receipt => receipts.push(receipt) });
  return { config, api, controller, crops, compositions, releases, errors, receipts, queues, reads, previews, capabilityReads: () => capabilityReads };
}

test('预览后立即完成或换图应等待旋转探测释放画布，取消后不再执行', async () => {
  for (const action of ['confirm', 'replace', 'cancel']) {
    const h = fixture(), owner = {}, gate = deferred();
    const { getImageInfo, cropImage } = h.api;
    const tasks = createImageTaskRuntime(owner, (op, options) =>
      op === 'cropImage' ? cropImage(options) : getImageInfo(options), async () => {});
    h.api.getImageInfo = options => tasks.run('getImageInfo', options);
    h.api.cropImage = options => tasks.run('cropImage', options);
    h.api.getImageCompositionCapabilities = async () => {
      const lease = acquireImageTaskLease(owner);
      try { await gate.promise; return capabilities({ transform: false }); }
      finally { lease.release(); }
    };
    try {
      await h.controller.setSource(h.config.source);
      assert.equal(h.controller.snapshot().status, 'ready');
      const pending = action === 'replace' ? h.controller.setSource(file('next')) : h.controller.crop();
      await tick();
      assert.equal(h.crops.length, 0);
      assert.equal(h.reads.length, 1);
      if (action === 'cancel') h.controller.cancel();
      gate.resolve();
      assert.equal(await pending, action !== 'cancel');
      assert.deepEqual(h.errors, []);
      assert.equal(h.crops.length, action === 'confirm' ? 1 : 0);
      assert.equal(h.receipts.length, h.crops.length);
      if (action === 'replace') assert.equal(h.reads.at(-1).fileId, 'next');
    } finally { gate.resolve(); await h.controller.dispose(); tasks.dispose(); }
  }
});
