import { createHash, randomUUID } from 'node:crypto';
import { lstatSync, readFileSync, readdirSync, realpathSync, writeFileSync, mkdirSync, renameSync, rmSync } from 'node:fs';
import { resolve, dirname } from 'node:path';
import { gzipSync, gunzipSync } from 'node:zlib';
import { rustVersion } from './rust-toolchain.mjs';
import { pluginDirectory } from './rust-paths.mjs';

const limit = 64 * 1024 * 1024;
const sha = data => createHash('sha256').update(data).digest('hex');

export function publish(dest, writer) {
  mkdirSync(dirname(dest), { recursive: true });
  const temp = dest + '.tmp-' + randomUUID();
  try {
    writer(temp);
    renameSync(temp, dest);
  } finally { rmSync(temp, { force: true }); }
}

function local(file, max = limit) {
  const stat = lstatSync(file);
  if (!stat.isFile() || stat.size > max) throw new Error('无效插件文件：' + file);
  return readFileSync(file);
}

// Only the plugin and the fixed local core crate are Cargo inputs.
export function inputHash(dir, plugin, platform, targets) {
  const digest = createHash('sha256');
  function add(name) {
    const file = resolve(dir, name);
    const stat = lstatSync(file);
    if (stat.isDirectory()) {
      for (const child of readdirSync(file).sort()) {
        if (child === '.DS_Store' || (name === 'rust' || name === '../rust-core/rust') && child === 'target') continue;
        add(name + '/' + child);
      }
    } else {
      let bytes = local(file);
      if (/\.(?:rs|h|c|toml|lock|inc|json)$/.test(name)) bytes = bytes.toString('utf8').replace(/\r\n/g, '\n');
      digest.update(JSON.stringify([name, sha(bytes)]));
    }
  }
  add('rust');
  pluginDirectory(dirname(dir), 'rust-core', 'rust');
  add('../rust-core/rust');
  if (platform === 'android') add('native/android/' + plugin.android.source);
  // Bump recipe when changing staticlib extraction, compiler/linker flags or ABI.
  digest.update(JSON.stringify({ recipe: 1, rustVersion, plugin, platform, targets }));
  return digest.digest('hex');
}

export function precompiled({ dir, id, platform, key, binary, hash, output }, generate) {
  const base = pluginDirectory(dir, 'prebuilt', platform, key);
  const meta = resolve(base, 'manifest.json');
  const gz = resolve(base, binary + '.gz');
  const expected = { schema: 1, id, platform, key, binary, rustVersion, input: hash };
  if (generate) {
    const bytes = local(output);
    const zipped = gzipSync(bytes, { level: 9 });
    const record = { ...expected, size: bytes.length, sha256: sha(bytes), gzipSha256: sha(zipped) };
    publish(gz, temp => writeFileSync(temp, zipped));
    publish(meta, temp => writeFileSync(temp, JSON.stringify(record, null, 2) + '\n'));
    return;
  }
  if (!lstatSync(meta, { throwIfNoEntry: false }) || !lstatSync(gz, { throwIfNoEntry: false })) return false;
  if (realpathSync(base) !== resolve(realpathSync(dir), 'prebuilt', platform, key)) throw new Error('预编译目录不能是链接');
  const record = JSON.parse(local(meta, 8192));
  if (!Object.entries(expected).every(([name, value]) => record?.[name] === value)) return false;
  const zipped = local(gz);
  const bytes = sha(zipped) === record.gzipSha256 && gunzipSync(zipped, { maxOutputLength: limit });
  if (!bytes || !bytes.length || bytes.length !== record.size || sha(bytes) !== record.sha256) {
    throw new Error('预编译插件校验失败：' + id + '/' + platform + '/' + key + '，请恢复原文件或运行 prebuild 重新生成');
  }
  if (!lstatSync(output, { throwIfNoEntry: false })?.isFile() || !local(output).equals(bytes)) {
    publish(output, temp => writeFileSync(temp, bytes));
  }
  return true;
}
