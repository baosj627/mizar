import { spawn } from 'node:child_process';
import { rm } from 'node:fs/promises';
import { dirname, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  collectTypecheckFiles, contextLabel, createCheckContexts, createTypecheckPlans,
  parseCheckArguments, readConditionalConfiguration, writeTypecheckProjection,
} from '../toolchains/conditional/typecheck-projection.mjs';

const root = resolve(dirname(fileURLToPath(import.meta.url)), '..');

function run(command, args, { projection } = {}) {
  return new Promise((resolveRun, reject) => {
    const child = spawn(command, args, { cwd: root, stdio: projection ? ['inherit', 'pipe', 'pipe'] : 'inherit' });
    if (projection) {
      // Diagnostics retain the original line numbers and name the developer's
      // source, not a short-lived generated file removed when this pass exits.
      const rewrite = chunk => chunk.toString().replaceAll(projection + '/', root + '/')
        .replaceAll(relative(root, projection).replaceAll('\\', '/') + '/', '');
      child.stdout.on('data', chunk => process.stdout.write(rewrite(chunk)));
      child.stderr.on('data', chunk => process.stderr.write(rewrite(chunk)));
    }
    child.once('error', reject);
    child.once('exit', (code, signal) => code === 0 ? resolveRun() : reject(new Error(`[Mizar] Typecheck command failed (${signal || code}): ${args.join(' ')}`)));
  });
}

export async function typecheck(options = {}) {
  const configuration = await readConditionalConfiguration(root);
  const contexts = createCheckContexts({ ...options, defines: configuration.defines });
  await run(process.execPath, ['scripts/prepare-auto-imports.mjs', '--check']);
  await run(process.execPath, ['scripts/prepare-typecheck.mjs']);
  const { conditional, plans } = createTypecheckPlans(await collectTypecheckFiles(root), contexts);
  const compiler = resolve(root, 'node_modules/vue-tsc/bin/vue-tsc.js');
  if (!conditional) {
    // Ordinary projects retain the original two compiler passes. An explicitly
    // selected renderer needs only its own pass, without copying any source.
    const configs = options.target
      ? [['mp-weixin', 'mp-alipay'].includes(options.target) ? 'tsconfig.json' : 'tsconfig.lynx.json']
      : ['tsconfig.json', 'tsconfig.lynx.json'];
    for (const config of configs) await run(process.execPath, [compiler, '--noEmit', '-p', config]);
    return;
  }
  for (const plan of plans) {
    console.log(`[Mizar] Checking conditional source: ${plan.contexts.map(contextLabel).join(', ')}`);
    const directory = await writeTypecheckProjection(root, plan);
    try { await run(process.execPath, [compiler, '--noEmit', '-p', resolve(directory, plan.config)], { projection: directory }); }
    finally {
      // This exact fresh directory belongs only to this compiler invocation.
      await rm(directory, { recursive: true, force: true });
    }
  }
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try { await typecheck(parseCheckArguments(process.argv.slice(2))); }
  catch (error) { console.error(error.message); process.exitCode = 1; }
}
