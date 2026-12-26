import assert from 'node:assert/strict';
import test from 'node:test';
import { snapshotComposition } from '../packages/core/src/image-composition.mjs';
import { createImageProcessingAPI } from '../packages/core/src/image-processing.ts';
import { createMizar } from '../packages/core/src/index.ts';
import { createLynxAdapter } from '../packages/adapters/src/index.ts';
import { compositionCanvasCapabilities } from '../packages/adapters/src/image-composition-canvas.mjs';
import { qrMatrixBlocks } from '../packages/ui/src/qr-blocks.ts';

const qr = { type: 'qrMatrix', cells: '1001', modules: 2, x: 1, y: 2, size: 40 };
const options = { width: 42, height: 42, layers: [qr] };
const image = { id: 'output', path: '/owned/generated.png', size: 97, type: 'image', mimeType: 'image/png', width: 42, height: 42 };

test('QR layers accept only exact binary squares and bounded opaque integer destinations', () => {
  assert.deepEqual(snapshotComposition(options).layers[0], qr);
  for (const change of [{ cells: '1000\n' }, { cells: '0123' }, { modules: 3 }, { modules: 186 },
    { x: -1 }, { y: .5 }, { size: 41 }, { size: 10 }, { transform: [1,0,0,1,0,0] }, { opacity: 1 }]) {
    assert.throws(() => snapshotComposition({ ...options, layers: [{ ...qr, ...change }] }), { code: 'INVALID_ARGUMENT' });
  }
  assert.throws(() => snapshotComposition({ ...options, layers: Array(9).fill(qr) }), { code: 'RESOURCE_EXHAUSTED' });
});

test('QR layers are never dispatched to old hosts and require exact opt-in', async () => {
  let calls = 0;
  const caps = { ...compositionCanvasCapabilities({}) };
  const api = createImageProcessingAPI({
    getImageCompositionCapabilities: () => caps,
    composeImage(input) { calls++; assert.deepEqual(input.layers, [qr]); return image; },
  });
  await assert.rejects(api.composeImage(options), { code: 'UNSUPPORTED' });
  caps.qrMatrix = 'true';
  await assert.rejects(api.composeImage(options), { code: 'MEDIA_ERROR' });
  assert.equal(calls, 0);
  caps.qrMatrix = true;
  assert.deepEqual(await api.composeImage(options), image);
  assert.equal(calls, 1);
  api.dispose();
});

test('Lynx exposes QR only with a native marker and leaves the v1 wire receipt intact', async () => {
  for (const enabled of [false, true]) {
    const operations = ['composeImage', 'cancelImageProcess', 'releaseFiles', 'getImageCompositionCapabilities'];
    if (enabled) operations.push('composeQrMatrixV1');
    const receipt = { ...compositionCanvasCapabilities({}), image: true };
    const calls = [];
    const bridge = {
      getCapabilities: cb => cb({ data: { version: '2', operations } }),
      invoke(op, args, cb) {
        if (op === 'composeImage') calls.push(JSON.parse(args).layers);
        cb({ data: op === 'getImageCompositionCapabilities' ? receipt : op === 'composeImage' ? image : null });
      },
    };
    const api = createMizar({ appId: 'qr-wire', adapter: createLynxAdapter({ bridge, fetch: null }) });
    try {
      assert.equal((await api.getImageCompositionCapabilities()).qrMatrix === true, enabled);
      assert.equal('qrMatrix' in receipt, false);
      if (enabled) assert.deepEqual(await api.composeImage(options), image);
      else await assert.rejects(api.composeImage(options), { code: 'UNSUPPORTED' });
      assert.deepEqual(calls, enabled ? [[qr]] : []);
    } finally { api.dispose(); }
  }
});

test('preview merges equal consecutive runs, preserving partial rows and white gaps', () => {
  const rows = ['1100','1100','1000','1100'].map(row => [...row].map(bit => bit === '1'));
  assert.deepEqual(qrMatrixBlocks(rows).map(({ left, top, width, height }) => [left, top, width, height]), [
    ['0%', '0%', '50%', '50%'], ['0%', '50%', '25%', '25%'], ['0%', '75%', '50%', '25%'],
  ]);
});
