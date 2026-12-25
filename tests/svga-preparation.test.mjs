import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { createSvgaAPI } from '../packages/core/src/svga.ts';
import { encodeSvgaMovie } from '../packages/adapters/src/svga-protobuf.mjs';
import { preflightSvga, SVGA_LIMITS } from '../packages/adapters/src/svga-preflight.mjs';
import { fixture } from './svga-fixture.mjs';

test('SVGA canonical wire format remains byte-identical for small and long movies', () => {
  for (const [frames, expected] of [
    [30, '2bd64fd7c53651c6490626736da217ebb3636c8dad96192cd07f92a124b616a8'],
    [1200, 'c44cc8a432a7e98b59bd93855ea69008b5f0fbfd0d01f60420b218d100952399'],
  ]) {
    const { inflated } = preflightSvga(fixture({ frames }), 'inflated');
    assert.equal(createHash('sha256').update(inflated).digest('hex'), expected);
  }
  const movie = preflightSvga(fixture()).movie;
  movie.images.large = new Uint8Array(SVGA_LIMITS.inflatedBytes);
  assert.throws(() => encodeSvgaMovie(movie), { code: 'RESOURCE_EXHAUSTED' });
});

test('SVGA reuse is runtime-local, accepted, bounded and never part of a renderer command', async () => {
  const a = fixture().toString('base64'), b = fixture({ frames: 20 }).toString('base64');
  const info = preflightSvga(fixture()).info;
  let fail = false, size = 100;
  const hits = [];
  const port = {
    async command(payload, scratch) {
      if (payload.action !== 'load') return;
      hits.push(scratch?.visual ? 'hit' : scratch ? 'miss' : 'bypass');
      assert.ok(!('visual' in payload));
      if (scratch) scratch.visual = { info, inflatedBase64: 'A'.repeat(size) };
      if (fail) throw new Error('rejected');
      return info;
    }, dispose() {},
  };
  const api = createSvgaAPI(), other = createSvgaAPI();
  const mount = (runtime, animationId) => {
    runtime.bind(animationId, () => {}).attach(port);
    return runtime.createContext({ animationId });
  };
  const first = mount(api, 'first'), second = mount(api, 'second');
  await first.load({ base64: a });
  await second.load({ base64: a, loops: 3 });
  await second.load({ base64: a, cache: false });
  await mount(other, 'second').load({ base64: a });
  fail = true;
  await assert.rejects(first.load({ base64: a }));
  fail = false;
  size = 524288;
  await first.load({ base64: a });
  await first.load({ base64: a });
  size = 100;
  await first.load({ base64: b });
  await first.load({ base64: a });
  assert.deepEqual(hits, ['miss', 'hit', 'bypass', 'miss', 'hit', 'miss', 'miss', 'miss', 'miss']);
  api.dispose(); other.dispose();
});
