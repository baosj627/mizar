// 维护原始 32pt 矢量轮廓。仅改图时需要 librsvg；构建/运行不依赖系统字体或 SVG 解码器。
// node scripts/render-dock-glyphs.mjs 会输出 packages/ui/src/dock-glyph-images.ts 的内容。
import { execFileSync } from 'node:child_process';
const shapes = {
  share: '<path d="M11.5 12H9.2A2.8 2.8 0 0 0 6.4 14.8v10.6a2.8 2.8 0 0 0 2.8 2.8h13.6a2.8 2.8 0 0 0 2.8-2.8V14.8a2.8 2.8 0 0 0-2.8-2.8h-2.3M16 19V3.8m-4.7 4.7L16 3.8l4.7 4.7"/>',
  scan: '<path d="M11.3 4.8h-4a2.6 2.6 0 0 0-2.6 2.6v3.9m16-6.5h4a2.6 2.6 0 0 1 2.6 2.6v3.9m0 9.4v3.9a2.6 2.6 0 0 1-2.6 2.6h-4m-9.4 0h-4a2.6 2.6 0 0 1-2.6-2.6v-3.9m4.5-4.7h13.6"/>',
  chat: '<path d="M28 14.9c0 5.8-5.3 10.1-12 10.1-1.6 0-3.1-.2-4.7-.7L5 27l1.5-6C4.8 19.3 4 17.2 4 14.9 4 9.2 9.4 4.8 16 4.8S28 9.2 28 14.9Z"/><g stroke="none" fill="#202329"><circle cx="10.9" cy="15" r="1.25"/><circle cx="16" cy="15" r="1.25"/><circle cx="21.1" cy="15" r="1.25"/></g>',
  'edit-pen': '<path d="m6 24.7 1.2-6.3L20.9 4.7a2.3 2.3 0 0 1 3.2 0L26 6.6a2.3 2.3 0 0 1 0 3.2L12.3 23.5 6 24.7Zm12.7-17.8 5.1 5.1M5.2 27.8h21.6"/>',
  bell: '<path d="M5.7 23.5c2.2-2.7 2.8-4.5 2.8-10.1a7.5 7.5 0 0 1 15 0c0 5.6.6 7.4 2.8 10.1H5.7ZM12.7 26.4a3.7 3.7 0 0 0 6.6 0M16 3.5v2"/>',
  setting: '<path d="m13.3 4.2.6-1.1h4.2l1.1 3.1 2 .8 3-1.3 2.9 3-1.3 2.9.9 2.1 3 1.1v4.1l-3.1 1.1-.8 2 1.3 2.9-2.9 3-3-1.3-2 .8-1.1 3.1h-4.2l-1.1-3.1-2-.8-3 1.3-2.9-3L6.2 22l-.8-2-3.1-1.1v-4.1l3-1.1.9-2.1-1.3-2.9 2.9-3 3 1.3 2-.8.5-2Z" transform="translate(1.3 .4) scale(.92)"/><circle cx="16" cy="16" r="4.3"/>',
  home: '<path d="m3.7 14.4 10.8-10a2.2 2.2 0 0 1 3 0l10.8 10m-3.4-2v12.7a2.2 2.2 0 0 1-2.2 2.2h-4.5v-8.5h-4.4v8.5H9.3a2.2 2.2 0 0 1-2.2-2.2V12.4"/>',
  'file-text': '<path d="M18.5 3.8H8.9a2.3 2.3 0 0 0-2.3 2.3v19.8a2.3 2.3 0 0 0 2.3 2.3h14.2a2.3 2.3 0 0 0 2.3-2.3V10.7l-6.9-6.9Zm-.1.4v6.6h6.6M11.5 16.4h9m-9 5h7"/>',
};
const banner = '// 由 scripts/render-dock-glyphs.mjs 生成；仅 Dock 使用，96×96 透明 PNG 对应 @3x。';
const generated = Object.entries(shapes).map(([name, path]) => {
  const svg = '<svg xmlns="http://www.w3.org/2000/svg" width="32" height="32" viewBox="0 0 32 32"><g fill="none" stroke="#202329" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round">' + path + '</g></svg>';
  const bytes = execFileSync('rsvg-convert', ['-w', '96', '-h', '96'], { input: svg });
  return "  '" + name + "': 'data:image/png;base64," + bytes.toString('base64') + "',";
});
process.stdout.write([banner, 'export const dockGlyphImages = {', ...generated, '} as const;', ''].join('\n'));
