import test from 'node:test';
import assert from 'node:assert/strict';
import { execFile } from 'node:child_process';
import { lstat, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { devNull, tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { promisify } from 'node:util';

const require = createRequire(import.meta.url);
const cli = createRequire(require.resolve('@tarojs/cli'));
const download = promisify(cli('download-git-repo'));
const run = promisify(execFile);

test('Taro 本地 Git 模板支持浅克隆、分支、标签和历史提交，交付目录不含 .git', async t => {
  // 只允许本地仓库，隔离用户配置、钩子和调用方工作树。
  const env = {
    GIT_ALLOW_PROTOCOL: 'file', GIT_CONFIG_GLOBAL: devNull, GIT_CONFIG_NOSYSTEM: '1',
    GIT_DIR: null, GIT_WORK_TREE: null, GIT_INDEX_FILE: null, GIT_COMMON_DIR: null,
    GIT_OBJECT_DIRECTORY: null, GIT_CONFIG_COUNT: null, GIT_CONFIG_PARAMETERS: null
  };
  for (const [key, value] of Object.entries(env)) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    if (value === null) delete process.env[key];
    else process.env[key] = value;
  }
  const folder = await mkdtemp(join(tmpdir(), 'mizar-git-'));
  t.after(() => rm(folder, { recursive: true, force: true }));
  const repo = join(folder, 'source repo');
  const git = (...args) => run('git', ['-C', repo, ...args]);
  const commit = async text => {
    await writeFile(join(repo, 'page.txt'), text);
    await git('add', 'page.txt');
    await git('-c', 'user.name=Mizar Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', text);
  };
  await run('git', ['init', '-q', '--template=', '-b', 'master', repo]);
  await commit('first');
  const sha = (await git('rev-parse', 'HEAD')).stdout.trim();
  await git('tag', 'v1.0');
  await commit('main');
  await git('checkout', '-qb', 'feature/page');
  await commit('feature');
  await git('checkout', '-q', 'master');

  const source = 'direct:' + pathToFileURL(repo).href;
  const cases = [['', 'main'], ['#feature/page', 'feature'], ['#v1.0', 'first'], ['#' + sha, 'first']];
  for (const [index, [ref, expected]] of cases.entries()) {
    const dest = join(folder, 'template ' + index);
    await download(source + ref, dest, { clone: true });
    assert.equal(await readFile(join(dest, 'page.txt'), 'utf8'), expected);
    await assert.rejects(lstat(join(dest, '.git')), { code: 'ENOENT' });
  }
  await assert.rejects(download(source + '#missing', join(folder, 'missing'), { clone: true }));
  const invalid = join(folder, 'invalid');
  await assert.rejects(download(source + '#invalid ref', invalid, { clone: true }), TypeError);
  await assert.rejects(lstat(invalid), { code: 'ENOENT' });
});
