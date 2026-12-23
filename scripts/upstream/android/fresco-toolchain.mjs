// Explicit local cache acquisition only. Never invokes sdkmanager, accepts a
// license prompt, changes global SDK settings or installs into a user's SDK.
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createHash } from 'node:crypto';
import { spawnSync } from 'node:child_process';
const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../../..');
const lock = JSON.parse(fs.readFileSync(new URL('./fresco-lock.json', import.meta.url), 'utf8'));
const selected = lock.ndk.archives[process.platform];
if (!selected) throw new Error('No fixed upstream NDK archive for this OS');
const cache = path.join(root, '.cache/upstream/android'), archives = path.join(cache, 'fresco-archives'), tools = path.join(cache, 'tools');
const archive = path.join(archives, selected.file), target = path.join(tools, lock.ndk.directory);
fs.mkdirSync(archives, { recursive: true }); fs.mkdirSync(tools, { recursive: true });
function run(command, args) { const r = spawnSync(command, args, { stdio: 'inherit' }); if (r.status !== 0) throw new Error(command + ' failed'); }
if (!fs.existsSync(archive) || fs.statSync(archive).size !== selected.bytes) run('curl', ['-fL', '--retry', '2', '--connect-timeout', '20', '--max-time', '900', '--continue-at', '-', selected.url, '-o', archive]);
const bytes = fs.readFileSync(archive);
if (bytes.length !== selected.bytes || createHash('sha1').update(bytes).digest('hex') !== selected.sha1 || selected.sha256 && createHash('sha256').update(bytes).digest('hex') !== selected.sha256) throw new Error('Official NDK archive size/checksum differs; stop without extraction');
if (!fs.existsSync(path.join(target, 'source.properties'))) run('unzip', ['-q', archive, '-d', tools]);
if (fs.readFileSync(path.join(target, 'source.properties'), 'utf8').match(/Pkg.Revision\s*=\s*([^\n]+)/)?.[1] !== lock.ndk.version) throw new Error('Unexpected extracted NDK revision');
const report = { ...selected, version: lock.ndk.version, publisherChecksumSource: 'https://dl.google.com/android/repository/repository2-3.xml', sha256: createHash('sha256').update(bytes).digest('hex'), target, globalSDKChanged: false, acceptedLicenseTerms: false };
fs.writeFileSync(path.join(archives, `${lock.ndk.directory}-acquisition.json`), JSON.stringify(report, null, 2));
console.log(JSON.stringify(report, null, 2));
