import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { crc32 } from 'node:zlib';
import { filterOwnedImagePixels, imageEditorFilterNames } from '../packages/core/src/image-editor-filter.ts';
import { snapshotWriteImagePixels } from '../packages/core/src/image-pixel-contract.ts';
import { preflightSvga } from '../packages/adapters/src/svga-preflight.mjs';
import { svgaBase64 } from '../packages/adapters/src/svga-codec.mjs';
import { createDecimal } from '../packages/core/src/decimal.ts';
import { createGeo } from '../packages/core/src/geo.ts';
import { runCalculationDemo } from './fixtures/calculation-demo.ts';
import { managedRust } from '../scripts/rust-toolchain.mjs';
import { fixture } from './svga-fixture.mjs';

const root = fileURLToPath(new URL('../', import.meta.url));
// Never install a compiler or touch a device as part of the ordinary Node suite.
test('opt-in: release C ABI parity for pixels, SVGA, files and both batch calculations',
  { skip: process.env.MIZAR_RUST_PARITY !== '1' }, async t => {
    const dir = mkdtempSync(join(tmpdir(), 'mizar-abi-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const { cargo, env } = managedRust(root);
    const libs = ['image', 'svga', 'file', 'decimal', 'geo'].map(kind => {
      execFileSync(cargo, ['build', '--release', '--locked', '--offline', '--target-dir', dir,
        '--manifest-path', 'plugins/' + kind + '-processing/rust/Cargo.toml'], { cwd: root, env });
      return join(dir, 'release', 'libmizar_' + kind + '.a');
    });
    const bin = join(dir, 'parity');
    execFileSync('cc', ['-O2', 'tests/fixtures/rust-parity.c', ...libs, '-o', bin], { cwd: root });
    const invoke = (input, ...args) => execFileSync(bin, args.map(String), { input, maxBuffer: 3 * 1024 * 1024 });
    const sample = await runCalculationDemo({
      decimal: createDecimal(async input => invoke(input, 'decimal').toString()),
      geo: createGeo(async input => invoke(input, 'geo').toString())
    });
    assert.equal(sample, '校验通过 · 金额 1278.72（Rust）· 轨迹 512 → 256 点（Rust）');
    const width = 256, height = 256, data = new Uint8Array(width * height * 4);
    let seed = 17;
    for (let i = 0; i < data.length; ++i) {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      data[i] = seed >>> 24;
    }
    const plane = { data: data.buffer, width, height, rowStride: width * 4, pixelFormat: 'rgba8',
      alphaMode: 'straight', colorSpace: 'srgb', origin: 'top-left', source: 'android-bitmap' };
    // Android rgbaRow, iOS PXIndex conversion and Harmony's PixelMap bridge
    // all erase hidden RGB under zero alpha before the FFI call.
    const rgba = new Uint8Array(snapshotWriteImagePixels({ data: data.buffer, width, height }).data);
    for (const [index, name] of imageEditorFilterNames.entries()) {
      for (const amount of index >= 3 ? [-1, -.5, -.123, 0, .123, .5, 1] : [undefined]) {
        const expected = filterOwnedImagePixels(plane, { name, amount }, width, height, () => {});
        assert.ok(invoke(rgba, index + 1, amount ?? 0).equals(Buffer.from(expected)), name + ':' + amount);
      }
    }
    // Exercise every opaque RGB triple, including all half-way values where
    // decimal coefficients and JS binary floating point can round differently.
    const colors = new Uint8Array(1024 * 512 * 4);
    const batch = { ...plane, width: 1024, height: 512, rowStride: 4096, data: colors.buffer };
    for (let start = 0; start < 0x1000000; start += colors.length / 4) {
      for (let i = 0, rgb = start; i < colors.length; i += 4, rgb++) {
        colors[i] = rgb >>> 16;
        colors[i + 1] = rgb >>> 8;
        colors[i + 2] = rgb;
        colors[i + 3] = 255;
      }
      const expected = filterOwnedImagePixels(batch, { name: 'sepia' }, batch.width, batch.height, () => {});
      assert.ok(invoke(colors, 3, 0).equals(Buffer.from(expected)), 'sepia RGB batch ' + start);
    }
    for (const scene of [{}, { width: 1080, height: 2160 }, { key: '图层一.vector', frames: 1 }]) {
      const { inflated } = preflightSvga(fixture(scene), 'inflated');
      assert.ok(invoke(svgaBase64(inflated), 'svga').equals(inflated));
    }
    for (const n of [0, 55, 56, 64, 65535, 65536, 65537, data.length]) {
      const bytes = data.subarray(0, n);
      const digest = createHash('sha256').update(bytes).digest('hex') + crc32(bytes).toString(16).padStart(8, '0');
      assert.equal(invoke(bytes, 'hash').toString('hex'), digest);
    }
  });
