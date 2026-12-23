import { resolve } from 'node:path';
import type { RsbuildPlugin } from '@lynx-js/rspeedy';
import type { ConditionalContext } from '../conditional/transform.mjs';

export function pluginMizarConditional(root: string, context: ConditionalContext): RsbuildPlugin {
  return {
    name: 'mizar:conditional',
    // Pre-loaders execute right-to-left. Register this rule after the source
    // readers, so inactive imports/templates disappear before their parsers run.
    pre: ['mizar:auto-import', 'mizar:rpx'],
    setup(api) {
      api.modifyBundlerChain(chain => {
        const rule = chain.module.rule('mizar:conditional').test(/\.(?:vue|[cm]?[jt]sx?|css|scss|sass)$/).enforce('pre');
        for (const directory of ['src', 'packages', 'plugins', 'toolchains']) rule.include.add(resolve(root, directory));
        rule.exclude.add(/node_modules/);
        rule.use('mizar:conditional').loader(resolve(root, 'toolchains/conditional/loader.mjs')).options({ context, configurationFile: resolve(root, 'mizar.config.ts') });
      });
    },
  };
}
