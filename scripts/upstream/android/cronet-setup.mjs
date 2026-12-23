// Print the complete fixed upstream acquisition/Ubuntu setup recipe. Execution
// of clone/sync/hooks/installation belongs to the explicit isolated Linux run.
// This tool itself can only print a plan, create the strict cache .gclient, or
// perform a read-only package simulation against the real guest APT metadata.
import fs from 'node:fs';
import path from 'node:path';
import { execFileSync } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import { root, base, lock, digest } from './cronet-source.mjs';
import { assertLinuxHost, gclientConfiguration } from './cronet-build.mjs';

export const systemDependencyFlags = ['--no-syms', '--no-arm', '--no-chromeos-fonts', '--no-backwards-compatible'];
const depot = path.join(base, 'depot_tools'), source = path.join(base, 'checkout/src');

export function setupPlan() {
  return { schema: 1, executed: false, rebuilt: false, host: 'linux-x64', checkoutConfiguration: 'small', prohibited: ['VM launch by this script', 'host/global installation', 'private HOME/SSH/account mounts', 'custom_deps removals', 'moving Chromium HEAD', 'app product builds'], filesystem: { repositoryRoot: root, cacheRoot: base, sourceDirectory: source, requirement: 'Keep the source/DEPS/output on guest case-sensitive Linux storage, ideally ext4 on the external sparse data disk, not slow shared macOS source files. The cache may be a mount point, not a symlink outside this root. Checkout path has no whitespace.' }, bootstrapPackages: ['ca-certificates', 'git', 'python3', 'python3-venv', 'curl', 'sudo', 'lsb-release', 'file', 'unzip', 'zip', 'xz-utils', 'patch', 'nodejs'], commands: [
    { step: 'fixed depot_tools shallow commit', cwd: root, argv: ['git', 'init', depot] },
    { step: 'public origin', cwd: root, argv: ['git', '-C', depot, 'remote', 'add', 'origin', lock.depotTools.repository] },
    { step: 'only pinned depot_tools commit', cwd: root, argv: ['git', '-C', depot, '-c', 'protocol.version=2', 'fetch', '--depth=1', '--no-tags', 'origin', lock.depotTools.commit] },
    { step: 'detached tooling commit', cwd: root, argv: ['git', '-C', depot, 'checkout', '--detach', 'FETCH_HEAD'] },
    { step: 'only fixed Chromium release tag; no moving HEAD/history', cwd: root, argv: ['git', '-c', 'protocol.version=2', 'clone', '--depth=1', '--single-branch', '--branch', lock.chromium.tag, lock.chromium.repository, source] },
    { step: 'verify exact Chromium commit', cwd: root, argv: ['git', '-C', source, 'rev-parse', 'HEAD'], expectedStdout: lock.chromium.commit },
    { step: 'strict official small .gclient, never overwrite a different config', cwd: root, argv: ['node', 'scripts/upstream/android/cronet-setup.mjs', '--write-gclient'] },
    { step: 'pinned Android DEPS acquisition without histories/hooks', cwd: source, argv: [path.join(depot, 'gclient'), 'sync', '--nohooks', '--no-history', '--jobs=2'], env: { DEPOT_TOOLS_UPDATE: '0', PATH_ADD_LAST: depot } },
    { step: 'real guest package simulation; no package install', cwd: root, argv: ['node', 'scripts/upstream/android/cronet-setup.mjs', '--system-deps-plan'] },
    { step: 'root-authorized guest-only official dependency installation', cwd: source, argv: ['python3', 'build/install-build-deps.py', ...systemDependencyFlags, '--no-prompt'], note: 'The official installer uses sudo/apt in the guest; inspect the package simulation and disk budget first. No sdkmanager licenses or host apt/Homebrew action.' },
    { step: 'official version-fixed generated tool/runtime hooks', cwd: source, argv: [path.join(depot, 'gclient'), 'runhooks', '--jobs=2'], env: { DEPOT_TOOLS_UPDATE: '0', PATH_ADD_LAST: depot } },
    { step: 'build with actual Linux/DEPS/ABI gates', cwd: root, argv: ['node', 'scripts/upstream/android/cronet-build.mjs', '--aar', path.join(base, 'inputs/cronet-embedded-143.7445.0.aar'), '--jobs', '2'] }
  ], prerequisites: { minimumOfficialRamGiB: 8, minimumOfficialFreeDiskGB: 100, guestSparseDiskGiB: 350, diskPeakMeasured: false, durationMeasured: false, sourceAcquisitionMinimumBudgetIsNotGuaranteedPeak: true }, shrinkScope: 'Official small condition excludes instrumented Linux test libs and seven JetStream/Speedometer benchmark repos; all Cronet/QUIC/TLS/HTTP3 implementation, official package tests/license/dependency checks, Android SDK/JDK/Clang/NDK and both original legacy ABIs remain' };
}

export function writeGclient() {
  assertLinuxHost();
  const file = path.join(base, 'checkout/.gclient');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  if (fs.realpathSync(path.dirname(file)) !== path.dirname(file) || /\s/.test(file)) throw new Error('Strict Chromium cache must be a case-sensitive mounted directory without external symlinks/whitespace');
  if (fs.existsSync(file)) {
    if (fs.readFileSync(file, 'utf8').replaceAll('\r\n', '\n').trim() !== gclientConfiguration.trim()) throw new Error('Different existing .gclient preserved; review it before adopting the fixed public small config');
  } else fs.writeFileSync(file, gclientConfiguration, { flag: 'wx' });
  return { file, sha256: digest(fs.readFileSync(file)), checkoutConfiguration: 'small', syncExecuted: false, hooksExecuted: false };
}

export function systemDependencyPlan() {
  assertLinuxHost();
  const installer = path.join(source, 'build/install-build-deps.py');
  const pinned = lock.sources.find(row => row.file === 'build/install-build-deps.py');
  if (!pinned || digest(fs.readFileSync(installer)) !== pinned.sha256) throw new Error('Fixed official Ubuntu dependency installer is missing or changed');
  // Import the exact official package-list logic, but never call main(),
  // apt_update(), install_packages(), fonts or locale mutation routines.
  const program = 'import importlib.util,json,sys\nspec=importlib.util.spec_from_file_location("cronet_ubuntu_deps",sys.argv[1])\nm=importlib.util.module_from_spec(spec)\nspec.loader.exec_module(m)\no=m.parse_args(json.loads(sys.argv[2]))\nm.check_lsb_release()\nm.check_distro(o)\nm.check_architecture()\nprint(json.dumps(m.package_list(o)))\n';
  const packages = JSON.parse(execFileSync('python3', ['-c', program, installer, JSON.stringify(systemDependencyFlags)], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }));
  if (!Array.isArray(packages) || packages.length < 1 || packages.some(name => typeof name !== 'string' || !/^[A-Za-z0-9+._:-]+(?:=[A-Za-z0-9+.:~_-]+)?$/.test(name))) throw new Error('Malformed official guest package list');
  const simulation = execFileSync('apt-get', ['--simulate', 'install', ...packages], { encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 });
  const download = simulation.match(/Need to get ([^\n]+) of archives\./)?.[1] ?? null;
  const disk = simulation.match(/After this operation, ([^\n]+) of additional disk space will be used\./)?.[1] ?? null;
  const result = { schema: 1, scope: 'Actual isolated guest APT metadata plus fixed official Chromium package list; read-only simulation, not installation or compiler evidence', installed: false, rebuilt: false, installerSha256: pinned.sha256, installerFlags: systemDependencyFlags, packageNames: packages, downloadSummary: download, diskSummary: disk, summariesAvailable: download !== null && disk !== null, simulation };
  fs.mkdirSync(path.join(base, 'output'), { recursive: true });
  fs.writeFileSync(path.join(base, 'output/system-deps-plan.json'), JSON.stringify(result, null, 2) + '\n');
  return result;
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  try {
    if (process.argv.length !== 3) throw new Error('Usage: cronet-setup.mjs --plan | --write-gclient | --system-deps-plan');
    const action = process.argv[2];
    if (action === '--plan') console.log(JSON.stringify(setupPlan(), null, 2));
    else if (action === '--write-gclient') console.log(JSON.stringify(writeGclient()));
    else if (action === '--system-deps-plan') { const result = systemDependencyPlan(); console.log(JSON.stringify({ installed: false, packages: result.packageNames.length, downloadSummary: result.downloadSummary, diskSummary: result.diskSummary, report: path.join(base, 'output/system-deps-plan.json') })); }
    else throw new Error('Unknown Cronet setup action');
  } catch (error) { console.error(error.message); process.exitCode = 1; }
}
