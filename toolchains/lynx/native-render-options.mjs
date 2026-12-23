/** 仅 App 使用新渲染路径；H5 不受 App 环境开关影响。 */
export function nativeRenderOptions(target, env = process.env) {
  if (target !== 'lynx') return { mode: 'standard', startup: false, enableIFR: false, enableElementTemplates: false };
  const mode = env.MIZAR_APP_RENDER_MODE || 'templates';
  if (!['standard', 'templates', 'ifr'].includes(mode)) throw new Error('MIZAR_APP_RENDER_MODE 只能是 standard、templates 或 ifr');
  return { mode, startup: mode === 'ifr', enableIFR: mode === 'ifr', enableElementTemplates: mode !== 'standard' };
}
