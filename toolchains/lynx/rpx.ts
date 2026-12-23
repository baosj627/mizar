import { resolve } from 'node:path';
import type { RsbuildPlugin } from '@lynx-js/rspeedy';
import { mizarRpxPostcss } from '../styles/rpx-postcss.mjs';
export function pluginMizarRpx(root = process.cwd(), includeWidth = 750): RsbuildPlugin {
  return {
    name: 'mizar:rpx',
    pre: ['rsbuild:vue', 'lynx:vue'],
    setup(api) {
      // Rspeedy omits tools.postcss from its public schema. The official
      // Rsbuild plugin hook installs it before CSS/Sass rules are constructed,
      // so VueLynx also clones the same post-Sass loader to its main thread.
      api.modifyRsbuildConfig((config, { mergeRsbuildConfig }) => mergeRsbuildConfig(config, {
        tools: { postcss: { postcssOptions: { plugins: [mizarRpxPostcss({ includeWidth, nativeSpacing: process.env.MIZAR_BUILD_TARGET === 'app' })] } } },
      }));
      api.modifyBundlerChain(chain => {
        chain.module.rule('mizar:rpx-sfc').test(/\.vue$/).include.add(root).end().exclude.add(/node_modules/).end()
          .enforce('pre').use('mizar:rpx-sfc').loader(resolve(root, 'toolchains/styles/sfc-rpx-loader.mjs')).options({ root, includeWidth });
      });
    },
  };
}
