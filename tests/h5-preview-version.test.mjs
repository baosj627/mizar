import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import test from 'node:test';
import { bundleH5Startup } from '../scripts/h5-startup.mjs';

test('H5 发布按内容逐层更新程序包和启动脚本版本', async t => {
  const root = await mkdtemp(join(tmpdir(), 'mizar-h5-version-'));
  t.after(() => rm(root, { recursive: true, force: true }));
  await mkdir(join(root, 'runtime'));
  const hash = data => createHash('sha256').update(data).digest('hex').slice(0, 16);
  const build = async (bundle, extra = '') => {
    const entry = join(root, 'index.html');
    await writeFile(entry, `<!-- MIZAR_H5_STARTUP --><script type="module">
      view.url = new URL('./main.web.bundle', document.baseURI).href;
      ${extra}
    </script>`);
    await writeFile(join(root, 'main.web.bundle'), bundle);
    await bundleH5Startup(root);
    const html = await readFile(entry, 'utf8');
    const startup = await readFile(join(root, 'runtime/web-startup.js'), 'utf8');
    assert.ok(html.includes(`src="./runtime/web-startup.js?v=${hash(startup)}"`));
    assert.ok(startup.includes(`"./main.web.bundle?v=${hash(bundle)}"`));
    return html;
  };
  const first = await build('first');
  assert.equal(await build('first'), first);
  assert.notEqual(await build('second'), first);
  assert.notEqual(await build('first', 'view.ready = true;'), first);
});
