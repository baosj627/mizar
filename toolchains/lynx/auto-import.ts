import { resolve } from 'node:path';
import type { RsbuildPlugin } from '@lynx-js/rspeedy';

/**
 * Insert facade imports before Vue compiles the SFC. Both Lynx thread layers
 * need the same source bindings; a post-render transform would be too late for
 * main-thread import discovery and Vue's template binding metadata.
 */
export function pluginMizarAutoImport(root = process.cwd()): RsbuildPlugin {
  return {
    name: 'mizar:auto-import',
    pre: ['rsbuild:vue', 'lynx:vue'],
    setup(api) {
      api.modifyBundlerChain(chain => {
        chain.module.rule('mizar:auto-import')
          .test(/\.(?:vue|ts|js|mjs)$/)
          .include.add(resolve(root, 'src')).end()
          .enforce('pre')
          .use('mizar:auto-import')
          .loader(resolve(root, 'toolchains/auto-import/loader.mjs'))
          .options({ root });
      });
    },
  };
}
