// Official Linux Chromium Cronet package recipe. No full checkout acquisition,
// SDKmanager, global tools, device actions, app build, or local Maven publishing.
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { execFileSync, spawnSync } from 'node:child_process';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { base, lock, digest, assertRecipeBytes } from './cronet-source.mjs';
import { assertPinnedAar, verifyBuiltLibrary, verifyOriginalReader } from './cronet-verify.mjs';

const directory = path.dirname(fileURLToPath(import.meta.url));
const checkout = path.join(base, 'checkout/src'), output = path.join(base, 'output');
const run = (tool, args, options = {}) => execFileSync(tool, args, { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024, ...options }).trim();

export const gclientConfiguration = `solutions = [{
  "name": "src",
  "url": "${lock.chromium.repository}@${lock.chromium.commit}",
  "deps_file": "DEPS",
  "managed": False,
  "custom_deps": {},
  "custom_vars": {"checkout_configuration": "small"},
}]
target_os = ["android"]
`;

export function assertLinuxHost(platform = process.platform, arch = process.arch) {
  if (platform !== 'linux' || arch !== 'x64') throw new Error('Real Chromium Cronet rebuild requires Linux x86_64; no macOS cross-host, VM launch, or fake successful receipt');
}

export function inspectCronetNdkMetadata(ndk) {
  const readme = path.join(ndk, '../README.chromium');
  const pinned = lock.sources.find(row => row.file === 'third_party/android_toolchain/README.chromium');
  const bytes = fs.readFileSync(readme);
  if (!pinned || digest(bytes) !== pinned.sha256 || !/^Version:\s*r28\s*$/m.test(bytes.toString('utf8'))) throw new Error('Fixed Chromium Android NDK README/version source changed');
  let properties = null;
  try { properties = fs.readFileSync(path.join(ndk, 'source.properties'), 'utf8'); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  if (properties !== null && !/^Pkg.Revision\s*=\s*28\./m.test(properties)) throw new Error('Existing Android NDK package metadata does not match r28');
  return { properties, revisionSource: 'Exact Chromium README/config.gni source and actual fixed DEPS CIPD package/instance receipt; optional Pkg.Revision is not fabricated', readmeSha256: pinned.sha256 };
}

export function inspectCompilerRuntimeLicense(clangVersion, bytes) {
  // The actual Clang driver links its compiler-rt Android builtins even when
  // Cronet omits Chromium's explicit compiler_builtins config. Package the full
  // license from this compiler's exact LLVM revision, not merely a short notice.
  const commit = clangVersion.match(/\(https:\/\/chromium\.googlesource\.com\/(?:a\/)?external\/github\.com\/llvm\/llvm-project ([0-9a-f]{40})\)/)?.[1];
  if (commit !== lock.llvmRuntimeLicense.commit) throw new Error('Actual Clang LLVM full commit does not match the pinned compiler-rt license');
  assertRecipeBytes(lock.llvmRuntimeLicense.source, bytes);
  return { commit, source: lock.llvmRuntimeLicense.source.url, sha256: digest(bytes), bytes: bytes.length };
}

export function assertLocalBuildPatch(row, bytes) {
  if (row.patchSha256 && (!Buffer.isBuffer(bytes) || digest(bytes) !== row.patchSha256)) throw new Error('Fixed Cronet local-build patch changed');
}

export function runReaderBaseline(originalAar) {
  assertLinuxHost();
  const ndk = path.join(checkout, 'third_party/android_toolchain/ndk');
  inspectCronetNdkMetadata(ndk);
  return verifyOriginalReader({ originalAar, outputDirectory: output, ndk, readelf: '/usr/bin/readelf' });
}

export function buildPlan() {
  return { schema: 1, status: 'awaiting-linux-checkout', rebuilt: false, passed: false, host: 'linux-x64', chromiumTag: lock.chromium.tag, chromiumCommit: lock.chromium.commit, originalAarSha256: lock.aarSha256, checkout, gclientConfiguration, checkoutConfiguration: 'small', depotTools: lock.depotTools, output, minSdk: 23, abi: 'x86_64', unchangedAbis: ['arm64-v8a', 'armeabi-v7a', 'x86'], compiler: lock.chromium.clangRevision, ndkCipd: lock.chromium.ndkCipd, commands: [['python3', 'components/cronet/tools/cr_cronet.py', 'gn', '--release', '--x64', '-d', lock.build.output], ['third_party/ninja/ninja', '-C', lock.build.output, 'cronet_package', '-j' + lock.build.jobs]], autoAcquireFullCheckout: false, expectedWorkspaceBudget: 'Official Chromium Android instructions: at least 100 GB free and 8 GB RAM; practical cache/output headroom is larger, not measured here', scope: 'Source-verified build recipe only; not a compiler, package, device or release result' };
}

export function assertDependencyReceipts(expected, actual) {
  if (!expected || !actual || typeof expected !== 'object' || typeof actual !== 'object' || !Object.hasOwn(actual, 'src') || actual.src.rev !== lock.chromium.commit) throw new Error('Missing actual fixed Chromium dependency receipt');
  const gitDirectories = [];
  for (const [name, entry] of Object.entries(expected)) {
    if (!entry || typeof entry !== 'object') throw new Error('Malformed expected dependency receipt');
    if (typeof entry.rev === 'string' && /^[0-9a-f]{40}$/.test(entry.rev) && /^https:\/\//.test(entry.url)) {
      if (actual[name]?.rev !== entry.rev || actual[name]?.url !== entry.url) throw new Error('Checked out Git dependency differs from pinned DEPS: ' + name);
      if (name !== 'src') {
        if (!name.startsWith('src/') || name.split('/').some(part => !part || part === '..' || part === '.') || /[\\:\0]/.test(name)) throw new Error('Unsafe Git dependency location');
        gitDirectories.push(name);
      }
    }
  }
  const toolchain = Object.entries(actual).filter(([name]) => name.startsWith('src/third_party/android_toolchain/ndk')).map(([name, value]) => JSON.stringify({ name, value }));
  if (!toolchain.some(value => value.includes(lock.chromium.ndkCipd.package) && value.includes(lock.chromium.ndkCipd.instance))) throw new Error('Actual NDK CIPD instance is not the fixed Chromium DEPS toolchain');
  return gitDirectories;
}

function inspectDependencies(source) {
  const depot = path.join(base, 'depot_tools');
  if (fs.realpathSync(depot) !== depot || run('git', ['-C', depot, 'rev-parse', '--show-toplevel']) !== depot || run('git', ['-C', depot, 'rev-parse', 'HEAD']) !== lock.depotTools.commit || run('git', ['-C', depot, 'status', '--porcelain=v1', '--untracked-files=no'])) throw new Error('Use the fixed clean cache-local depot_tools checkout');
  if (digest(fs.readFileSync(path.join(depot, 'gclient.py'))) !== lock.depotTools.source.sha256) throw new Error('Fixed gclient source changed');
  if (fs.readFileSync(path.join(base, 'checkout/.gclient'), 'utf8').replaceAll('\r\n', '\n').trim() !== gclientConfiguration.trim()) throw new Error('Use the exact public fixed .gclient in --plan; only official checkout_configuration=small is permitted, no custom_deps/private variables');
  const expectedFile = path.join(output, 'deps-expected.json'), actualFile = path.join(output, 'deps-actual.json');
  const environment = { ...process.env, DEPOT_TOOLS_UPDATE: '0' };
  run(path.join(depot, 'gclient'), ['revinfo', '--output-json', expectedFile], { cwd: source, env: environment });
  run(path.join(depot, 'gclient'), ['revinfo', '--actual', '--output-json', actualFile], { cwd: source, env: environment });
  const expected = JSON.parse(fs.readFileSync(expectedFile, 'utf8')), actual = JSON.parse(fs.readFileSync(actualFile, 'utf8'));
  for (const name of assertDependencyReceipts(expected, actual)) {
    const file = path.join(base, 'checkout', name);
    if (fs.realpathSync(file) !== file || run('git', ['-C', file, 'status', '--porcelain=v1', '--untracked-files=no'])) throw new Error('Pinned dependency source is dirty or external: ' + name);
  }
  return { depotToolsCommit: lock.depotTools.commit, checkoutConfiguration: 'small', gclientSha256: digest(fs.readFileSync(path.join(base, 'checkout/.gclient'))), expected: { path: expectedFile, sha256: digest(fs.readFileSync(expectedFile)) }, actual: { path: actualFile, sha256: digest(fs.readFileSync(actualFile)) } };
}

function ensureCheckout() {
  const actual = fs.realpathSync(checkout);
  if (/\s/.test(actual)) throw new Error('Official Chromium checkout path must not contain whitespace');
  if (actual !== checkout || run('git', ['-C', actual, 'rev-parse', '--show-toplevel']) !== actual) throw new Error('Use only the isolated cache checkout/src; symlink/external working trees are not accepted');
  if (run('git', ['-C', actual, 'rev-parse', 'HEAD']) !== lock.chromium.commit) throw new Error('Chromium HEAD does not match fixed Cronet source revision');
  const allowed = new Map(lock.patches.map(row => [row.file, row]));
  const changed = execFileSync('git', ['-C', actual, 'status', '--porcelain=v1', '--untracked-files=no'], { encoding: 'utf8' }).trimEnd().split('\n').filter(Boolean);
  for (const line of changed) if (!/^ M /.test(line) || !allowed.has(line.slice(3))) throw new Error('Unexpected dirty Chromium source; preserve it and use a clean cache checkout');
  for (const row of lock.sources) {
    const bytes = fs.readFileSync(path.join(actual, row.file)), value = digest(bytes), patch = allowed.get(row.file);
    if (value !== row.sha256 && (!patch || value !== patch.patchedSha256)) throw new Error('Fixed Chromium build source changed: ' + row.file);
  }
  for (const row of lock.patches) {
    const patch = path.join(directory, row.patch);
    assertLocalBuildPatch(row, fs.readFileSync(patch));
    const file = path.join(actual, row.file), value = digest(fs.readFileSync(file));
    if (value === row.patchedSha256) continue;
    if (value !== row.pristineSha256) throw new Error('Unexpected source before precise Cronet patch');
    run('git', ['-C', actual, 'apply', '--check', patch]);
    run('git', ['-C', actual, 'apply', patch]);
    if (digest(fs.readFileSync(file)) !== row.patchedSha256) throw new Error('Cronet source patch result differs from locked hash');
  }
  return actual;
}

export function assertGeneratedReleaseArgs(text, expected) {
  const values = new Map();
  for (const line of text.split('\n')) {
    const match = line.match(/^\s*([A-Za-z0-9_]+)\s*=\s*("[^"\n]*"|true|false|\d+)\s*$/);
    if (match) { if (values.has(match[1])) throw new Error('Duplicate generated Cronet GN argument'); values.set(match[1], JSON.parse(match[2])); }
  }
  if (values.size !== Object.keys(expected).length || Object.entries(expected).some(([key, value]) => values.get(key) !== value)) throw new Error('Official Cronet generated Release arguments changed');
}

export function assertCronetLinkFlags(text) {
  const flags = text.split('\n').map(line => line.trim()).filter(Boolean);
  for (const flag of ['-Wl,-z,max-page-size=16384', '-Wl,-z,common-page-size=16384', '-Wl,-z,relro', '-Wl,-z,now']) if (!flags.includes(flag)) throw new Error('Actual Cronet link config is missing: ' + flag);
  // GNU -z noexecstack is a security flag, not the forbidden -z execstack.
  // Compare option tokens rather than accidentally matching its suffix.
  const forbidden = new Set(['norelro', 'execstack', 'common-page-size=4096', 'max-page-size=4096']);
  for (const flag of flags) {
    if (!flag.startsWith('-Wl,')) continue;
    const options = flag.slice(4).split(',');
    for (let index = 0; index < options.length - 1; index++) if (options[index] === '-z' && forbidden.has(options[index + 1])) throw new Error('Cronet link config weakens alignment/security: ' + options[index + 1]);
  }
  return flags;
}

export function buildCronet({ originalAar, jobs = lock.build.jobs } = {}) {
  assertLinuxHost();
  if (!originalAar || !Number.isInteger(jobs) || jobs < 1 || jobs > 32) throw new Error('Explicit pinned original --aar and integer --jobs 1..32 required');
  assertPinnedAar(originalAar);
  const source = ensureCheckout();
  const ndk = path.join(source, 'third_party/android_toolchain/ndk');
  const llvm = path.join(source, 'third_party/llvm-build/Release+Asserts');
  const clangStamp = fs.readFileSync(path.join(llvm, 'cr_build_revision'), 'utf8').trim().split(',')[0];
  if (clangStamp !== lock.chromium.clangRevision) throw new Error('Run the fixed Chromium DEPS hooks; Clang stamp does not match');
  const ndkMetadata = inspectCronetNdkMetadata(ndk);
  const gn = path.join(source, 'buildtools/linux64/gn'), ninja = path.join(source, 'third_party/ninja/ninja');
  // Chromium's exact CIPD NDK is deliberately cropped to sysroot/debugging
  // tools; its upstream install.sh does not include bin/llvm-readelf. This is
  // an independent read-only ELF inspector, never a substitute compiler/NDK.
  const readelf = '/usr/bin/readelf';
  for (const tool of [gn, ninja, readelf, path.join(llvm, 'bin/clang')]) fs.accessSync(tool, fs.constants.X_OK);
  const clangVersion = run(path.join(llvm, 'bin/clang'), ['--version']);
  const runtimeLicense = fs.readFileSync(path.join(base, 'recipe-source-llvm', lock.llvmRuntimeLicense.source.file));
  const runtimeLicenseReceipt = inspectCompilerRuntimeLicense(clangVersion, runtimeLicense);
  const readerVersion = run(readelf, ['--version']);
  if (!readerVersion.startsWith('GNU readelf ')) throw new Error('Actual guest GNU ELF reader is required');
  fs.mkdirSync(output, { recursive: true });
  const commands = [
    ['python3', 'components/cronet/tools/cr_cronet.py', 'gn', '--release', '--x64', '-d', lock.build.output],
    [ninja, '-C', lock.build.output, 'cronet_package', '-j' + jobs],
  ];
  // Invalidate any stale completed receipt before a new actual compiler run.
  const receipt = { schema: 1, passed: false, rebuilt: false, status: 'building', chromiumCommit: lock.chromium.commit, originalAarSha256: lock.aarSha256, abi: 'x86_64', abis: ['x86_64'], execution: { cwd: source, jobs, commands, buildJvm: { javaCmdMode: 'interpreted', flags: ['-Xint'], javacMode: 'interpreted', javacFlags: ['-J-Xint'], jniJavapMode: 'interpreted', jniJavapFlags: ['-J-Xint'], apiStaticJavapMode: 'interpreted', apiStaticJavapFlags: ['-J-Xint'], fixedDepsJdkUnchanged: true, directKotlincUnchanged: true } }, deviceAcceptance: false };
  const reportPath = path.join(output, 'report.json');
  fs.writeFileSync(reportPath, JSON.stringify(receipt, null, 2) + '\n');
  try {
    const dependencies = inspectDependencies(source);
    const readerBaseline = verifyOriginalReader({ originalAar, outputDirectory: output, ndk, readelf });
    const execute = (tool, args) => {
      const result = spawnSync(tool, args, { cwd: source, stdio: 'inherit', env: { ...process.env, DEPOT_TOOLS_UPDATE: '0' } });
      if (result.error || result.status !== 0) throw new Error('Official Cronet build command failed: ' + path.basename(tool));
    };
    execute(commands[0][0], commands[0].slice(1));
    const profilePath = 'infra/config/generated/builders/ci/android-cronet-x64-rel/gn-args.json';
    const profile = JSON.parse(fs.readFileSync(path.join(source, profilePath), 'utf8')).gn_args;
    assertGeneratedReleaseArgs(fs.readFileSync(path.join(source, lock.build.output, 'args.gn'), 'utf8'), profile);
    const linkFlags = run(gn, ['desc', lock.build.output, '//components/cronet/android:cronet', 'ldflags'], { cwd: source });
    assertCronetLinkFlags(linkFlags);
    execute(commands[1][0], commands[1].slice(1));
    const packageDirectory = path.join(source, lock.build.output, 'cronet');
    const built = path.join(packageDirectory, 'libs/x86_64', lock.library);
    const rootLibrary = path.join(source, lock.build.output, lock.library);
    if (digest(fs.readFileSync(built)) !== digest(fs.readFileSync(rootLibrary))) throw new Error('Official Cronet package DSO differs from actual compiler output');
    const licenseFile = path.join(packageDirectory, 'LICENSE');
    if (fs.statSync(licenseFile).size < 1024) throw new Error('Official Cronet generated dependency LICENSE is missing');
    const proof = verifyBuiltLibrary({ file: built, originalAar, originalFile: path.join(output, 'original/x86_64', lock.library), ndk, readelf });
    const destination = path.join(output, 'jni/x86_64', lock.library);
    fs.mkdirSync(path.dirname(destination), { recursive: true });
    fs.copyFileSync(built, destination);
    if (digest(fs.readFileSync(destination)) !== proof.sha256) throw new Error('Collected Cronet compiler output changed');
    const ndkNoticeFile = path.join(source, 'third_party/android_toolchain/NOTICE');
    const ndkNotice = fs.readFileSync(ndkNoticeFile);
    if (digest(ndkNotice) !== lock.sources.find(row => row.file === 'third_party/android_toolchain/NOTICE').sha256) throw new Error('Fixed complete Android toolchain notice changed');
    const jniZeroLicense = fs.readFileSync(path.join(source, 'third_party/jni_zero/LICENSE'));
    assertRecipeBytes(lock.sources.find(row => row.file === 'third_party/jni_zero/LICENSE'), jniZeroLicense);
    const notice = fs.readFileSync(path.join(directory, 'cronet-NOTICE.txt'), 'utf8') + '\n\n' + fs.readFileSync(licenseFile, 'utf8') + '\n\n===== Complete fixed Chromium Android toolchain NOTICE (including LLVM Exceptions) =====\n' + ndkNotice.toString('utf8') + '\n\n===== Complete compiler-rt LICENSE.TXT from actual Clang LLVM commit ' + runtimeLicenseReceipt.commit + ' =====\n' + runtimeLicense.toString('utf8') + '\n\n===== Complete fixed JNI Zero BSD license (Copyright 2023 The Chromium Authors) =====\n' + jniZeroLicense.toString('utf8');
    fs.writeFileSync(path.join(output, 'THIRD-PARTY-NOTICES.txt'), notice);
    const sources = lock.sources.map(row => ({ file: row.file, sha256: digest(fs.readFileSync(path.join(source, row.file))) }));
    const report = { ...receipt, family: 'cronet', status: 'source-built-verified', passed: true, rebuilt: true, host: { platform: process.platform, arch: process.arch, release: os.release() }, source: { tag: lock.chromium.tag, commit: lock.chromium.commit, depsSha256: sources.find(row => row.file === 'DEPS').sha256, sources, dependencies, patches: lock.patches.map(row => ({ file: row.file, patch: row.patch, sha256: digest(fs.readFileSync(path.join(directory, row.patch))), patchedSourceSha256: row.patchedSha256 })) }, toolchain: { clangRevision: clangStamp, clangVersion, llvmCommit: runtimeLicenseReceipt.commit, ndkCipd: lock.chromium.ndkCipd, ndkMetadata, gnSha256: digest(fs.readFileSync(gn)), ninjaSha256: digest(fs.readFileSync(ninja)), clangSha256: digest(fs.readFileSync(path.join(llvm, 'bin/clang'))), readelfSha256: digest(fs.readFileSync(readelf)), reader: { path: readelf, version: readerVersion, sha256: digest(fs.readFileSync(readelf)) }, readerBaseline }, args: profile, linkFlags: linkFlags.split('\n').map(line => line.trim()).filter(Boolean), target: 'cronet_package', reports: [{ ...proof, path: destination }], comparisons: [{ abi: 'x86_64', library: lock.library, previous: proof.previous, current: proof.current, comparison: proof.comparison }], notices: { path: path.join(output, 'THIRD-PARTY-NOTICES.txt'), sha256: digest(Buffer.from(notice)), officialGeneratedLicenseSha256: digest(fs.readFileSync(licenseFile)), androidToolchainNoticeSha256: digest(ndkNotice), compilerRuntimeLicense: runtimeLicenseReceipt, jniZeroLicenseSha256: digest(jniZeroLicense) }, unchanged: { arm64OriginalSha256: lock.originalLibraries['arm64-v8a'], originalJavaAnd32BitPreservationRequiredAtPublisher: true, publisherExecutedByThisRecipe: false }, scope: 'Actual Linux official Cronet package compiler output, strict ELF and API23 static ABI provider closure; no host package, Android device, store or release acceptance' };
    fs.writeFileSync(reportPath, JSON.stringify(report, null, 2) + '\n');
    return report;
  } catch (error) {
    fs.writeFileSync(reportPath, JSON.stringify({ ...receipt, status: 'failed', error: error.message }, null, 2) + '\n');
    throw error;
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    const args = process.argv.slice(2);
    if (args.length === 1 && args[0] === '--plan') console.log(JSON.stringify(buildPlan(), null, 2));
    else {
      const baselineOnly = args[0] === '--reader-baseline';
      const selected = baselineOnly ? args.slice(1) : args;
      const options = {}; for (let index = 0; index < selected.length; index += 2) {
        if (!['--aar', '--jobs'].includes(selected[index]) || !selected[index + 1] || Object.hasOwn(options, selected[index])) throw new Error('Usage: cronet-build.mjs --plan OR [--reader-baseline] --aar pinned.aar [--jobs 2]');
        options[selected[index]] = selected[index + 1];
      }
      if (baselineOnly) {
        if (options['--jobs'] !== undefined) throw new Error('Reader-only baseline does not accept compiler jobs');
        const result = runReaderBaseline(options['--aar']); console.log(JSON.stringify({ readerBaselinePassed: result.readerBaselinePassed, rebuilt: false, report: path.join(output, 'reader-baseline.json') }));
      } else {
        const report = buildCronet({ originalAar: options['--aar'], jobs: options['--jobs'] === undefined ? lock.build.jobs : Number(options['--jobs']) });
        console.log(JSON.stringify({ passed: report.passed, rebuilt: report.rebuilt, report: path.join(output, 'report.json') }));
      }
    }
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
