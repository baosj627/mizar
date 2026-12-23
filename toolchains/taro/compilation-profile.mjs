/** A small runtime for device preview is independent of the business environment.
 * Keep NODE_ENV/MIZAR_ENVIRONMENT and the wrapper's --watch untouched: only the
 * mini-program compiler uses production optimizations. Full debug is opt-in.
 */
export function taroMiniCompilationOptions(environment = process.env) {
  const debug = environment.NODE_ENV !== 'production' && environment.MIZAR_MINI_DEBUG === '1';
  return { mode: debug ? 'development' : 'production', enableSourceMap: debug };
}

/** Taro CLI replaces config.mini.mode using --watch. Set the runner profile at
 * its supported pre-build hook, before minimizers/loaders are constructed. */
export default function mizarMiniCompilationProfile(ctx) {
  ctx.registerMethod({
    name: 'onBuildInit',
    fn(program) {
      if (!['weapp', 'alipay'].includes(program.platform)) return;
      Object.assign(program.config, taroMiniCompilationOptions(process.env));
      if (program.config.isWatch) console.log(program.config.mode === 'production'
        ? '[Mizar] 紧凑开发编译：保留源码监听和开发接口环境，启用压缩，不输出 source map。完整调试可设置 MIZAR_MINI_DEBUG=1。'
        : '[Mizar] 完整调试编译：保留可读代码和 source map，包体不作为发行或真机预览限额验收。');
    },
  });
}
