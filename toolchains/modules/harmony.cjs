'use strict';
const fs = require('node:fs');
const path = require('node:path');
const ts = require('typescript');
const { createHash } = require('node:crypto');
const { readModulePlan, resolveModulePlan } = require('./config.cjs');
const leaves = require('./harmony-leaves.cjs');
const OWNER = 'mizar-harmony-entry-projection-v1';
const MANIFEST = '.mizar-projection.json';
const DEPENDENCIES = '.mizar-ohpm-installed.json';
const hash = bytes => createHash('sha256').update(bytes).digest('hex');
const excluded = {
  faceDetection: ['module/MizarFaceDetector.ets', 'module/MizarFaceGeometry.ts'],
  svga: ['component/MizarSvgaView.ets', 'component/MizarSvgaRenderer.js', 'component/MizarSvgaRenderer.d.ets', 'component/MizarSvgaMatte.ets', 'component/MizarSvgaAudio.ets'],
  map: ['module/MizarMapOwner.ets', 'module/MizarMapPolicy.ets', 'module/MizarMapContextChannel.ets'],
  nativeTasks: leaves.taskShared,
};
function fail(message) { throw new Error(`Harmony module projection: ${message}`); }
function checkedPlan(plan) {
  const checked = resolveModulePlan({ schema: 1, modules: plan.enabled });
  if (plan.schema !== 1 || plan.fingerprint !== checked.fingerprint) fail('module plan does not match its canonical fingerprint');
  return checked;
}
function once(source, before, after) {
  if (source.split(before).length !== 2) fail('framework source changed; update the explicit module transform before building');
  return source.replace(before, after);
}
function removeNodes(source, names, properties, importModules) {
  const tree = ts.createSourceFile('framework.ets', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS), edits = [];
  const text = node => node.getText(tree);
  function walk(node) {
    if (ts.isImportDeclaration(node) && importModules.includes(node.moduleSpecifier.text)) edits.push([node.getStart(tree), node.end]);
    else if (ts.isPropertyDeclaration(node) && properties.includes(text(node.name))) edits.push([node.getStart(tree), node.end]);
    else if (ts.isIfStatement(node) && names.some(name => text(node.expression).includes(name))) edits.push([node.getStart(tree), node.end]);
    else if (ts.isExpressionStatement(node) && properties.some(name => new RegExp(`\\.${name}\\b`).test(text(node.expression)))) edits.push([node.getStart(tree), node.end]);
    else ts.forEachChild(node, walk);
  }
  walk(tree);
  for (const [start, end] of edits.sort((a, b) => b[0] - a[0])) source = source.slice(0, start) + source.slice(end);
  return source;
}
function projectRuntime(source, plan) {
  if (!plan.enabled.map) {
    source = removeNodes(source, ['MizarMapOwner'], ['mapOwner'], ['./MizarMapOwner', './MizarMapContextChannel']);
    source = once(source, '.concat(MizarMapOwner.operations)', '');
    if (/MizarMapOwner|MizarMapError|MapContextNativeEvent|\.mapOwner\b/.test(source)) fail('map implementation is still referenced');
  }
  if (!plan.enabled.nativeTasks && !plan.enabled.database) {
    source = removeNodes(source, ['MizarNativeTasks'], ['tasks'], ['./MizarNativeTasks', './MizarTaskPolicy']);
    source = once(source, '.concat(MizarNativeTasks.operations)', '');
    if (/MizarNativeTask|\.tasks\b/.test(source)) fail('native tasks implementation is still referenced');
  }
  if (!plan.enabled.svga) source = once(source, ", 'svgaPlayback'", '');
  return leaves.projectRuntime(source, plan);
}
function projectSystem(source, plan) {
  if (!plan.enabled.faceDetection) {
    source = removeNodes(source, ['MizarFaceDetector'], ['faceDetector'], ['./MizarFaceDetector']);
    source = once(source, ' && (!MizarFaceDetector.handles(value) || MizarFaceDetector.available())', '');
    source = once(source, ",'detectFaces','cancelFaceDetection'", '');
    if (/MizarFaceDetector|MizarFaceError|FaceArgs|\.faceDetector\b/.test(source)) fail('face detection implementation is still referenced');
  }
  return leaves.projectSystem(source, plan);
}
function projectIndex(source, plan) {
  if (!plan.enabled.svga) {
    source = once(source, "import { MizarSvgaView } from '../component/MizarSvgaView';", '');
    source = once(source, "    , ['mizar-svga', new Behavior(MizarSvgaView, undefined)]", '');
    if (/MizarSvga|mizar-svga/.test(source)) fail('SVGA behavior is still registered');
  }
  return leaves.projectIndex(source, plan);
}
function projectCameraPreview(source, plan) {
  if (!plan.enabled.faceDetection) {
    source = removeNodes(source, [], [], ['./MizarFaceDetector']);
    source = once(source, 'faceDetection: MizarFaceDetector.available()', 'faceDetection: false');
    if (/MizarFaceDetector/.test(source)) fail('camera face capability still references disabled detection implementation');
  }
  return source;
}
function skipped(relative, plan) {
  const ets = relative.replace(/^src\/main\/ets\//, '');
  for (const name of ['faceDetection', 'svga', 'map']) if (!plan.enabled[name] && excluded[name].includes(ets)) return true;
  if (leaves.skipped(relative, plan)) return true;
  if (!plan.enabled.map && relative.startsWith('src/main/resources/rawfile/local-map/')) return true;
  if (!plan.enabled.faceDetection && relative.startsWith('src/main/resources/rawfile/mizar-face/')) return true;
  return false;
}
function listFiles(directory, prefix = '') {
  const directoryInfo = fs.lstatSync(directory);
  if (!directoryInfo.isDirectory() || directoryInfo.isSymbolicLink()) fail('source root must be an ordinary project directory');
  const files = [];
  for (const name of fs.readdirSync(directory).sort()) {
    const relative = prefix ? `${prefix}/${name}` : name, file = path.join(directory, name), info = fs.lstatSync(file);
    if (info.isSymbolicLink()) fail('source projection cannot follow symlinks');
    if (info.isDirectory()) files.push(...listFiles(file, relative));
    else if (info.isFile() && info.nlink === 1) files.push(relative);
    else fail('projection inputs must be ordinary owned project files');
    if (files.length > 8192) fail('source projection file bound exceeded');
  }
  return files;
}
function safeOutput(output, relative) {
  if (!relative || relative.startsWith('/') || relative.includes('\\') || relative.split('/').some(part => !part || part === '..' || part === '.')) fail('invalid generated member');
  const file = path.resolve(output, relative);
  if (!file.startsWith(output + path.sep)) fail('generated member escaped its owned directory');
  return file;
}
function normalFile(file, maximum, optional = false) {
  let info; try { info = fs.lstatSync(file); } catch (error) { if (optional && error.code === 'ENOENT') return false; throw error; }
  if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > maximum) fail('generated/input member is not a bounded ordinary file');
  return true;
}
function directoryChain(base, relative, create = false) {
  // 输入既有清单中的 /，也有宿主 path.relative 产生的分隔符；Windows 必须逐级检查两种形式。
  if (typeof relative !== 'string' || /^(?:[\\/]|[A-Za-z]:)/.test(relative)) fail('invalid projection directory');
  const parts = relative.split(/[\\/]/).filter(Boolean);
  if (parts.some(part => part === '.' || part === '..')) fail('invalid projection directory');
  let directory = base;
  for (const part of parts) {
    directory = path.join(directory, part);
    let info; try { info = fs.lstatSync(directory); } catch (error) {
      if (error.code !== 'ENOENT' || !create) throw error;
      fs.mkdirSync(directory); info = fs.lstatSync(directory);
    }
    if (!info.isDirectory() || info.isSymbolicLink()) fail('projection directory chain cannot follow symlinks');
  }
}
function readReceipt(file, optional = false) {
  if (!normalFile(file, 2097152, optional)) return null;
  return JSON.parse(fs.readFileSync(file, 'utf8'));
}
function dependencyState(output, fingerprint) {
  const installed = readReceipt(path.join(output, DEPENDENCIES), true);
  if (installed && (installed.owner !== OWNER || installed.schema !== 1 || !/^[a-f0-9]{64}$/.test(installed.dependencyFingerprint))) fail('OHPM installation receipt is invalid');
  return !installed || installed.dependencyFingerprint !== fingerprint;
}
function canonicalPlugin(root, relative, source) {
  if (relative === 'src/main/ets/module/MizarRequest.ets') return path.join(root, 'plugins/request/native/harmony/MizarRequest.ets');
  const task = /^src\/main\/ets\/(module|workers)\/(MizarNativeTasks|MizarTaskPolicy|MizarTaskContext|MizarTaskDigest|MizarTaskDatabase|MizarTasksWorker)\.ets$/.exec(relative);
  return task ? path.join(root, `plugins/tasks/native/harmony/${task[1]}/${task[2]}.ets`) : source;
}
/** One registered HAP module, projected from the original sources. No original
 * ETS, dependency declaration, resources, signing or SDK options are rewritten. */
function prepareHarmonyModuleProjection(root, suppliedPlan) {
  root = path.resolve(root); const plan = checkedPlan(suppliedPlan || readModulePlan(root));
  const source = path.join(root, 'hosts/harmony/entry'), output = path.join(root, 'hosts/harmony/.generated/mizar-entry');
  directoryChain(root, 'hosts/harmony/entry');
  directoryChain(root, 'hosts/harmony/.generated', true);
  let previous = null;
  if (fs.existsSync(output)) {
    const info = fs.lstatSync(output); if (!info.isDirectory() || info.isSymbolicLink()) fail('managed module output is not a regular directory');
    if (normalFile(path.join(output, MANIFEST), 2097152, true)) {
      previous = readReceipt(path.join(output, MANIFEST));
      if (previous.owner !== OWNER || !Array.isArray(previous.files) || previous.files.length > 8192 || new Set(previous.files).size !== previous.files.length || !previous.fileHashes || typeof previous.fileHashes !== 'object' || Array.isArray(previous.fileHashes)) fail('generated module ownership receipt is invalid');
      for (const member of previous.files) {
        safeOutput(output, member);
        if (!/^[a-f0-9]{64}$/.test(previous.fileHashes[member])) fail('generated module member identity is invalid');
      }
    } else if (fs.readdirSync(output).length) fail('refusing to overwrite an unowned generated module directory');
  } else fs.mkdirSync(output);
  const lock = path.join(output, '.mizar-prepare.lock'); let handle;
  try { handle = fs.openSync(lock, 'wx'); } catch (_) { fail('another projection is preparing this module'); }
  try {
    // OHPM owns its generated lock file. Do not copy the template's stale lock
    // into the projected module or treat a legitimate install update as an
    // outside modification of a framework-owned source member.
    const members = ['hvigorfile.ts', 'oh-package.json5'].filter(name => fs.existsSync(path.join(source, name)))
      .concat(listFiles(path.join(source, 'src'), 'src'));
    // Canonical plugins must work in direct IDE builds even if the last CLI
    // stage had that module disabled and did not leave a staged worker copy.
    for (const relative of ['src/main/ets/module/MizarRequest.ets', ...[...leaves.taskShared, ...leaves.excluded.database, ...leaves.excluded.nativeTasks].map(file => `src/main/ets/${file}`)]) if (!members.includes(relative)) members.push(relative);
    if (!members.includes('hvigorfile.ts') || !members.includes('oh-package.json5')) fail('framework entry declaration is missing');
    const writes = new Map(); let total = 0;
    for (const relative of members) {
      if (skipped(relative, plan)) continue;
      const input = canonicalPlugin(root, relative, path.join(source, relative)), info = fs.lstatSync(input);
      directoryChain(root, path.relative(root, path.dirname(input)));
      if (!info.isFile() || info.isSymbolicLink() || info.nlink !== 1 || info.size > 67108864) fail('invalid canonical projection input');
      let bytes = fs.readFileSync(input); total += bytes.length; if (total > 268435456) fail('source projection byte bound exceeded');
      if (relative === 'src/main/ets/module/MizarRuntime.ets') bytes = Buffer.from(projectRuntime(bytes.toString('utf8'), plan));
      else if (relative === 'src/main/ets/module/MizarSystem.ets') bytes = Buffer.from(projectSystem(bytes.toString('utf8'), plan));
      else if (relative === 'src/main/ets/pages/Index.ets') bytes = Buffer.from(projectIndex(bytes.toString('utf8'), plan));
      else if (relative === 'src/main/ets/module/MizarCameraPreview.ets') bytes = Buffer.from(projectCameraPreview(bytes.toString('utf8'), plan));
      else if (/\.(?:ets|ts|js)$/.test(relative)) bytes = Buffer.from(leaves.projectFile(bytes.toString('utf8'), relative, plan));
      else if (relative === 'oh-package.json5') {
        const value = require('json5').parse(bytes.toString('utf8'));
        if (!plan.enabled.svga && value.dependencies) delete value.dependencies['@tb-open/svga'];
        bytes = Buffer.from(JSON.stringify(value, null, 2) + '\n');
      }
      writes.set(relative, bytes);
    }
    normalFile(path.join(source, 'build-profile.json5'), 1048576);
    const profile = require('json5').parse(fs.readFileSync(path.join(source, 'build-profile.json5'), 'utf8'));
    if (!plan.enabled.nativeTasks && !plan.enabled.database && profile.buildOption?.sourceOption?.workers) profile.buildOption.sourceOption.workers = profile.buildOption.sourceOption.workers.filter(file => file !== './src/main/ets/workers/MizarTasksWorker.ets');
    writes.set('build-profile.json5', Buffer.from(JSON.stringify(profile, null, 2) + '\n'));
    const moduleMember = 'src/main/module.json5';
    if (writes.has(moduleMember)) {
      const manifest = require('json5').parse(writes.get(moduleMember).toString('utf8'));
      if (manifest.module?.requestPermissions) manifest.module.requestPermissions = manifest.module.requestPermissions.filter(item =>
        (item.name !== 'ohos.permission.CAMERA' || plan.enabled.camera || plan.enabled.scan) &&
        (item.name !== 'ohos.permission.MICROPHONE' || plan.enabled.camera || plan.enabled.audio));
      writes.set(moduleMember, Buffer.from(JSON.stringify(manifest, null, 2) + '\n'));
    }
    const pagesMember = 'src/main/resources/base/profile/main_pages.json';
    if (writes.has(pagesMember)) {
      const pages = JSON.parse(writes.get(pagesMember).toString('utf8'));
      pages.src = pages.src.filter(page => (page !== 'pages/Scanner' || plan.enabled.scan) && (page !== 'pages/VideoPreview' || plan.enabled.videoPlayer));
      writes.set(pagesMember, Buffer.from(JSON.stringify(pages, null, 2) + '\n'));
    }
    // Detect any additional application consumer before silently dropping its
    // dependency. The developer can enable the module or refactor that consumer.
    if (!plan.enabled.svga) for (const [relative, bytes] of writes) if (/\.(?:ets|ts|js)$/.test(relative) && /@tb-open\/svga|from ['"]libsvga\.so['"]/.test(bytes.toString('utf8'))) fail('disabled SVGA still has an application source consumer');
    for (const [relative, bytes] of writes) if (/\.(?:ets|ts|js)$/.test(relative)) {
      const text = bytes.toString('utf8');
      const disabled = [...['faceDetection','svga','map'].filter(module => !plan.enabled[module]).map(module => [module, excluded[module]]), ...Object.entries(leaves.excluded).filter(([module]) => !plan.enabled[module])];
      if (!plan.enabled.nativeTasks && !plan.enabled.database) disabled.push(['taskEngine', leaves.taskShared]);
      for (const [module, files] of disabled) {
        const names = files.map(file => path.basename(file).replace(/\.(?:d\.ets|ets|ts|js)$/, '')).join('|');
        if (new RegExp(`\\b(?:from|import)\\s*['\"](?:[^'\"]*/)?(?:${names})(?:\\.(?:d\\.ets|ets|ts|js))?['\"]`).test(text)) fail(`disabled ${module} still has an application source consumer`);
      }
    }
    const { rustPlan } = require('../../hosts/harmony/hvigor/mizar-rust.cjs');
    for (const plugin of rustPlan(root, writes).plugins) {
      if (!plugin.rust || !plan.enabled[plugin.module]) continue;
      for (const name of plugin.exclude) {
        if (!writes.delete(name)) throw new Error('未找到要替代的鸿蒙实现：' + name);
      }
      require('../../plugins/' + plugin.id + '/native/harmony/project.cjs').project(root, writes);
    }
    const previousFiles = new Set(previous?.files || []);
    // Validate every output before mutating any member. Unknown developer-added
    // members and symlinked parents are never overwritten/pruned implicitly.
    for (const relative of new Set([...writes.keys(), ...previousFiles])) {
      const destination = safeOutput(output, relative);
      directoryChain(output, path.dirname(relative) === '.' ? '' : path.dirname(relative), true);
      if (normalFile(destination, 67108864, true)) {
        if (previousFiles.has(relative) && hash(fs.readFileSync(destination)) !== previous.fileHashes[relative]) fail('generated source member was modified outside projection');
        if (writes.has(relative) && !previousFiles.has(relative)) fail('refusing to overwrite an unowned generated member');
      } else if (previousFiles.has(relative)) fail('generated source member was removed outside projection');
    }
    const dependencyFingerprint = hash(writes.get('oh-package.json5'));
    const requiresDependencyInstall = dependencyState(output, dependencyFingerprint);
    for (const [relative, bytes] of writes) {
      const destination = safeOutput(output, relative);
      if (normalFile(destination, 67108864, true) && fs.readFileSync(destination).equals(bytes)) continue;
      fs.writeFileSync(destination, bytes);
    }
    for (const relative of previous?.files || []) if (!writes.has(relative)) {
      const file = safeOutput(output, relative); if (!fs.existsSync(file)) continue;
      fs.unlinkSync(file);
    }
    const fileHashes = Object.fromEntries([...writes].map(([name, bytes]) => [name, hash(bytes)]));
    const receipt = { owner: OWNER, schema: 1, fingerprint: plan.fingerprint, dependencyFingerprint, requiresDependencyInstall, enabled: plan.enabled, files: [...writes.keys()].sort(), fileHashes, sourceDirectory: 'entry', moduleDirectory: '.generated/mizar-entry', sourceProjection: true, packageVerified: false };
    fs.writeFileSync(path.join(output, MANIFEST), JSON.stringify(receipt, null, 2) + '\n');
    return { ...receipt, directory: output };
  } finally { fs.closeSync(handle); fs.unlinkSync(lock); }
}
/** Call only after the caller observed the actual OHPM install exit code 0.
 * This records input identity, not package correctness or device acceptance. */
function markHarmonyDependenciesInstalled(root) {
  const output = path.resolve(root, 'hosts/harmony/.generated/mizar-entry');
  directoryChain(path.resolve(root), 'hosts/harmony/.generated/mizar-entry');
  const projection = readReceipt(path.join(output, MANIFEST));
  if (projection.owner !== OWNER || !/^[a-f0-9]{64}$/.test(projection.dependencyFingerprint)) fail('projection dependency identity is unavailable');
  normalFile(path.join(output, 'oh-package.json5'), 1048576);
  if (hash(fs.readFileSync(path.join(output, 'oh-package.json5'))) !== projection.dependencyFingerprint) fail('dependency declaration changed after projection');
  normalFile(path.join(output, DEPENDENCIES), 2097152, true);
  const receipt = { owner: OWNER, schema: 1, dependencyFingerprint: projection.dependencyFingerprint, observation: 'caller-observed-ohpm-exit-zero', packageVerified: false };
  fs.writeFileSync(path.join(output, DEPENDENCIES), JSON.stringify(receipt, null, 2) + '\n');
  return receipt;
}
function needsHarmonyDependencyInstall(root) {
  const output = path.resolve(root, 'hosts/harmony/.generated/mizar-entry');
  directoryChain(path.resolve(root), 'hosts/harmony/.generated/mizar-entry');
  const projection = readReceipt(path.join(output, MANIFEST));
  if (projection.owner !== OWNER || !/^[a-f0-9]{64}$/.test(projection.dependencyFingerprint)) fail('projection dependency identity is unavailable');
  normalFile(path.join(output, 'oh-package.json5'), 1048576);
  if (hash(fs.readFileSync(path.join(output, 'oh-package.json5'))) !== projection.dependencyFingerprint) fail('dependency declaration changed after projection');
  return dependencyState(output, projection.dependencyFingerprint);
}
module.exports = { prepareHarmonyModuleProjection, needsHarmonyDependencyInstall, markHarmonyDependenciesInstalled, projectRuntime, projectSystem, projectIndex, projectCameraPreview };
