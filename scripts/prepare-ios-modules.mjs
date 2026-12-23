import { readFile, writeFile, rename, lstat, unlink } from 'node:fs/promises';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { randomUUID } from 'node:crypto';
import moduleConfig from '../toolchains/modules/config.cjs';
import { workspaceDirectory } from './native-plan.mjs';

const native = Object.freeze([
  ['faceDetection', 'MIZAR_MODULE_FACE_DETECTION', 'MizarFaceDetector.m'],
  ['svga', 'MIZAR_MODULE_SVGA', 'MizarSvgaUI.m'],
  ['map', 'MIZAR_MODULE_MAP', 'MizarMapOwner.m'],
  ['nativeTasks', 'MIZAR_MODULE_NATIVE_TASKS', null],
  ['database', 'MIZAR_MODULE_DATABASE', null],
  ['audio', 'MIZAR_MODULE_AUDIO', ['MizarAudio.m', 'MizarAudioRouting.m']],
  ['videoPlayer', 'MIZAR_MODULE_VIDEO_PLAYER', ['MizarVideoPlayer.m', 'MizarVideoUI.m']],
  ['videoProcessing', 'MIZAR_MODULE_VIDEO_PROCESSING', 'MizarVideoProcessing.m'],
  ['camera', 'MIZAR_MODULE_CAMERA', 'MizarCameraPolicy.m'],
  ['scan', 'MIZAR_MODULE_SCAN', null],
  ['imageProcessing', 'MIZAR_MODULE_IMAGE_PROCESSING', 'MizarImagePixels.m'],
]);
export function iosModuleFiles(plan) {
  const header = '// Generated from mizar.modules.json; run pnpm prepare:modules after changing modules.\n'
    + '#ifndef MIZAR_MODULES_H\n#define MIZAR_MODULES_H\n'
    + `#define MIZAR_MODULE_PLAN_FINGERPRINT "${plan.fingerprint}"\n`
    + native.map(([name, macro]) => `#define ${macro} ${plan.enabled[name] ? 1 : 0}\n`).join('')
    + '#endif\n';
  const excluded = native.filter(([name, , file]) => file && !plan.enabled[name]).flatMap(([, , file]) => file);
  if (!plan.enabled.nativeTasks && !plan.enabled.database) excluded.push('MizarNativeTasks.m');
  const xcconfig = '// Generated from mizar.modules.json; do not edit.\n'
    + `MIZAR_MODULE_PLAN_FINGERPRINT = ${plan.fingerprint}\n`
    + `EXCLUDED_SOURCE_FILE_NAMES = $(inherited)${excluded.length ? ' ' + excluded.join(' ') : ''}\n`
    + `OTHER_LDFLAGS = $(inherited)${plan.enabled.database ? ' -lsqlite3' : ''}\n`;
  return { 'MizarModules.h': header, 'MizarModules.xcconfig': xcconfig };
}
async function writeManaged(host, name, content) {
  const destination = resolve(host, name);
  const info = await lstat(destination).catch(error => { if (error.code === 'ENOENT') return undefined; throw error; });
  if (info && (!info.isFile() || info.nlink !== 1)) throw new Error(`${name} must be an ordinary framework-owned generated file`);
  if (info && await readFile(destination, 'utf8') === content) return false;
  const temporary = resolve(host, `.mizar-modules-${randomUUID()}.tmp`);
  try { await writeFile(temporary, content, { flag: 'wx' }); await rename(temporary, destination); }
  finally { await unlink(temporary).catch(error => { if (error.code !== 'ENOENT') throw error; }); }
  return true;
}
export async function prepareIOSModules(root, plan = moduleConfig.readModulePlan(root)) {
  const actual = moduleConfig.readModulePlan(root);
  if (actual.fingerprint !== plan?.fingerprint) throw new Error('iOS module plan no longer matches mizar.modules.json');
  const host = workspaceDirectory(root, 'hosts/ios');
  let changed = false;
  for (const [name, content] of Object.entries(iosModuleFiles(actual))) changed = await writeManaged(host, name, content) || changed;
  return { changed, host, fingerprint: actual.fingerprint };
}
if (process.argv[1] && fileURLToPath(import.meta.url) === resolve(process.argv[1])) {
  if (process.argv.length !== 2) throw new Error('Usage: prepare-ios-modules.mjs');
  const result = await prepareIOSModules(fileURLToPath(new URL('..', import.meta.url)));
  console.log(`[Mizar] iOS modules ${result.changed ? 'prepared' : 'already current'}; project, signing and Pods were not regenerated`);
}
