import { readFile, mkdir, writeFile } from 'node:fs/promises';
import { resolve, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { readAndroidRuntimeConfig, ANDROID_RUNTIME_ASSET } from '../toolchains/android-runtime/config.mjs';

export async function prepareAndroidRuntime(root, { check = false, configuration } = {}) {
  const plan = configuration ?? await readAndroidRuntimeConfig(root);
  const bytes = JSON.stringify(plan, null, 2) + '\n';
  const directory = resolve(root, '.generated/native/android-runtime');
  for (const relative of ['manifest.json', 'assets/' + ANDROID_RUNTIME_ASSET]) {
    const file = resolve(directory, relative);
    let previous;
    try { previous = await readFile(file, 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
    if (previous === bytes) continue;
    if (check) throw new Error('Android runtime configuration changed during build; rerun the native build');
    await mkdir(dirname(file), { recursive: true });
    await writeFile(file, bytes);
  }
  return plan;
}
if (process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url) {
  const args = process.argv.slice(2);
  if (args.some(arg => arg !== '--check')) throw new Error('Usage: prepare-android-runtime.mjs [--check]');
  const plan = await prepareAndroidRuntime(fileURLToPath(new URL('../', import.meta.url)), { check: args.includes('--check') });
  if (!args.includes('--check')) console.log('[Mizar] Android runtime: PrimJS main + ' + plan.javascriptEngine + ' background');
}
