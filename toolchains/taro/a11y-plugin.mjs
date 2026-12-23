import path from 'node:path';
import { WEAPP_A11Y_COMPONENTS } from './a11y-components.mjs';

/** Official platform method/template extension; never patches the installed compiler/dependency. */
export default function mizarWeappAccessibility(ctx) {
  ctx.registerMethod({
    name: 'onSetupClose',
    fn(program) {
      if (program.platform !== 'weapp') return;
      if (!program.template || typeof program.template.mergeComponents !== 'function') {
        throw new Error('Mizar accessibility requires the supported Taro template extension.');
      }
      program.template.mergeComponents(ctx, WEAPP_A11Y_COMPONENTS);
      // Template attribute aliases and runtime hydration aliases MUST be identical.
      // Platform bootstrap first merges WeChat attributes; our same patch runs before pages mount.
      const runtime = path.join(ctx.paths.appPath, 'toolchains/taro/a11y-runtime.ts');
      program.runtimePath = [...(Array.isArray(program.runtimePath) ? program.runtimePath : [program.runtimePath]), runtime];
    },
  });
}
