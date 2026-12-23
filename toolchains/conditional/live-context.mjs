import { readFile } from 'node:fs/promises';
import { createHash } from 'node:crypto';
import { pathToFileURL } from 'node:url';
import { conditionalBuildContext } from './build-context.mjs';
import { mayHaveConditionalDirectives, preprocessConditional } from './transform.mjs';

const configurations = new Map();

/** A dependency invalidation must refresh flag values, not reuse config's ESM cache. */
export async function liveConditionalContext(context, filename) {
  const source = await readFile(filename, 'utf8');
  if (mayHaveConditionalDirectives(source)
      && preprocessConditional(source, { filename, context })) throw new Error('Conditional directives are not supported in mizar.config.ts');
  const hash = createHash('sha256').update(source).digest('hex');
  let cached = configurations.get(filename);
  if (cached?.hash !== hash) {
    cached = { hash, configuration: import(pathToFileURL(filename).href + '?mizar_conditional=' + hash).then(module => module.default) };
    configurations.set(filename, cached);
  }
  return conditionalBuildContext(context.target, await cached.configuration, {
    NODE_ENV: context.mode, MIZAR_APP_PLATFORM: context.platform,
  });
}
