import { common, Want } from '@kit.AbilityKit';
import BuildProfile from 'BuildProfile';
import { parseMizarDevelopmentBundle } from './MizarDevelopmentBundlePolicy';
import { MizarDevelopmentCache, MIZAR_DEVELOPMENT_CACHE_URL } from './MizarDevelopmentCache';

/** Debug-only process-local entry. Release always ignores development Wants. */
export class MizarDevelopmentBundle {
  private static launchedURL: string = '';
  private static cache: MizarDevelopmentCache = new MizarDevelopmentCache();
  private static cachedAvailable: boolean = false;
  private static cachedRequest: string = '';
  static capture(want: Want): void {
    const value = want.parameters?.mizar_dev_url;
    MizarDevelopmentBundle.launchedURL = typeof value === 'string' ? parseMizarDevelopmentBundle(value, BuildProfile.DEBUG) : '';
  }
  static attach(context: common.UIAbilityContext): void {
    if (!BuildProfile.DEBUG) return;
    MizarDevelopmentBundle.cache.attach(context);
    // The fetcher verifies the bytes before handing them to Lynx. Don't decode
    // a whole previous bundle here, especially when launching a new CLI build.
    MizarDevelopmentBundle.cachedRequest = '';
    MizarDevelopmentBundle.cachedAvailable = MizarDevelopmentBundle.cache.hasCandidate();
  }
  static url(): string {
    if (!BuildProfile.DEBUG) return 'main.lynx.bundle';
    if (MizarDevelopmentBundle.launchedURL.length > 0) return MizarDevelopmentBundle.launchedURL;
    // A normal icon launch is local-first. Never wait for yesterday's port.
    if (MizarDevelopmentBundle.cachedAvailable) return MIZAR_DEVELOPMENT_CACHE_URL;
    return BuildProfile.MIZAR_DEV_BUNDLE_URL.length > 0 ? BuildProfile.MIZAR_DEV_BUNDLE_URL : 'main.lynx.bundle';
  }
  static owns(url: string): boolean {
    return BuildProfile.DEBUG && url === MizarDevelopmentBundle.url() && /^https?:\/\//.test(url);
  }
  static isCachedURL(url: string): boolean { return BuildProfile.DEBUG && url === MIZAR_DEVELOPMENT_CACHE_URL; }
  static readCached(requestURL: string): ArrayBuffer | undefined {
    if (!BuildProfile.DEBUG) return undefined;
    const binary = MizarDevelopmentBundle.cache.read();
    MizarDevelopmentBundle.cachedAvailable = binary !== undefined;
    if (binary !== undefined) MizarDevelopmentBundle.cachedRequest = requestURL;
    return binary;
  }
  static stage(url: string, binary: ArrayBuffer): void {
    if (!MizarDevelopmentBundle.owns(url)) return;
    MizarDevelopmentBundle.cachedRequest = '';
    MizarDevelopmentBundle.cache.stage(url, binary);
  }
  static confirm(url: string): void {
    if (MizarDevelopmentBundle.owns(url)) MizarDevelopmentBundle.cache.confirm(url);
  }
  static fallback(url: string): string {
    if (!MizarDevelopmentBundle.owns(url) && !MizarDevelopmentBundle.isCachedURL(url)) return '';
    MizarDevelopmentBundle.cache.discard();
    if (!MizarDevelopmentBundle.isCachedURL(url) && MizarDevelopmentBundle.cachedRequest !== url && MizarDevelopmentBundle.cachedAvailable) return MIZAR_DEVELOPMENT_CACHE_URL;
    return 'main.lynx.bundle';
  }
}
