import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execFileSync } from 'node:child_process';
import { root, upstream, pins } from './mmkv-camera-fetch.mjs';
import { inspectElf, inspectAndroidProviderSet, compareElf, sha256 } from './lynx-elf-audit.mjs';
import { verifyPinnedSources } from './mmkv-camera-source.mjs';

const families = {
  mmkv: { group: 'com.tencent', artifact: 'mmkv-static', version: '1.3.17', aarSha256: '39faf6b00608d45fe806f85ae09e0869b3268a730eac4119b51e9cf5b08e412c', ndkVersion: '28.1.13356709', buildName: 'build-ndk28b', libraries: ['libmmkv.so'] },
  camera: { group: 'androidx.camera', artifact: 'camera-core', version: '1.4.2', aarSha256: 'bbca13760ce1587502eb15723d0e17fa0a3495d084e609c4e4c8d3c2e1c85cf8', ndkVersion: '25.0.8775105', buildName: 'build-ndk25', libraries: ['libimage_processing_util_jni.so', 'libsurface_util_jni.so'] },
};
const abi64 = ['arm64-v8a', 'x86_64'], abi32 = ['armeabi-v7a', 'x86'];
const selected = process.argv[2];
if (!(selected in families)) throw new Error('Usage: node scripts/upstream/android/mmkv-camera-build.mjs <mmkv|camera>');
const spec = families[selected], source = path.join(upstream, selected);
const sourceVerification = await verifyPinnedSources(selected);
const sdk = process.env.ANDROID_SDK_ROOT || path.join(os.homedir(), 'Library/Android/sdk');
const ndk = process.env.MIZAR_UPSTREAM_NDK || (selected === 'mmkv' ? path.join(upstream, 'tools/android-ndk-r28b') : path.join(sdk, 'ndk', spec.ndkVersion));
const cmakeDir = process.env.MIZAR_UPSTREAM_CMAKE || path.join(sdk, 'cmake/3.22.1/bin');
const cmake = path.join(cmakeDir, 'cmake'), ninja = path.join(cmakeDir, 'ninja');
const tools = path.join(ndk, 'toolchains/llvm/prebuilt', process.platform === 'darwin' ? 'darwin-x86_64' : 'linux-x86_64', 'bin');
const readelf = path.join(tools, 'llvm-readelf'), strip = path.join(tools, 'llvm-strip');
const ndkProperties = fs.readFileSync(path.join(ndk, 'source.properties'), 'utf8');
if (!ndkProperties.includes(spec.ndkVersion)) throw new Error(`This reproducible build requires NDK ${spec.ndkVersion}`);
const gradleCache = path.join(process.env.GRADLE_USER_HOME || path.join(os.homedir(), '.gradle'), 'caches/modules-2/files-2.1', spec.group, spec.artifact, spec.version);
let originalAar;
for (const name of fs.readdirSync(gradleCache)) {
  const candidate = path.join(gradleCache, name, `${spec.artifact}-${spec.version}.aar`);
  if (fs.existsSync(candidate) && sha256(candidate) === spec.aarSha256) { originalAar = candidate; break; }
}
if (!originalAar) throw new Error('The original pinned Maven AAR is missing or has a different SHA256');
const originalEntries = execFileSync('unzip', ['-Z1', originalAar], { encoding: 'utf8' }).trim().split('\n');
if (originalEntries.some(name => name.startsWith('/') || name.split('/').some(part => part === '..'))) throw new Error('Unexpected unsafe AAR entry');
const reference = path.join(source, 'reference');
await fsp.mkdir(reference, { recursive: true }); execFileSync('unzip', ['-oq', originalAar, '-d', reference]);
const output = path.join(source, 'output'); await fsp.mkdir(output, { recursive: true });
const comparisons = [];
const commonLink = '-Wl,-z,max-page-size=16384 -Wl,-z,common-page-size=16384 -Wl,-z,relro,-z,now -Wl,--build-id=sha1';
for (const abi of abi64) {
  const build = path.join(source, spec.buildName, abi);
  const configure = ['-S', selected === 'mmkv' ? path.join(source, 'Android/MMKV/mmkv') : path.join(root, 'scripts/upstream/android/camera-cmake'), '-B', build, '-G', 'Ninja',
    `-DCMAKE_MAKE_PROGRAM=${ninja}`, `-DCMAKE_TOOLCHAIN_FILE=${path.join(ndk, 'build/cmake/android.toolchain.cmake')}`, `-DANDROID_ABI=${abi}`, '-DANDROID_PLATFORM=android-21', '-DANDROID_STL=c++_static', '-DCMAKE_BUILD_TYPE=Release', `-DCMAKE_SHARED_LINKER_FLAGS=${commonLink}`];
  if (selected === 'mmkv') configure.push('-DCMAKE_CXX_FLAGS=-DMMKV_STL_SHARED=0 -fvisibility=hidden -funwind-tables -fasynchronous-unwind-tables', '-DCMAKE_CXX_FLAGS_RELEASE=-O2 -DNDEBUG');
  else configure.push(`-DMIZAR_CAMERA_SOURCE=${path.join(source, 'camera-core/src/main/cpp')}`, `-DMIZAR_LIBYUV_SOURCE=${path.join(source, 'libyuv')}`, '-DCMAKE_CXX_FLAGS=-std=c++17 -O3 -flto -fPIC -fno-exceptions -fno-rtti -fomit-frame-pointer -fdata-sections -ffunction-sections');
  execFileSync(cmake, configure, { stdio: 'inherit' });
  execFileSync(cmake, ['--build', build, '--target', ...spec.libraries.map(name => name.slice(3, -3)), '-j', '4'], { stdio: 'inherit' });
  for (const library of spec.libraries) {
    const built = path.join(build, selected === 'mmkv' ? '' : 'camera', library), destination = path.join(output, 'jni', abi, library);
    await fsp.mkdir(path.dirname(destination), { recursive: true }); await fsp.copyFile(built, destination);
    execFileSync(strip, ['--strip-unneeded', destination]); // Compiler output only, never ELF header byte patches.
    const previous = inspectElf(path.join(reference, 'jni', abi, library), readelf), current = inspectElf(destination, readelf);
    const candidateLibraries = spec.libraries.map(name => name === library ? destination : path.join(build, selected === 'mmkv' ? '' : 'camera', name));
    const providers = inspectAndroidProviderSet(candidateLibraries, readelf, { ndk, abi, minSdk: 23, description: `${selected} same-version current ABI libraries and fixed NDK public Android API 23 system stub providers` });
    const comparison = compareElf(previous, current, providers);
    comparisons.push({ abi, library, previous, current, comparison });
    if (!comparison.compatible || comparison.addedExports.length) throw new Error(`Pinned JNI/ELF contract differs after recompiling ${abi}/${library}`);
  }
}
const unchanged32Bit = [];
for (const abi of abi32) for (const library of spec.libraries) {
  const original = path.join(reference, 'jni', abi, library); if (!fs.existsSync(original)) continue;
  const destination = path.join(output, 'jni', abi, library); await fsp.mkdir(path.dirname(destination), { recursive: true }); await fsp.copyFile(original, destination);
  unchanged32Bit.push({ abi, library, sha256: sha256(destination), sameOriginalBytes: sha256(destination) === sha256(original) });
}
const staging = await fsp.mkdtemp(path.join(output, 'aar-staging-')); execFileSync('unzip', ['-oq', originalAar, '-d', staging]);
for (const abi of abi64) for (const library of spec.libraries) await fsp.copyFile(path.join(output, 'jni', abi, library), path.join(staging, 'jni', abi, library));
const noticeDir = path.join(staging, 'META-INF/mizar/upstream'); await fsp.mkdir(noticeDir, { recursive: true });
await fsp.copyFile(path.join(root, 'scripts/upstream/android/mmkv-camera-NOTICE.md'), path.join(noticeDir, 'REBUILD-NOTICE.md'));
const ndkNotice = path.join(ndk, 'NOTICE');
if (!fs.existsSync(ndkNotice)) throw new Error('Missing actual NDK runtime license notice');
await fsp.copyFile(ndkNotice, path.join(noticeDir, `LICENSE-NDK-${spec.ndkVersion}.txt`));
if (selected === 'mmkv') await fsp.copyFile(path.join(source, 'LICENSE.TXT'), path.join(noticeDir, 'LICENSE-MMKV.txt'));
else { await fsp.copyFile(path.join(source, 'LICENSE-Camera.txt'), path.join(noticeDir, 'LICENSE-Camera.txt')); await fsp.copyFile(path.join(source, 'libyuv/LICENSE'), path.join(noticeDir, 'LICENSE-LibYUV.txt')); }
const untouchedEntries = originalEntries.filter(name => !name.endsWith('/') && !abi64.some(abi => spec.libraries.some(library => name === `jni/${abi}/${library}`)));
if (untouchedEntries.some(name => sha256(path.join(reference, name)) !== sha256(path.join(staging, name)))) throw new Error('AAR Java/resources/original 32-bit contents changed');
const aar = path.join(output, `${spec.artifact}-${spec.version}-mizar16k.aar`);
// Repack a fresh output, not a Maven cache replacement. Original Java, JNI
// declarations, resources and 32-bit native bytes are preserved exactly.
const temporaryAar = path.join(output, `${spec.artifact}-${spec.version}-mizar16k-${Date.now()}.aar`);
execFileSync('zip', ['-q', '-r', temporaryAar, '.'], { cwd: staging }); await fsp.rename(temporaryAar, aar);
const report = { passed: true, family: selected, version: spec.version, pin: pins[selected], ndkVersion: spec.ndkVersion, originalAar, originalAarSha256: spec.aarSha256,
  linkerFlags: commonLink, noSdkAlgorithmChanges: sourceVerification.unchanged, sourceVerification, noElfHeaderPatch: true, originalRelroPreserved: true, comparisons, unchanged32Bit,
  originalNonReplacedEntries: untouchedEntries.length, originalNonReplacedEntriesUnchanged: true, aar, aarSha256: sha256(aar),
  ndkRuntimeNotice: { file: ndkNotice, sha256: sha256(ndkNotice), archiveEntry: `META-INF/mizar/upstream/LICENSE-NDK-${spec.ndkVersion}.txt` },
  sourceMetadata: selected === 'camera' ? JSON.parse(fs.readFileSync(path.join(source, 'source-metadata.json'), 'utf8')) : { archiveSha256: pins.mmkv.archiveSha256, nativeBridgeSha256: sha256(path.join(source, 'Android/MMKV/mmkv/src/main/cpp/native-bridge.cpp')), coreSha256: sha256(path.join(source, 'Core/MMKV.cpp')) },
  evidenceLevel: 'same-version native source compilation, strict ELF/exports/dependencies and preserved AAR payload; not App/device runtime acceptance', timestamp: new Date().toISOString() };
await fsp.writeFile(path.join(output, 'report.json'), JSON.stringify(report, null, 2) + '\n');
console.log(JSON.stringify({ passed: report.passed, family: selected, aar, report: path.join(output, 'report.json'), libraries: comparisons.map(x => ({ abi: x.abi, library: x.library, strict16KiB: x.comparison.strict16KiB, exports: x.current.exports.length, sha256: x.current.sha256 })) }, null, 2));
