import fs from 'node:fs';
import { resolve, relative, dirname, isAbsolute, sep } from 'node:path';
import { spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import JSON5 from 'json5';
import localSigning from './harmony-local-signing.cjs';
import signingTools from './harmony-signing-tools.cjs';
import { readZipEntry } from './zip-read.mjs';

const controls = /[\u0000-\u001f\u007f-\u009f]/;
const failure = message => new Error(`Harmony direct signing ${message}`);

function ordinaryFile(filename, maximum = 1024 * 1024 * 1024) {
  if (typeof filename !== 'string' || !isAbsolute(filename) || controls.test(filename)) throw failure('input is invalid');
  let stat;
  try { stat = fs.lstatSync(filename); } catch { /* Never expose a sensitive input filename. */ }
  if (!stat?.isFile() || stat.isSymbolicLink() || stat.nlink !== 1 || !stat.size || stat.size > maximum) {
    throw failure('input must be an ordinary bounded nonempty file');
  }
  return filename;
}

function isWithin(root, file) {
  const local = relative(root, file);
  return !!local && local !== '..' && !local.startsWith(`..${sep}`) && !isAbsolute(local);
}

const { signerEnvironment, resolveHarmonySigningTools: tools } = signingTools;
export const resolveHarmonySigningJava = signingTools.resolveHarmonySigningJava;

function compatibleVersion(plan) {
  let profile;
  try {
    const file = ordinaryFile(resolve(plan.cwd, 'build-profile.json5'), 1024 * 1024);
    profile = JSON5.parse(fs.readFileSync(file, 'utf8'));
  } catch { throw failure('SDK compatibility configuration is invalid'); }
  const products = profile?.app?.products?.filter(item => item?.name === plan.profile);
  if (!Array.isArray(products) || products.length !== 1) throw failure('SDK compatibility product is missing or duplicate');
  const value = products[0].compatibleSdkVersion;
  const api = typeof value === 'number' ? value : typeof value === 'string' ? Number(value.match(/\((\d+)\)$/)?.[1]) : NaN;
  if (!Number.isSafeInteger(api) || api < 1 || api > 1000) throw failure('SDK compatibility version is invalid');
  return api;
}

function checkedRun(run, command, args, options, action) {
  let result;
  try { result = run(command, args, { ...options, shell: false, stdio: 'pipe', encoding: 'utf8', maxBuffer: 8 * 1024 * 1024, timeout: 180000 }); }
  catch { throw failure(`${action} failed`); }
  if (result?.status !== 0 || result.error) {
    let category = '';
    if (action.startsWith('official SDK ')) {
      const output = String(result?.stdout || '') + '\n' + String(result?.stderr || '');
      if (/Unrecognized (?:option|VM option)|UnsupportedClassVersionError/i.test(output)) category = ' (Java launcher compatibility)';
      else if (/keystore password was incorrect|cannot recover key|UnrecoverableKeyException/i.test(output)) category = ' (keystore credentials)';
      else if (/CertificateException|CertPathValidatorException|signature verification failed/i.test(output)) category = ' (certificate or profile validation)';
    }
    throw failure(`${action} failed${category}`);
  }
  return result;
}

// Official Java launcher @argument-file quoting: no shell, recursive file
// expansion or password in OS argv. Reject controls rather than accepting an
// ambiguous escape. The file lives only in an owned 0700 temporary directory.
function argumentText(args) {
  return args.map(value => {
    if (typeof value !== 'string' || controls.test(value)) throw failure('argument is invalid');
    return '"' + value.replace(/[\\"]/g, '\\$&') + '"';
  }).join('\n') + '\n';
}

/** Runs only after the caller has produced its owned unsigned HAP. Never builds
 * or installs a package. Synthetic tests may replace providers/process runner. */
export async function signHarmonyLocalArtifact(root, plan, dependencies = {}) {
  if (plan?.platform !== 'harmony' || !['app', 'explorer'].includes(plan.profile)) throw failure('native product is invalid');
  const signing = (dependencies.resolveDirectHarmonySigning || localSigning.resolveDirectHarmonySigning)(root, plan.profile, { environment: plan.environment || process.env });
  if (!signing) return { signed: false };
  if (signing.bundleId !== plan.bundleId) throw failure('bundle does not match the selected product');
  const { material } = signing;
  let projectRoot, host;
  try { projectRoot = fs.realpathSync(root); host = fs.realpathSync(plan.cwd); }
  catch { throw failure('host directory is invalid'); }
  if (!isWithin(projectRoot, host)) throw failure('host must belong to this workspace');
  const expected = resolve(plan.cwd, `.generated/mizar-entry/build/${plan.profile}/outputs/${plan.profile}/entry-${plan.profile}-signed.hap`);
  if (plan.source !== expected) throw failure('output is not the owned selected HAP');
  const unsigned = expected.replace(/-signed\.hap$/, '-unsigned.hap');
  ordinaryFile(unsigned);
  try { if (!isWithin(host, fs.realpathSync(dirname(unsigned)))) throw failure('output directory is external'); }
  catch { throw failure('output directory must belong to the selected host'); }
  try { fs.lstatSync(expected); ordinaryFile(expected); }
  catch (error) { if (error.code !== 'ENOENT') throw failure('existing output must be an ordinary owned file'); }
  const environment = signerEnvironment(plan.environment || process.env);
  const { java, jar } = (dependencies.resolveTools || tools)(environment);
  const api = dependencies.compatibleVersion ? dependencies.compatibleVersion(plan) : compatibleVersion(plan);
  if (!Number.isSafeInteger(api) || api < 1 || api > 1000) throw failure('SDK compatibility version is invalid');
  const run = dependencies.run || spawnSync;
  try {
    const metadata = readZipEntry(unsigned, 'module.json', { maxBytes: 1048576 });
    if (JSON.parse(metadata.toString('utf8'))?.app?.bundleName !== signing.bundleId) throw new Error();
  } catch { throw failure('unsigned package bundle does not match the selected product'); }
  let temporary;
  try {
    temporary = fs.mkdtempSync(resolve(dirname(expected), '.mizar-sign-'));
    fs.chmodSync(temporary, 0o700);
    const staged = resolve(temporary, 'signed.hap'), argumentFile = resolve(temporary, 'sign.args');
    const arguments_ = ['--disable-@files', '-jar', jar, 'sign-app', '-mode', 'localSign', '-keyAlias', material.keyAlias,
      '-keyPwd', material.keyPassword, '-keystorePwd', material.storePassword, '-appCertFile', material.certpath,
      '-profileFile', material.profile, '-profileSigned', '1', '-inFile', unsigned, '-signAlg', material.signAlg,
      '-keystoreFile', material.storeFile, '-outFile', staged, '-compatibleVersion', String(api)];
    fs.writeFileSync(argumentFile, argumentText(arguments_), { mode: 0o600, flag: 'wx' });
    const signed = checkedRun(run, java, ['@' + argumentFile], { cwd: temporary, env: environment }, 'official SDK sign-app');
    if (!/\bsign-app\s+success\b/i.test(signed.stdout + signed.stderr)) throw failure('official SDK did not confirm sign-app');
    ordinaryFile(staged);
    const certificate = resolve(temporary, 'verified.cer'), profile = resolve(temporary, 'verified.p7b');
    const verified = checkedRun(run, java, ['-jar', jar, 'verify-app', '-inFile', staged,
      '-outCertChain', certificate, '-outProfile', profile], { cwd: temporary, env: environment }, 'official SDK verify-app');
    if (!/\bverify-app\s+success\b/i.test(verified.stdout + verified.stderr)) throw failure('official SDK did not confirm verify-app');
    ordinaryFile(certificate, 16 * 1024 * 1024); ordinaryFile(profile, 16 * 1024 * 1024);
    const hash = file => createHash('sha256').update(fs.readFileSync(file)).digest('hex');
    if (hash(profile) !== hash(ordinaryFile(material.profile, 16 * 1024 * 1024))) throw failure('verified package profile differs from the selected profile');
    // Retain the old signed output until all verification has really succeeded.
    fs.renameSync(staged, expected);
    return { signed: true, verified: true, source: expected };
  } catch (error) {
    if (error?.message?.startsWith('Harmony direct signing ')) throw error;
    throw failure('could not complete safely');
  } finally {
    if (temporary) {
      try { fs.rmSync(temporary, { recursive: true, force: true }); }
      catch { throw failure('private temporary files could not be removed'); }
    }
  }
}
