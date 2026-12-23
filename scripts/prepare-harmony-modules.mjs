import harmony from '../toolchains/modules/harmony.cjs';
import { resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
export async function prepareHarmonyModules(root, plan) { return harmony.prepareHarmonyModuleProjection(root, plan); }
export async function markHarmonyDependenciesInstalled(root) { return harmony.markHarmonyDependenciesInstalled(root); }
export function needsHarmonyDependencyInstall(root) { return harmony.needsHarmonyDependencyInstall(root); }
if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  console.log(JSON.stringify(await prepareHarmonyModules(resolve(fileURLToPath(new URL('../', import.meta.url)))), null, 2));
}
