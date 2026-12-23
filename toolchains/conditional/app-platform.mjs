// Shared by the project CLI and the IDE launcher before any compiler or device is started.
export const appPlatforms = Object.freeze(['android', 'ios', 'harmony']);

export function parseConditionalPlatform(target, args = [], environment = process.env, mode = 'build') {
  if (args[0] === '--') args = args.slice(1); // pnpm forwards the script separator.
  const invalidArgs = args.length !== 0 && (args.length !== 2 || args[0] !== '--platform');
  const platform = args[1] ?? (target === 'app' ? environment.MIZAR_APP_PLATFORM : undefined);
  if (target === 'app' && mode === 'dev' && (invalidArgs || !appPlatforms.includes(platform))) {
    throw new Error('App 页面服务需要指定平台（--platform android|ios|harmony）。例如：pnpm dev:app --platform android，也可设置 MIZAR_APP_PLATFORM。');
  }
  if (invalidArgs) throw new Error('Only --platform android|ios|harmony is supported');
  if (platform !== undefined && (target !== 'app' || !appPlatforms.includes(platform))) throw new Error('--platform accepts android|ios|harmony for App builds only');
  return platform;
}
