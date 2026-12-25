import { createHash } from 'node:crypto';
import { createReadStream } from 'node:fs';
import { copyFile, lstat, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { basename, dirname, resolve } from 'node:path';
import { archiveArtifact } from './native-artifact.mjs';
import { auditAndroidApk } from './upstream/android/verify.mjs';
import { verifyAndroidIdentity, verifyAndroidSigners } from './verify-android-identity.mjs';
import { openZipArchive } from './zip-read.mjs';

const targets = ['armeabi-v7a', 'arm64-v8a'];
export function androidArmOutputs(metadata, { bundleId, profile, configuration }) {
  const variant = profile + (configuration === 'release' ? 'Release' : 'Debug');
  if (metadata?.artifactType?.type !== 'APK' || metadata.applicationId !== bundleId || metadata.variantName !== variant ||
      !Array.isArray(metadata.elements) || metadata.elements.length !== targets.length) throw new Error('Expected two ARM APK outputs for ' + variant);
  const [first] = metadata.elements;
  return targets.map(abi => {
    const item = metadata.elements.find(entry => entry?.filters?.length === 1 &&
      entry.filters[0]?.filterType === 'ABI' && entry.filters[0].value === abi);
    if (!item || !/^[a-z0-9_.-]+\.apk$/i.test(item.outputFile) || !item.outputFile.includes(abi)) throw new Error('Missing or invalid ARM APK: ' + abi);
    if (!Number.isSafeInteger(item.versionCode) || item.versionCode < 1 || item.versionCode !== first.versionCode ||
        item.versionName !== first.versionName) throw new Error('ARM APK versions differ');
    return { abi, artifact: item.outputFile, versionCode: item.versionCode, versionName: item.versionName };
  });
}

// Without the optional source rebuild index, still check the actual Debug
// contents. A package name or an AGP filename is not proof of its ABI.
async function inspectDebugApk(apk, abi) {
  const zip = openZipArchive(apk, { maxEntries: 65534 });
  const libraries = zip.entries.filter(name => /^lib\/.*\.so$/.test(name));
  if (!libraries.length || libraries.some(name => !name.startsWith('lib/' + abi + '/'))) throw new Error('Invalid native libraries for ' + abi);
  const hash = createHash('sha256');
  for await (const chunk of createReadStream(apk)) hash.update(chunk);
  return { apkSha256: hash.digest('hex'), sourceBundleSha256: createHash('sha256').update(zip.read('assets/main.lynx.bundle')).digest('hex') };
}

export async function archiveAndroidArmApks(plan, { modulePlan, rustPlugins = [], index, signal }) {
  const { platform, profile, configuration, bundleId, signing, environment } = plan;
  const release = configuration === 'release';
  if (platform !== 'android' || basename(plan.output) !== 'arm' || (release && !index)) throw new Error('Invalid ARM APK archive plan or missing Release index');
  const outputs = androidArmOutputs(JSON.parse(await readFile(plan.source, 'utf8')), plan);
  const parent = dirname(plan.output);
  await mkdir(parent, { recursive: true });
  const temporary = await mkdtemp(resolve(parent, '.arm-'));
  try {
    const stage = resolve(temporary, 'arm');
    await mkdir(stage);
    const artifacts = [];
    const sourceBundleSha256 = createHash('sha256').update(await readFile(resolve(plan.cwd, '../../dist/app/main.lynx.bundle'))).digest('hex');
    for (const output of outputs) {
      signal?.throwIfAborted();
      const { abi, artifact } = output;
      const source = resolve(dirname(plan.source), artifact), apk = resolve(stage, artifact);
      if (!(await lstat(source)).isFile()) throw new Error('Missing regular APK: ' + artifact);
      await copyFile(source, apk);
      const packageIdentity = verifyAndroidIdentity(apk, bundleId, environment);
      const signers = signing === 'unsigned' ? [] : verifyAndroidSigners(apk, environment);
      if (artifacts.length && signers.join() !== artifacts[0].signers.join()) throw new Error('ARM APK signatures differ');
      const audit = index ? auditAndroidApk(apk, { abi, plan: modulePlan, release, index }) : await inspectDebugApk(apk, abi);
      if (audit.sourceBundleSha256 !== sourceBundleSha256) throw new Error('ARM APK frontend differs from staged bundle');
      const nativeAudit = index ? 'native-audit-' + abi + '.json' : null;
      if (index) await writeFile(resolve(stage, nativeAudit), JSON.stringify({ ...audit, artifact }, null, 2) + '\n');
      artifacts.push({ ...output, packageIdentity, signers, apkBytes: (await lstat(apk)).size, apkSha256: audit.apkSha256,
        nativeAudit, strict16KiB: audit.strict16KiB ?? null, remaining: audit.remaining });
    }
    await writeFile(resolve(stage, 'build-info.json'), JSON.stringify({ platform, profile, configuration, bundleId, signing,
      sourceBundleSha256, modules: modulePlan, rustPlugins, artifacts, deviceAcceptance: false }, null, 2) + '\n');
    signal?.throwIfAborted();
    // Only replace a previously verified pair after BOTH packages pass.
    await archiveArtifact(stage, parent, true);
    return artifacts;
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}
