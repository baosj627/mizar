import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { runInNewContext } from 'node:vm';
import ts from 'typescript';
import { invokeSvgaAfterMount } from '../packages/ui/src/primitives/lynx-svga-invoke.ts';
import * as codec from '../packages/adapters/src/svga-codec.mjs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { fileURLToPath } from 'node:url';
import { deflateSync } from 'node:zlib';
import { managedRust } from '../scripts/rust-toolchain.mjs';
import { preflightSvga } from '../packages/adapters/src/svga-preflight.mjs';
import { encodeSvgaMovie } from '../packages/adapters/src/svga-protobuf.mjs';
import { createSvgaAPI } from '../packages/core/src/svga.ts';
import { fixture, fixtureMovie } from './svga-fixture.mjs';
import { zipSvga, audioSvga, legacySvga, matteSvga } from './svga-compat-fixture.mjs';

test('only a negotiated native view receives the source preparation hint', async () => {
  for (const enabled of [false, true]) {
    const runtime = createSvgaAPI(enabled ? { supportsSvgaPreparation: () => true } : {});
    const data = fixture(), base64 = data.toString('base64');
    runtime.bind('demo', () => {}).attach({
      async command(payload) {
        if (payload.action !== 'load') return;
        assert.equal(payload.base64, base64);
        assert.equal(payload.nativePrepare, enabled || undefined);
        return preflightSvga(data).info;
      }, dispose() {},
    });
    await runtime.createContext({ animationId: 'demo' }).load({ base64 });
    runtime.dispose();
  }
});

const root = fileURLToPath(new URL('../', import.meta.url));

// Exercise the real component dispatch with an isolated Lynx selector and no device IO.
function control(receive) {
  const vue = readFileSync(join(root, 'packages/ui/src/primitives/LynxSvgaControl.vue'), 'utf8');
  const source = vue.split('<script setup lang="ts">')[1].split('</script>')[0];
  const code = ts.transpileModule(source, {compilerOptions: {module:ts.ModuleKind.CommonJS, target:ts.ScriptTarget.ES2022}}).outputText;
  const modules = {
    '../use-rpx-renderer.ts': {useRpxRenderer: () => ({})},
    '@mizar/vue': {onMounted: fn => fn(), onUnmounted() {}},
    '@mizar/core': {MizarError: Error},
    './lynx-svga-invoke.ts': {invokeSvgaAfterMount},
    '../../../adapters/src/svga-preflight.mjs': {preflightSvga},
    '../../../adapters/src/svga-codec.mjs': codec, '../../../adapters/src/shared.ts': {},
  };
  let port;
  runInNewContext(code, {
    exports:{}, require: id => modules[id], __MIZAR_TARGET__:'lynx',
    defineOptions() {}, defineProps: () => ({viewId:'surface'}),
    defineEmits: () => (event, value) => { if (event === 'ready') port = value; },
    setTimeout, clearTimeout,
    lynx: { createSelectorQuery: () => ({select() { return this; }, invoke(packet) { this.packet = packet; return this; },
      exec() { receive(this.packet); }}) },
  });
  return port;
}
test('Lynx source preflight falls back once on a portable miss, never on stop or player failure', async () => {
  const source = fixture(), base64 = source.toString('base64');
  const load = {action:'load', generation:1, base64, nativePrepare:true, loops:3};
  const sent = [];
  const port = control(({params, success}) => {
    sent.push(params);
    success(params.sourceBase64 ? {error:{code:'SVGA_PORTABLE'}} : {data:null});
  });
  const info = await port.command(load);
  assert.equal(info.frames, preflightSvga(source).info.frames);
  assert.equal(sent.length,2); assert.equal(sent[0].sourceBase64,base64);
  assert.ok(sent[1].inflatedBase64); assert.equal(sent[1].sourceBase64,undefined);
  assert.equal(sent[1].loops,3);
  for (const stop of [true,false]) {
    let reply, loads = 0;
    const pending = control(({params,success}) => {
      if (params.action === 'load') { loads++; reply = success; } else success({data:null});
    });
    const loading = pending.command(load);
    if (stop) await pending.command({action:'stop', generation:2});
    reply({error:{code:stop ? 'SVGA_PORTABLE' : 'MEDIA_ERROR'}});
    await assert.rejects(loading);
    assert.equal(loads,1);
  }
});
test('Lynx URL load sends unchanged compressed source on fresh and cached reads', async () => {
  const source = fixture(), base64 = source.toString('base64'), info = preflightSvga(source).info;
  const calls = []; let saved = false;
  const api = createSvgaAPI({supportsSvgaPreparation: () => true}, {
    async read() { calls.push(saved ? 'hit' : 'miss'); return {base64, fromCache:saved,
      async commit() { saved = true; }, async invalidate() { saved = false; }}; },
  });
  api.bind('surface', () => {}).attach(control(({params,success}) => {
    if (params.action === 'load') {
      calls.push('prepare'); assert.equal(params.sourceBase64,base64);
      assert.equal(params.inflatedBase64,undefined);
    }
    success({data:info});
  }));
  const context = api.createContext({animationId:'surface'});
  for (let i=0;i<2;i++) {
    await context.load({url:'https://example.invalid/gift.svga',cache:true});
    await Promise.resolve();
  }
  assert.deepEqual(calls,['miss','prepare','hit','prepare']);
  api.dispose();
});

test('opt-in: SVGA Rust source preflight, portable parity and bounded admission',
  { skip: process.env.MIZAR_RUST_PARITY !== '1' }, t => {
    const dir = mkdtempSync(join(tmpdir(), 'mizar-svga-'));
    t.after(() => rmSync(dir, { recursive: true, force: true }));
    const { cargo, env } = managedRust(root);
    execFileSync(cargo, ['build', '--release', '--locked', '--offline', '--target-dir', dir,
      '--manifest-path', 'plugins/svga-processing/rust/Cargo.toml'], { cwd: root, env });
    const bin = join(dir, 'svga');
    execFileSync('cc', ['-O2', 'tests/fixtures/svga-preflight.c', join(dir, 'release', 'libmizar_svga.a'), '-lz', '-o', bin], { cwd: root });
    const run = (data, ...args) => execFileSync(bin, args, { input: data.toString('base64'), maxBuffer: 11 << 20 });
    const zip = method => zipSvga([['movie.binary', fixtureMovie()]], method);
    const scene = preflightSvga(fixture()).movie;
    scene.images.bitmap = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=', 'base64');
    scene.sprites[0].imageKey = 'bitmap';
    const bitmap = deflateSync(encodeSvgaMovie(scene));
    for (const data of [fixture(), fixture({ frames: 1200 }), zip(0), zip(8), audioSvga(), bitmap]) {
      const reference = preflightSvga(data, 'inflated');
      const packet = run(data);
      assert.ok(packet.length > 4);
      const end = 4 + packet.readUInt32LE(0);
      const { info, audio } = JSON.parse(packet.subarray(4, end));
      assert.deepEqual(info, reference.info);
      assert.deepEqual(audio.cues, reference.audio.cues);
      assert.deepEqual(audio.assets, reference.audio.assets.map(({ bytes, ...meta }) => ({ ...meta, base64: Buffer.from(bytes).toString('base64') })));
      assert.ok(packet.subarray(end).equals(reference.inflated), 'normalized visual packet must be byte-identical');
    }
    const badZip = zip(0);
    badZip[48] ^= 1;
    const duplicate = preflightSvga(fixture()).movie;
    duplicate.audios = [{ audioKey: 'missing', startFrame: 0, endFrame: 20, startTime: 0 }];
    for (const data of [badZip, fixture().subarray(0, 30), fixture({ width: 0 }), fixture({ fps: 61 }),
      fixture({ frames: 1201 }), fixture({ key: '../secret' }), deflateSync(Buffer.alloc((8 << 20) + 1)),
      Buffer.concat([fixture(), Buffer.from([1])]), deflateSync(encodeSvgaMovie(duplicate))]) {
      assert.equal(run(data).length, 0);
      assert.throws(() => preflightSvga(data));
    }
    for (const data of [matteSvga(), zipSvga([['movie.spec', JSON.stringify(legacySvga())]])]) {
      assert.equal(run(data).length, 0);
      assert.ok(preflightSvga(data).info.frames);
    }
    if (process.env.MIZAR_SVGA_BENCH !== '1') return;
    // Separate, warm processes. Input is already Base64; no I/O, playback or SDK costs in timings.
    for (const frames of [30, 1200]) {
      const source = fixture({ frames }), input = source.toString('base64');
      const native = JSON.parse(run(source, '51'));
      const portable = JSON.parse(execFileSync(process.execPath, ['--input-type=module', '-e', [
        "import {readFileSync} from 'node:fs';",
        "import {preflightSvga} from './packages/adapters/src/svga-preflight.mjs';",
        "import {svgaBase64,svgaBytes} from './packages/adapters/src/svga-codec.mjs';",
        "const src = readFileSync(0,'utf8'), before = process.resourceUsage().maxRSS, ms = [];",
        "let wire;",
        "for (let i = 0; i < 56; ++i) {",
        "  const t = performance.now();",
        "  wire = svgaBase64(preflightSvga(svgaBytes(src),'inflated').inflated).length;",
        "  if (i >= 5) ms.push(performance.now() - t);",
        "}",
        "console.log(JSON.stringify({ms,wire,rssDeltaKiB:process.resourceUsage().maxRSS - before}));",
      ].join('\n')], { cwd: root, input }));
      const stats = ({ ms, rssDeltaKiB }) => ({ medianMs: ms.sort((a,b) => a-b)[25], rssDeltaKiB });
      console.log(JSON.stringify({ frames, portable: { ...stats(portable), wire: portable.wire }, native: { ...stats(native), wire: input.length } }));
    }
  });
