/** 分享路径沿用 mz.navigateTo 的逻辑路由；禁止外链或绕过已注册分包页面。 */
export function resolveWechatSharePath(url: string, routes: Readonly<Record<string, string>>): string {
  if (typeof url !== 'string') throw new TypeError('Share path must be a registered absolute page URL');
  const suffix = url.search(/[?#]/);
  const path = suffix < 0 ? url : url.slice(0, suffix);
  if (!/^\/[A-Za-z0-9_-]+(?:\/[A-Za-z0-9_-]+)*$/.test(path)) throw new TypeError('Share path must be a registered absolute page URL');
  const physical = Object.prototype.hasOwnProperty.call(routes, path) ? routes[path] : Object.values(routes).includes(path) ? path : undefined;
  if (!physical) throw new TypeError('Share path must name an included WeChat page');
  return physical + (suffix < 0 ? '' : url.slice(suffix));
}
