type InputOptions = { type?: unknown; password?: unknown };
type InputAttrs = Record<string, unknown>;

/** 同一小程序进程只探测一次；未知系统保留平台默认，不猜测 Android。 */
export function createAlipayAndroidInputProbe(env: () => unknown, system: () => unknown): () => boolean {
  let result: boolean | undefined;
  return () => {
    if (result !== undefined) return result;
    result = false;
    try {
      if (env() !== 'ALIPAY') return result;
      const info = system() as { platform?: unknown; system?: unknown } | null;
      const platform = typeof info?.platform === 'string' ? info.platform.trim().toLowerCase() : '';
      // platform 明确为 iOS / devtools 等时，不能被模拟器的 system 字段覆盖。
      result = platform ? platform === 'android'
        : typeof info?.system === 'string' && /^android(?:\s|$)/i.test(info.system.trim());
    } catch { /* 获取失败也保留默认输入模式，不在每次渲染时重复查询。 */ }
    return result;
  };
}

function plainText(input: InputOptions): boolean {
  return (input.type === undefined || input.type === 'text')
    && (input.password === undefined || input.password === false);
}
function explicitMode(attrs: InputAttrs): boolean {
  return ['enableNative', 'enable-native', 'alwaysSystem', 'always-system', 'controlled']
    .some(key => attrs[key] !== undefined && attrs[key] !== null);
}

/** 每个输入实例独立选择；密码显示切换不能意外开启另一个输入引擎。 */
export function createAlipayTextInputMode(android: () => boolean) {
  let compatible: boolean | undefined;
  return (attrs: InputAttrs, input: InputOptions): InputAttrs => {
    if (compatible === undefined) compatible = plainText(input) && !explicitMode(attrs) && android();
    // 后续主动改成密码/数字或显式指定模式时退出；本实例不再自动重入。
    if (!plainText(input) || explicitMode(attrs)) compatible = false;
    return compatible ? { ...attrs, enableNative: false } : attrs;
  };
}
