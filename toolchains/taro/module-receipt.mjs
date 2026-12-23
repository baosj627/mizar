import { resolveModulePlan } from '../modules/config.mjs';

/** Keep the canonical, readable frontend receipt inside the compilation graph.
 * REPORT-stage package checks must account for its content and path before a
 * successful ready marker. The wrapper still rechecks the source fingerprint
 * after the compiler exits and publishes these same bytes for native staging.
 */
export class WechatModuleReceiptPlugin {
  constructor(plan) {
    const canonical = resolveModulePlan({ schema: plan?.schema, modules: plan?.enabled });
    if (JSON.stringify(plan) !== JSON.stringify(canonical)) throw new Error('[Mizar] Non-canonical frontend module receipt');
    this.receipt = JSON.stringify(plan, null, 2) + '\n';
  }

  apply(compiler) {
    compiler.hooks.thisCompilation.tap('MizarWechatModuleReceipt', compilation => {
      compilation.hooks.processAssets.tap({ name: 'MizarWechatModuleReceipt', stage: compiler.webpack.Compilation.PROCESS_ASSETS_STAGE_ADDITIONAL }, () => {
        if (compilation.errors.length) return;
        const name = 'mizar-modules.json', existing = compilation.getAsset(name);
        if (existing) {
          if (existing.source.source().toString() !== this.receipt) compilation.errors.push(new Error('[Mizar] Conflicting frontend module receipt asset'));
          return;
        }
        compilation.emitAsset(name, new compiler.webpack.sources.RawSource(this.receipt));
      });
    });
  }
}
