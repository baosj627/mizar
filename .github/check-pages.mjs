// Only the freshly built public web site belongs in the Pages artifact.
import { readFileSync, readdirSync } from 'node:fs';
import { createHash } from 'node:crypto';
import { join, relative } from 'node:path';

const root = '_site';
const extensions = /\.(?:html|css|js|json|bundle|ttf|woff2?|svg|png|jpe?g|webp|md|txt|wasm|tflite|pdf)$/i;
const privateData = [
  /-----BEGIN [A-Z ]*PRIVATE KEY-----|github_pat_[\w]{32,}|gh[pousr]_[A-Za-z0-9]{28,}/,
  /\/(?:Users|Volumes)\/|[A-Z]:[\\/]+Users[\\/]+/i,
  /https?:\/\/(?:(?:localhost|127\.0\.0\.1):|192\.168\.|10\.\d+\.|172\.(?:1[6-9]|2\d|3[01])\.)/i,
  /\bwx[0-9a-f]{16}\b|AKIA[A-Z0-9]{16}|LTAI[A-Za-z0-9]{16,}/,
];

for (const item of readdirSync(root, { recursive: true, withFileTypes: true })) {
  const path = join(item.parentPath, item.name);
  if (item.name.startsWith('.') || item.isSymbolicLink()) throw Error('Hidden files and links are not publishable');
  if (item.isDirectory()) continue;
  if (!item.isFile() || !extensions.test(item.name) || /^(state|credentials|secrets|google-services|agconnect-services)\.json$/i.test(item.name)) {
    throw Error('Unexpected artifact file; review the site locally');
  }
  const file = relative(root, path).replaceAll('\\', '/');
  if (file.startsWith('docs/') && !/^docs\/(?:(?:[a-z0-9-]+\/)*index\.html|404\.html|search-index\.json|assets\/(?:client\.js|(?:styles|theme)\.css|mizar-mark\.png)|preview\/(?:[\w-]+\.(?:js|css)|favicon\.png|stories\.json|main\.web\.bundle|(?:assets|web-core|licenses)\/.+))$/.test(file)) {
    throw Error('Unexpected file in the documentation build');
  }
  let content = readFileSync(path, 'utf8');
  if (/^docs\/(?:guide\/[a-z0-9-]+\/index\.html|search-index\.json)$/.test(file)) {
    // Literal examples in the setup guide; keep all other checks, including H5, unchanged.
    content = content.replaceAll('/Users/你的用户名/Library/Android/sdk', '[mac-sdk]')
      .replaceAll('C:/Users/你的用户名/AppData/Local/Android/Sdk', '[win-sdk]')
      .replaceAll('http://127.0.0.1:4311/', '[dev-server]');
  }
  if (privateData.some(rule => rule.test(content))) throw Error('Potential private data; review the site locally');
}

// The demo and documentation are built on separate branches. Check the actual
// Pages artifact, including the independently pinned video permission.
const read = path => readFileSync(join(root, path), 'utf8');
for (const [entry, asset, url] of [
  ['index.html', 'runtime/web-startup.js', './runtime/web-startup.js'],
  ['runtime/web-startup.js', 'main.web.bundle', './main.web.bundle'],
  ['docs/preview/host.js', 'docs/preview/main.web.bundle', './main.web.bundle'],
]) {
  const revision = createHash('sha256').update(readFileSync(join(root, asset))).digest('hex').slice(0, 16);
  if (!read(entry).includes(url + '?v=' + revision)) throw Error('Stale preview reference in ' + entry);
}
const movie = 'https://mizar.sdjifeng.cn/media/mizar-intro-v1.mp4';
for (const file of ['main.web.bundle', 'docs/preview/main.web.bundle', 'docs/preview/host.js',
  'docs/components/widgets/video/index.html', 'docs/api/video/index.html']) {
  const content = read(file);
  if (!content.includes(movie) || /media\.w3\.org\/2010\/05\/sintel/i.test(content)) throw Error('Inconsistent sample video in ' + file);
}
