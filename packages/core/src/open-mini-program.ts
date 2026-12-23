import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { MizarAdapter, MizarErrorCode, MizarTarget, OpenURLOptions, SystemOpenResult } from './types.ts';

export interface OpenMiniProgramOptions {
  provider: 'alipay' | 'weixin';
  /** 支付宝小程序 AppID；微信小程序使用 gh_ 开头的原始 ID，而不是 wx 开头的 AppID。 */
  appid: string;
  /** 目标发布包的页面路径，分包需含分包目录；参数单独放 query。省略时打开首页。 */
  path?: string;
  /** encodeURIComponent(JSON.stringify({...}))；展开后由目标页面 options.key 读取。 */
  query?: string;
  /** 仅微信：0 正式版（默认），1 开发版，2 体验版。 */
  miniProgramType?: 0 | 1 | 2;
}

type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
interface MiniProgramDependencies {
  target: MizarTarget;
  openURL(options: OpenURLOptions): Promise<SystemOpenResult>;
  supportsOpenURL(): boolean;
  launchWeixinMiniProgram?: MizarAdapter['launchWeixinMiniProgram'];
}
const invalid = (message: string): never => { throw new MizarError('INVALID_ARGUMENT', message, { operation: 'openMiniProgram' }); };

/** 不使用 URLSearchParams/浏览器全局，保留 +、%、中文和嵌套 JSON 的值。 */
function pageQuery(value: unknown): string {
  if (value === undefined || value === '') return '';
  if (typeof value !== 'string') return invalid('query must be an encodeURIComponent-encoded JSON object');
  try {
    const object: unknown = JSON.parse(decodeURIComponent(value));
    if (!object || typeof object !== 'object' || Array.isArray(object)) return invalid('query must encode a JSON object');
    return Object.entries(object).map(([key, item]) => {
      if (!key) return invalid('query parameter names must not be empty');
      const text = typeof item === 'string' ? item : JSON.stringify(item);
      return encodeURIComponent(key) + '=' + encodeURIComponent(text);
    }).join('&');
  } catch {
    // 编码/JSON 解析错误不回显可能包含订单信息的原始参数。
    return invalid('query must be a valid encodeURIComponent-encoded JSON object');
  }
}

function snapshotOptions(input: OpenMiniProgramOptions) {
  let fields: Record<string, unknown>;
  try { fields = sandboxFields(input, ['provider', 'appid', 'path', 'query', 'miniProgramType']); }
  catch { return invalid('Invalid openMiniProgram options'); }
  const { provider, appid } = fields;
  if (provider !== 'alipay' && provider !== 'weixin') return invalid('provider must be alipay or weixin');
  if (typeof appid !== 'string' || appid.length > 64 || /\s/.test(appid) || !(provider === 'weixin' ? /^gh_[a-z0-9]+$/i : /^\d+$/).test(appid)) {
    return invalid(provider === 'weixin' ? 'WeChat requires the gh_ original ID, not the wx AppID' : 'Alipay requires a numeric mini-program AppID string');
  }
  const rawPath = fields.path ?? '';
  if (typeof rawPath !== 'string' || /[\s\u0000-\u001f\u007f\\?#:]/.test(rawPath)) return invalid('path must be a mini-program page path without query or fragment');
  const path = rawPath.replace(/^\/+/, '');
  try { encodeURIComponent(path); } catch { return invalid('path must contain valid Unicode'); }
  const query = pageQuery(fields.query);
  const miniProgramType = fields.miniProgramType ?? 0;
  if (miniProgramType !== 0 && miniProgramType !== 1 && miniProgramType !== 2) return invalid('miniProgramType must be 0, 1 or 2');
  const wechatPath = path + (query ? '?' + query : '');
  if (provider === 'weixin' && wechatPath.length > 1024) return invalid('WeChat page path and query exceed 1024 characters');
  return { provider, appid, path, query, wechatPath, miniProgramType: miniProgramType as 0 | 1 | 2 };
}

/** 只完成一次显式交接，不保存订单、不自动重试，也不把打开结果当作支付结果。 */
export function createOpenMiniProgramAPI(dependencies: MiniProgramDependencies, run: Runner, assertActive: () => void) {
  function supported(provider: 'alipay' | 'weixin') {
    return dependencies.target === 'lynx' && (provider === 'alipay' ? dependencies.supportsOpenURL() : typeof dependencies.launchWeixinMiniProgram === 'function');
  }
  return {
    querySupport(query: string): boolean | undefined {
      assertActive();
      if (query === 'openMiniProgram') return supported('alipay') || supported('weixin');
      if (query === 'openMiniProgram.provider.alipay') return supported('alipay');
      if (query === 'openMiniProgram.provider.weixin') return supported('weixin');
      return undefined;
    },
    async openMiniProgram(input: OpenMiniProgramOptions): Promise<SystemOpenResult> {
      assertActive();
      const options = snapshotOptions(input);
      return run('openMiniProgram', 'SYSTEM_ERROR', async () => {
        assertActive();
        if (dependencies.target !== 'lynx') throw new MizarError('UNSUPPORTED', 'openMiniProgram currently supports App runtimes only');
        if (options.provider === 'alipay') {
          const url = 'alipays://platformapi/startapp?appId=' + encodeURIComponent(options.appid)
            + (options.path ? '&page=' + encodeURIComponent(options.path) : '')
            + (options.query ? '&query=' + encodeURIComponent(options.query) : '');
          const result = await dependencies.openURL({ url });
          assertActive();
          if (result?.opened !== true) throw new MizarError('SYSTEM_ERROR', 'The system did not accept the Alipay handoff');
        } else {
          if (typeof dependencies.launchWeixinMiniProgram !== 'function') throw new MizarError('UNSUPPORTED', 'The host cannot launch this mini-program');
          const result = await dependencies.launchWeixinMiniProgram({ userName: options.appid, path: options.wechatPath, miniProgramType: options.miniProgramType });
          assertActive();
          const launched = result && typeof result === 'object' ? Object.getOwnPropertyDescriptor(result, 'launched') : undefined;
          if (!launched || !('value' in launched) || launched.value !== true) throw new MizarError('SYSTEM_ERROR', 'The host did not accept the mini-program handoff');
        }
        return { opened: true };
      });
    },
  };
}
