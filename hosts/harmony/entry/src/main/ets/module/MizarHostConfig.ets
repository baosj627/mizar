import { common } from '@kit.AbilityKit';
import { util, url } from '@kit.ArkTS';
import BuildProfile from 'BuildProfile';
export interface MizarInlineSegment { offset: number; size: number; sha256: string }
export interface HostConfiguration {
  schema?: number;
  bundleBaseURL?: string;
  bundleRevision?: number;
  builtinSha?: string;
  inlineSegments?: MizarInlineSegment[];
  appId?: string;
  environment?: string;
}
export class MizarHostConfig {
  static configuration(context: common.UIAbilityContext | undefined): HostConfiguration {
    if (!context || BuildProfile.MIZAR_HOST_VARIANT.toString() !== 'app') return {};
    try {
      const bytes = context.resourceManager.getRawFileContentSync('mizar-host-config.json');
      if (bytes.byteLength < 1 || bytes.byteLength > 32 * 1024) return {};
      const value = JSON.parse(new util.TextDecoder().decodeWithStream(bytes)) as HostConfiguration;
      if (!value || typeof value !== 'object' || Array.isArray(value) || value.schema !== 1 || typeof value.appId !== 'string' || value.appId.length === 0 || typeof value.environment !== 'string' || value.environment.length === 0 || Object.keys(value).some((key: string): boolean => !['schema', 'bundleBaseURL', 'bundleRevision', 'builtinSha', 'inlineSegments', 'appId', 'environment'].includes(key))) return {};
      return value;
    } catch (_) { return {}; }
  }
  static bundleBaseURL(context: common.UIAbilityContext | undefined): string {
    if (!context || BuildProfile.MIZAR_HOST_VARIANT.toString() !== 'app' || BuildProfile.DEBUG && BuildProfile.MIZAR_DEV_BUNDLE_URL.length > 0) return '';
    try {
      const config = MizarHostConfig.configuration(context);
      const value = config.bundleBaseURL;
      if (typeof value !== 'string' || value.length > 4096 || /[\s\0\\]/.test(value)) return '';
      const parsed = url.URL.parseURL(value);
      if (parsed.protocol !== 'https:' || !parsed.hostname || parsed.username || parsed.password || parsed.search || parsed.hash || /(?:^|\/)\.\.(?:\/|$)/.test(parsed.pathname)) return '';
      return value.endsWith('/') ? value : `${value}/`;
    } catch (_) { return ''; }
  }
}
