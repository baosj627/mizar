import { mkdir, writeFile, copyFile } from 'node:fs/promises';
import { spawnSync } from 'node:child_process';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

// Artwork is never redrawn here. macOS sips only scales and white-pads the
// canonical approved PNG. Generated resources are committed for every host,
// so ordinary builds do not need macOS or an image-processing dependency.
const root = fileURLToPath(new URL('..', import.meta.url));
const source = resolve(root, 'src/assets/brand/mizar-app-icon.png');
if (process.platform !== 'darwin') throw new Error('Brand export needs macOS sips. Existing generated resources can be built on any supported host.');

async function image(path, size, contentSize = size) {
  const destination = resolve(root, path);
  await mkdir(dirname(destination), { recursive: true });
  const args = ['-s', 'format', 'png', '--resampleHeightWidth', String(contentSize), String(contentSize), source, '--out', destination];
  let result = spawnSync('/usr/bin/sips', args, { encoding: 'utf8' });
  if (result.status !== 0) throw new Error(result.stderr || `Image export failed: ${path}`);
  if (contentSize !== size) {
    result = spawnSync('/usr/bin/sips', ['--padToHeightWidth', String(size), String(size), '--padColor', 'FFFFFF', destination], { encoding: 'utf8' });
    if (result.status !== 0) throw new Error(result.stderr || `Image padding failed: ${path}`);
  }
}
async function json(path, value) {
  const destination = resolve(root, path);
  await mkdir(dirname(destination), { recursive: true });
  await writeFile(destination, JSON.stringify(value, null, 2) + '\n');
}

for (const [density, size] of Object.entries({ mdpi: 48, hdpi: 72, xhdpi: 96, xxhdpi: 144, xxxhdpi: 192 })) {
  await image(`hosts/android/app/src/main/res/mipmap-${density}/ic_launcher.png`, size);
}
// The source artwork occupies 75% of its canvas. Padding its canvas to 85%
// keeps the actual mark inside Android's central 66% adaptive-icon safe zone.
await image('hosts/android/app/src/main/res/drawable-nodpi/mizar_icon_foreground.png', 432, 368);
await image('hosts/android/app/src/main/res/drawable-nodpi/mizar_launch_logo.png', 336);

const iosAssets = 'hosts/ios/Mizar/Assets.xcassets';
const iosIcons = [];
for (const [idiom, sizes] of Object.entries({
  iphone: { 20: [2, 3], 29: [2, 3], 40: [2, 3], 60: [2, 3] },
  ipad: { 20: [1, 2], 29: [1, 2], 40: [1, 2], 76: [1, 2], 83.5: [2] },
  'ios-marketing': { 1024: [1] }
})) {
  for (const [points, scales] of Object.entries(sizes)) {
    for (const scale of scales) {
      const pixels = Number(points) * scale;
      const filename = `icon-${pixels}.png`;
      await image(`${iosAssets}/AppIcon.appiconset/${filename}`, pixels);
      iosIcons.push({ idiom, size: `${points}x${points}`, scale: `${scale}x`, filename });
    }
  }
}
await json(`${iosAssets}/AppIcon.appiconset/Contents.json`, { images: iosIcons, info: { author: 'Mizar', version: 1 } });
const launchImages = [];
for (const scale of [1, 2, 3]) {
  const filename = `launch-logo@${scale}x.png`;
  await image(`${iosAssets}/LaunchLogo.imageset/${filename}`, 112 * scale);
  launchImages.push({ idiom: 'universal', scale: `${scale}x`, filename });
}
await json(`${iosAssets}/LaunchLogo.imageset/Contents.json`, { images: launchImages, info: { author: 'Mizar', version: 1 } });

await image('hosts/harmony/AppScope/resources/base/media/app_icon.png', 512);
await copyFile(resolve(root, 'hosts/harmony/AppScope/resources/base/media/app_icon.png'), resolve(root, 'hosts/harmony/entry/src/main/resources/base/media/app_icon.png'));
await image('toolchains/lynx/favicon.png', 64);
await image('toolchains/lynx/apple-touch-icon.png', 180);
// Optional mechanical transparent-mark export. Normal host builds use the
// committed result; set this path only when re-exporting approved artwork.
if (process.env.MIZAR_SHARP_MODULE) {
  const sharp = createRequire(import.meta.url)(process.env.MIZAR_SHARP_MODULE);
  await sharp(resolve(root, 'src/assets/brand/mizar-mark-source.png'))
    .trim().resize({ width: 512, withoutEnlargement: true }).png({ compressionLevel: 9 })
    .toFile(resolve(root, 'src/assets/brand/mizar-mark.png'));
}
console.log('[Mizar] Exported Android, iOS, HarmonyOS and H5 brand assets from src/assets/brand/mizar-app-icon.png.');
