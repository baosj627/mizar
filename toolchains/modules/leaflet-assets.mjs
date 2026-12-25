import { resolve } from 'node:path';

// 选点页使用经典脚本。保留 CSS 和默认图标的相对路径，不发布开发版、ESM 副本或源码映射。
const runtimeFiles = [
  'leaflet.js', 'leaflet.css',
  'images/layers.png', 'images/layers-2x.png',
  'images/marker-icon.png', 'images/marker-icon-2x.png', 'images/marker-shadow.png',
];
const assets = [
  ...runtimeFiles.map(name => ({ from: './node_modules/leaflet/dist/' + name, file: 'leaflet/' + name })),
  { from: './node_modules/leaflet/LICENSE', file: 'leaflet-LICENSE.txt' },
];

export const leafletWebCopies = assets.map(({ from, file }) => ({ from, to: 'local-map/' + file }));

export function leafletStageSources(root) {
  return assets.map(({ from, file }) => ({ path: resolve(root, from), file }));
}
