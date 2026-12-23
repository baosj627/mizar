import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import crypto from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { root, directory, source, pin, prepareMediaPipe } from './mediapipe-source.mjs';
import { inspectElf, inspectAndroidProviderSet, compareElf, sha256 } from './lynx-elf-audit.mjs';
import { prepareOpenCvNotices } from './mediapipe-opencv-notices.mjs';

export const target = '//mediapipe/tasks/java/com/google/mediapipe/tasks/vision:libmediapipe_tasks_vision_jni_src';
export const library = 'libmediapipe_tasks_vision_jni.so';
export const abi64 = ['arm64-v8a', 'x86_64'];
export const visionGraphs = ['face_detector', 'face_landmarker', 'gesture_recognizer', 'holistic_landmarker', 'image_classifier', 'image_embedder', 'image_segmenter', 'interactive_segmenter', 'object_detector', 'pose_landmarker'];
export const bazelFlagsFor = abi => abi === 'arm64-v8a' ? ['--config=android_arm64'] : abi === 'x86_64'
  ? ['--config=android', '--cpu=x86_64', '--fat_apk_cpu=x86_64', '--platforms=@//third_party/android:x86_64'] : (() => { throw new Error('Only the two 64-bit ABIs are recompiled'); })();

async function licensesIn(folder, relative = '', depth = 0) {
  const found = [];
  for (const entry of await fsp.readdir(path.join(folder, relative), { withFileTypes: true })) {
    if (entry.isSymbolicLink() || entry.name.startsWith('.') || entry.name.startsWith('MODULE_LICENSE_') || /^(?:node_modules|testdata|tests|examples|samples|bazel-.+)$/.test(entry.name)) continue;
    const file = path.posix.join(relative, entry.name);
    if (entry.isDirectory() && depth < 8) found.push(...await licensesIn(folder, file, depth + 1));
    else if (entry.isFile() && /(?:^|[-_])(?:LICEN[CS]E|COPYING|NOTICE|COPYRIGHT)(?:[._-]|$)/i.test(entry.name)) found.push(file);
  }
  return found;
}
function originalAar() {
  const cache = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches/modules-2/files-2.1/com.google.mediapipe/tasks-vision', pin.version);
  for (const folder of fs.readdirSync(cache)) {
    const file = path.join(cache, folder, `tasks-vision-${pin.version}.aar`);
    if (fs.existsSync(file) && sha256(file) === pin.aarSha256) return file;
  }
  throw new Error('Original pinned MediaPipe AAR is missing or differs');
}
function runBazel(bazel, outputRoot, args) { return execFileSync(bazel, [`--output_user_root=${outputRoot}`, ...args], { cwd: source, stdio: 'inherit' }); }
async function copyCompilerOutput(from, destination) {
  // Bazel artifacts are read-only. Fresh staging plus atomic rename preserves
  // the old checked artifact if copying fails, and makes repeated builds work.
  const temporary = destination + `.${crypto.randomUUID()}.staging`;
  await fsp.copyFile(from, temporary); await fsp.chmod(temporary, 0o644); await fsp.rename(temporary, destination);
}

export async function buildMediaPipe({ auditOnly = false } = {}) {
  if (process.platform !== 'darwin' || process.arch !== 'arm64') throw new Error('Pinned Bazel binary currently supports macOS arm64 only');
  const verifiedSource = await prepareMediaPipe();
  const tools = path.join(root, '.cache/upstream/android/tools'), bazel = path.join(tools, 'bazel-7.4.1-darwin-arm64');
  if (sha256(bazel) !== pin.bazelDarwinArm64Sha256) throw new Error('Pinned Bazel differs');
  const ndk = path.join(tools, 'android-ndk-r28b'), sdk = process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'Library/Android/sdk');
  if (!fs.readFileSync(path.join(ndk, 'source.properties'), 'utf8').includes(pin.ndkVersion)) throw new Error('Pinned NDK r28b required');
  const readelf = path.join(ndk, 'toolchains/llvm/prebuilt/darwin-x86_64/bin/llvm-readelf');
  const outputRoot = path.join(directory, 'bazel-root'); await fsp.mkdir(outputRoot, { recursive: true });
  // Bazel host Node generators must not inherit Mizar's ESM package boundary.
  // This is build cache metadata, not an additional application/NPM workspace.
  await fsp.writeFile(path.join(outputRoot, 'package.json'), '{"private":true,"type":"commonjs"}\n');
  // xcrun's versioned SDK alias can differ from Clang's include dependency
  // paths. Declare the genuine canonical SDK root, not an arbitrary include.
  const hostSdk = fs.realpathSync(process.env.MIZAR_UPSTREAM_HOST_SDK || execFileSync('xcrun', ['--sdk', 'macosx', '--show-sdk-path'], { encoding: 'utf8' }).trim());
  const sharedFlags = ['-c', 'opt', '--jobs=4', '--local_resources=memory=12288',
    `--repo_env=BAZEL_CXXOPTS=-isystem:${hostSdk}`, `--repo_env=ANDROID_NDK_HOME=${ndk}`, `--repo_env=ANDROID_HOME=${sdk}`, '--repo_env=HERMETIC_PYTHON_VERSION=3.12'];
  const aarOriginal = originalAar(), reference = path.join(directory, 'reference'), output = path.join(directory, 'output');
  const entries = execFileSync('unzip', ['-Z1', aarOriginal], { encoding: 'utf8' }).trim().split('\n');
  if (entries.some(entry => entry.startsWith('/') || entry.split('/').includes('..'))) throw new Error('Unsafe original AAR entry');
  await fsp.mkdir(reference, { recursive: true }); execFileSync('unzip', ['-oq', aarOriginal, '-d', reference]);
  await fsp.mkdir(output, { recursive: true });
  const comparisons = [], buildCommands = [], externalRepos = new Set(), staticOpenCvArchives = [], graphEvidence = [];
  const targetDir = 'mediapipe/tasks/java/com/google/mediapipe/tasks/vision';
  for (const abi of abi64) {
    const args = ['build', ...sharedFlags, ...bazelFlagsFor(abi), target]; buildCommands.push({ abi, executable: bazel, cwd: source, argv: [`--output_user_root=${outputRoot}`, ...args] });
    if (!auditOnly) runBazel(bazel, outputRoot, args); // Sequential ABIs in this one SDK cache.
    const bin = path.join(source, 'bazel-out', `${abi}-opt/bin`, targetDir), built = path.join(bin, 'liblibmediapipe_tasks_vision_jni_src.so');
    const params = fs.readFileSync(built + '-2.params', 'utf8');
    if (!params.includes('-Wl,-z,max-page-size=16384') || !params.includes('-Wl,-z,common-page-size=16384')) throw new Error(`Missing actual linker budget flags ${abi}`);
    if (/MEDIAPIPE_DISABLE_(?:GPU|OPENCV|GL_COMPUTE)=1/.test(params)) throw new Error(`Unexpected capability-disabling compiler profile ${abi}`);
    const represented = visionGraphs.filter(graph => params.includes(`vision/${graph}/`));
    if (represented.length !== visionGraphs.length || !params.includes('mediapipe/gpu/')) throw new Error(`Incomplete OSS Vision/GPU compiler closure ${abi}`);
    graphEvidence.push({ abi, represented, gpuPresent: true, linkParamsSha256: sha256(built + '-2.params') });
    for (const match of params.matchAll(/external\/([^/]+)\//g)) externalRepos.add(match[1]);
    for (const archive of params.split('\n').filter(line => /^external\/android_opencv\/.*\.a$/.test(line))) {
      const file = path.join(source, 'bazel-source', archive); staticOpenCvArchives.push({ abi, path: archive, sha256: sha256(file), bytes: fs.statSync(file).size });
    }
    const destination = path.join(output, 'jni', abi, library); await fsp.mkdir(path.dirname(destination), { recursive: true }); await copyCompilerOutput(built, destination);
    // cc_binary already strips its genuine compiler output; no header or RELRO bytes are patched.
    const previous = inspectElf(path.join(reference, 'jni', abi, library), readelf), current = inspectElf(destination, readelf);
    const providers = inspectAndroidProviderSet([destination], readelf, { ndk, abi, minSdk: 24, description: 'MediaPipe same-version rebuilt JNI and fixed NDK r28b public Android API 24 system stub providers' });
    const comparison = compareElf(previous, current, providers);
    comparisons.push({ abi, library, previous, current, comparison });
    if (!comparison.compatible || comparison.addedExports.length) throw new Error(`Strict ELF/JNI/NEEDED differs: ${abi}`);
  }
  const unchanged32Bit = [];
  for (const abi of ['armeabi-v7a', 'x86']) {
    const previous = path.join(reference, 'jni', abi, library), destination = path.join(output, 'jni', abi, library);
    await fsp.mkdir(path.dirname(destination), { recursive: true }); await fsp.copyFile(previous, destination);
    unchanged32Bit.push({ abi, library, sha256: sha256(destination), sameOriginalBytes: sha256(previous) === sha256(destination) });
  }
  const notices = path.join(output, 'notices'); await fsp.mkdir(notices, { recursive: true });
  const noticeRecords = [];
  for (const file of ['LICENSE']) {
    await fsp.copyFile(path.join(source, file), path.join(notices, `MediaPipe-${file}`));
    noticeRecords.push({ repository: 'mediapipe', file, sha256: sha256(path.join(source, file)) });
  }
  // Include notices from every native object repository and header-only
  // dependencies used by that closure. Tool/SDK licenses are kept as well.
  for (const repo of ['eigen_archive', 'FP16', 'FXdiv']) if (fs.existsSync(path.join(source, 'bazel-source/external', repo))) externalRepos.add(repo);
  for (const repo of [...externalRepos].sort()) {
    // rules_android_ndk exposes a symlink-only toolchain repository. Retain
    // the verified NDK's real notice tree rather than traversing arbitrary
    // repository symlinks or pretending its wrapper has no runtime license.
    const folder = repo === 'androidndk' ? ndk : path.join(source, 'bazel-source/external', repo);
    const candidates = await licensesIn(folder);
    // FFT2D and STB carry permissions in their original README/header text.
    if (repo === 'fft2d') for (const file of ['readme.txt', 'README']) if (fs.existsSync(path.join(folder, file))) candidates.push(file);
    if (repo === 'stblib') for (const file of ['stb_image.h', 'stb_image_write.h']) if (fs.existsSync(path.join(folder, file))) candidates.push(file);
    for (const file of [...new Set(candidates)].sort()) {
      const destination = path.join(notices, repo, file); await fsp.mkdir(path.dirname(destination), { recursive: true }); await fsp.copyFile(path.join(folder, file), destination);
      noticeRecords.push({ repository: repo, file, sha256: sha256(destination) });
    }
    if (!candidates.length) throw new Error(`No retained upstream permissions for linked repository ${repo}`);
  }
  await fsp.copyFile(path.join(root, 'scripts/upstream/android/mediapipe-NOTICE.md'), path.join(notices, 'REBUILD-NOTICE.md'));
  const extraOpenCv = await prepareOpenCvNotices();
  for (const record of extraOpenCv.metadata.files) {
    const destination = path.join(notices, 'opencv-static-permissions', record.file); await fsp.mkdir(path.dirname(destination), { recursive: true });
    await fsp.copyFile(path.join(extraOpenCv.folder, record.file), destination);
    noticeRecords.push({ repository: 'opencv-static-permissions', file: record.file, sha256: sha256(destination) });
  }
  await fsp.copyFile(path.join(extraOpenCv.folder, 'metadata.json'), path.join(notices, 'opencv-static-permissions/metadata.json'));
  const aggregate = ['Mizar MediaPipe Tasks Vision 0.10.32 native dependency notices',
    'The original SDK dependencies are retained. Some (Intel IPP) are proprietary redistributable binary dependencies, not OSI open source. This is not a legal clearance.',
    fs.readFileSync(path.join(notices, 'REBUILD-NOTICE.md'), 'utf8')];
  for (const record of noticeRecords) {
    const file = record.repository === 'mediapipe' ? `MediaPipe-${record.file}` : `${record.repository}/${record.file}`;
    aggregate.push(`\n===== ${file} | SHA256 ${record.sha256} =====\n`, fs.readFileSync(path.join(notices, file), 'utf8'));
  }
  const aggregateFile = path.join(output, 'THIRD-PARTY-NOTICES.txt'); await fsp.writeFile(aggregateFile, aggregate.join('\n') + '\n');
  const staging = await fsp.mkdtemp(path.join(output, 'aar-staging-')); execFileSync('unzip', ['-oq', aarOriginal, '-d', staging]);
  for (const abi of abi64) await fsp.copyFile(path.join(output, 'jni', abi, library), path.join(staging, 'jni', abi, library));
  await fsp.cp(notices, path.join(staging, 'META-INF/mizar/upstream/mediapipe'), { recursive: true });
  const untouched = entries.filter(entry => !entry.endsWith('/') && !abi64.some(abi => entry === `jni/${abi}/${library}`));
  if (untouched.some(entry => sha256(path.join(reference, entry)) !== sha256(path.join(staging, entry)))) throw new Error('Original Java/resources/32-bit bytes differ');
  const aar = path.join(output, `tasks-vision-${pin.version}-mizar16k.aar`), temporary = path.join(output, `tasks-vision-${pin.version}-${Date.now()}.aar`);
  execFileSync('zip', ['-q', '-r', temporary, '.'], { cwd: staging }); await fsp.rename(temporary, aar);
  const repositoryCacheZip = path.join(outputRoot, 'cache/repos/v1/content_addressable/sha256', pin.opencvArchiveSha256, 'file');
  if (sha256(repositoryCacheZip) !== pin.opencvArchiveSha256) throw new Error('Pinned OpenCV SDK cache archive differs');
  const report = { passed: true, family: 'mediapipe', version: pin.version, pin, target, sourceVerification: verifiedSource,
    noSdkAlgorithmChanges: verifiedSource.allRuntimeSourcesUnchanged, noElfHeaderPatch: true, originalRelroPreserved: true,
    noNewCapabilityDisablingFlags: true, fullUpstreamOssVisionGraphClosure: graphEvidence, buildCommands, hostSdk, hostZlibMacroOnly: '-Dfdopen=fdopen',
    opencvProfile: { version: pin.opencvVersion, archiveSha256: pin.opencvArchiveSha256, repositoryCacheZip,
      ports: ['core', 'imgproc'], staticArchives: staticOpenCvArchives, retainedOriginalCpuOpenCvConverter: true, newDynamicDependencies: false },
    originalAar: aarOriginal, originalAarSha256: pin.aarSha256, comparisons, unchanged32Bit,
    originalNonReplacedEntries: untouched.length, originalNonReplacedEntriesUnchanged: true, notices: noticeRecords,
    aggregateNotice: { file: aggregateFile, bytes: fs.statSync(aggregateFile).size, sha256: sha256(aggregateFile) }, opencvStaticPermissionProvenance: extraOpenCv.metadata,
    aar, aarSha256: sha256(aar), evidenceLevel: 'same-version full OSS Vision source compilation, actual strict ELF/JNI/NEEDED and AAR byte preservation; not App/device inference acceptance', timestamp: new Date().toISOString() };
  await fsp.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
  console.log(JSON.stringify({ passed: true, aar, aarSha256: report.aarSha256, report: path.join(output, 'report.json'), libraries: comparisons.map(({ abi, current, comparison }) => ({ abi, bytes: current.bytes, sha256: current.sha256, exports: current.exports.length, strict16KiB: comparison.strict16KiB, compatible: comparison.compatible })) }, null, 2));
  return report;
}
if (process.argv[1] && path.resolve(process.argv[1]) === new URL(import.meta.url).pathname) await buildMediaPipe({ auditOnly: process.argv.includes('--audit-only') });
