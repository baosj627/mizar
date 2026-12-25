import test from 'node:test';
import assert from 'node:assert/strict';
import { createRequire } from 'node:module';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { compileFunction } from 'node:vm';

const runner = createRequire(createRequire(import.meta.url).resolve('@tarojs/webpack5-runner'));
const utils = createRequire(runner.resolve('@tarojs/runner-utils'));
const simulate = createRequire(runner.resolve('miniprogram-simulate'));

async function fixture(t) {
  const dir = await mkdtemp(join(tmpdir(), 'mizar-style-'));
  t.after(() => rm(dir, { recursive: true, force: true }));
  return dir;
}

test('SCSS 打包器只合并命中指定模式的重复导入，空规则保持原样', async t => {
  const dir = await fixture(t);
  const { Bundler } = utils('scss-bundle');
  await writeFile(join(dir, 'shared.scss'), '.shared { color: red; }');
  await writeFile(join(dir, 'main.scss'), '@import "shared";\n@import "shared";');
  const pattern = dir.replaceAll('\\', '/') + '/sh*.scss';
  for (const [patterns, count] of [[[], 2], [[pattern + '.miss'], 2], [[pattern + '.miss', pattern], 1]]) {
    const result = await new Bundler({}, dir).bundle('main.scss', patterns);
    assert.ok(result.found);
    assert.equal(result.bundledContent.match(/\.shared/g)?.length, count);
  }
});

test('模拟器保留 Less 3 除法与图片尺寸函数，通过二进制内容读取图片', async t => {
  const dir = await fixture(t);
  const less = simulate('less');
  const options = { filename: join(dir, 'main.less') };
  await writeFile(join(dir, 'icon.gif'), Buffer.from('R0lGODlhAQABAIAAAAAAAP///ywAAAAAAQABAAACAUwAOw==', 'base64'));
  await writeFile(join(dir, 'wide.svg'), '<svg width="20" height="10" xmlns="http://www.w3.org/2000/svg"></svg>');
  const { css } = await less.render('.icon { width: image-width("wide.svg#id"); height: image-height("wide.svg"); background-size: image-size("icon.gif"); margin: 8px / 2; }', options);
  assert.match(css, /width: 20px;/);
  assert.match(css, /height: 10px;/);
  assert.match(css, /background-size: 1px 1px;/);
  assert.match(css, /margin: 4px;/);
  await assert.rejects(less.render('.missing { width: image-width("missing.gif"); }', options));
});

test('微信组件模拟器仍按名称排序 WXML/WXS/WXSS，包含隐藏目录并排除 node_modules', async t => {
  const dir = await fixture(t);
  for (const folder of ['pages', '.shared', 'node_modules']) {
    await mkdir(join(dir, folder));
    for (const ext of ['wxml', 'wxs', 'wxss']) await writeFile(join(dir, folder, 'view.' + ext), '');
  }
  await writeFile(join(dir, 'wrong.WXML'), '');
  // 执行实际编译器入口和 glob，仅在调用平台专用 wcc/wcsc 可执行文件前截取入参。
  const entry = simulate.resolve('miniprogram-compiler/src/index.js');
  const require = createRequire(entry);
  const module = {};
  const capture = {};
  compileFunction(await readFile(entry, 'utf8'), ['module', 'require'])(module, name => {
    if (name === './wcc') return (_, wxml, wxs) => { Object.assign(capture, { wxml, wxs }); return ''; };
    if (name === './wcsc') return (_, wxss) => { capture.wxss = wxss; return { comm: '' }; };
    return require(name);
  });
  module.exports.wxmlToJs(dir);
  module.exports.wxssToJs(dir);
  assert.deepEqual(capture.wxml, ['.shared/view', 'pages/view']);
  assert.deepEqual(capture.wxs, ['.shared/view.wxs', 'pages/view.wxs']);
  assert.deepEqual(capture.wxss, capture.wxml);
});
