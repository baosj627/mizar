import { bundleManager, common } from '@kit.AbilityKit';

export interface MizarAppBaseInfoData {
  platform: string;
  appId: string | null;
  appName: string | null;
  appVersion: string | null;
  appVersionCode: string | null;
}

export class MizarAppBaseInfoError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}

function actualText(value: string | undefined): string | null {
  return typeof value === 'string' && value.length > 0 ? value : null;
}

/** Installed host metadata, never the framework storage namespace or a build constant. */
export class MizarAppBaseInfo {
  private context: common.UIAbilityContext;
  private isDisposed: () => boolean;

  constructor(context: common.UIAbilityContext, isDisposed: () => boolean) {
    this.context = context;
    this.isDisposed = isDisposed;
  }

  private active(): void {
    if (this.isDisposed()) throw new MizarAppBaseInfoError('SYSTEM_ERROR', 'Application metadata is unavailable.');
  }

  async get(json: string): Promise<MizarAppBaseInfoData> {
    this.active();
    let args: Object;
    try { args = JSON.parse(json) as Object; }
    catch (_) { throw new MizarAppBaseInfoError('INVALID_ARGUMENT', 'Application metadata requires an empty object.'); }
    if (!args || typeof args !== 'object' || Array.isArray(args) || Object.keys(args).length > 0) {
      throw new MizarAppBaseInfoError('INVALID_ARGUMENT', 'Application metadata requires an empty object.');
    }

    let info: bundleManager.BundleInfo;
    try { info = await bundleManager.getBundleInfoForSelf(bundleManager.BundleFlag.GET_BUNDLE_INFO_WITH_APPLICATION); }
    catch (_) { throw new MizarAppBaseInfoError('SYSTEM_ERROR', 'Application metadata could not be read.'); }
    this.active();
    if (!info || typeof info !== 'object' || Array.isArray(info)) {
      throw new MizarAppBaseInfoError('SYSTEM_ERROR', 'Application metadata could not be read.');
    }

    let appName: string | null = null;
    const labelId = info.appInfo?.labelId;
    if (typeof labelId === 'number' && Number.isSafeInteger(labelId) && labelId > 0) {
      try { appName = actualText(await this.context.resourceManager.getStringValue(labelId)); }
      catch (_) { appName = null; }
    }
    this.active();
    const code = info.versionCode;
    return {
      platform: 'harmony',
      appId: actualText(info.name),
      appName: appName,
      appVersion: actualText(info.versionName),
      appVersionCode: typeof code === 'number' && Number.isSafeInteger(code) && code >= 0 ? String(code) : null
    };
  }
}
