import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { createServer } from 'node:http';
import { once } from 'node:events';
import { mkdtemp, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

// 从实际 Taro 依赖链读取：防止升级后又落回未维护的解压器，或者把 ESM 命名空间当成函数。
const require = createRequire(import.meta.url);
const child = (load, name) => createRequire(load.resolve(name));

test('Taro 模板下载器能从本地接收压缩包并去除仓库顶层目录', async t => {
  const git = child(child(require, '@tarojs/cli'), 'download-git-repo');
  const download = git('download');
  const unzip = child(git, 'download').resolve('decompress');
  assert.match(unzip.replaceAll('\\', '/'), /@xhmikosr\/decompress\//);
  const zip = Buffer.from('UEsDBBQAAAAAAAAAAABH3dx5AgAAAAIAAAANAAAAcmVwby90ZXN0LnR4dG9rUEsBAhQAFAAAAAAAAAAAAEfd3HkCAAAAAgAAAA0AAAAAAAAAAAAAAAAAAAAAAHJlcG8vdGVzdC50eHRQSwUGAAAAAAEAAQA7AAAALQAAAAAA', 'base64');
  const server = createServer((_, response) => {
    response.writeHead(200, { 'Content-Type': 'application/zip' });
    response.end(zip);
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const folder = await mkdtemp(join(tmpdir(), 'mizar-template-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const url = 'http://127.0.0.1:' + server.address().port + '/template.zip';
  await download(url, folder, { extract: true, strip: 1, proxy: false });
  assert.equal(await readFile(join(folder, 'test.txt'), 'utf8'), 'ok');
});

test('Taro 的 swiper/bundle 保留轮播组件实际调用的导出', () => {
  const { default: Swiper } = child(require, '@tarojs/components')('swiper/bundle');
  for (const name of ['slideTo', 'update', 'destroy']) assert.equal(typeof Swiper.prototype[name], 'function');
});

test('Taro CLI 查询模板版本时保留标签、版本范围和未找到错误', async t => {
  const latest = child(require, '@tarojs/cli')('latest-version');
  const server = createServer((request, response) => {
    if (request.url !== '/mizar-fixture') {
      response.writeHead(404);
      response.end();
      return;
    }
    response.writeHead(200, { 'Content-Type': 'application/json' });
    response.end(JSON.stringify({
      'dist-tags': { latest: '2.0.0' },
      versions: { '1.2.0': { version: '1.2.0' }, '2.0.0': { version: '2.0.0' } }
    }));
  });
  server.listen(0, '127.0.0.1');
  t.after(() => server.close());
  await once(server, 'listening');
  const registryUrl = 'http://127.0.0.1:' + server.address().port + '/';
  assert.equal(await latest('mizar-fixture', { registryUrl }), '2.0.0');
  assert.equal(await latest('mizar-fixture', { registryUrl, version: '^1' }), '1.2.0');
  await assert.rejects(latest('missing', { registryUrl }), { name: 'PackageNotFoundError' });
});
