// Integration API based on the Apache-2.0 Lynx official sample; rewritten for
// Mizar's single bundled resource and explicit build-owned development URL.
import { LynxResourceRequest, LynxTemplateResourceFetcher, TemplateProviderResult } from '@lynx/lynx';
import { common } from '@kit.AbilityKit';
import { AsyncCallback, BusinessError } from '@ohos.base';
import http from '@ohos.net.http';
import { MizarBundleUpdater } from '../module/MizarBundleUpdater';
import { MizarDevelopmentBundle } from '../module/MizarDevelopmentBundle';
import { MIZAR_DEVELOPMENT_BUNDLE_LIMIT } from '../module/MizarDevelopmentCache';

class TemplateError extends Error implements BusinessError {
  code: number = 1;
  constructor(message: string) { super(message); }
}

export class MizarTemplateFetcher extends LynxTemplateResourceFetcher {
  private readonly abilityContext: common.UIAbilityContext;
  constructor(abilityContext: common.UIAbilityContext) {
    super();
    this.abilityContext = abilityContext;
  }

  fetchTemplate(request: LynxResourceRequest, callback: AsyncCallback<TemplateProviderResult, void>): void {
    if (MizarDevelopmentBundle.isCachedURL(request.url)) {
      const cached = MizarDevelopmentBundle.readCached(request.url);
      if (cached !== undefined) callback(undefined, { binary: cached });
      else callback(new TemplateError('Development cache is unavailable.'), { binary: undefined });
      return;
    }
    if (request.url === 'main.lynx.bundle') {
      try {
        const updated = MizarBundleUpdater.shared().dataForBuiltinBundleRequest();
        if (updated !== undefined) { callback(undefined, { binary: updated }); return; }
        this.abilityContext.resourceManager.getRawFileContent(request.url)
          .then((bytes: Uint8Array): void => {
            if (bytes.byteLength === 0 || bytes.byteLength > MIZAR_DEVELOPMENT_BUNDLE_LIMIT) {
              callback(new TemplateError('Invalid bundled template size.'), { binary: undefined });
            } else {
              callback(undefined, { binary: bytes.buffer.slice(bytes.byteOffset, bytes.byteOffset + bytes.byteLength) });
            }
          }, (error: BusinessError): void => { callback(error, { binary: undefined }); });
      } catch (error) {
        callback(error as BusinessError, { binary: undefined });
      }
      return;
    }
    if (MizarDevelopmentBundle.owns(request.url)) {
      this.fetchRemote(request.url, (error: BusinessError | undefined, binary?: ArrayBuffer): void => {
        if (error === undefined && binary !== undefined) {
          MizarDevelopmentBundle.stage(request.url, binary);
          callback(undefined, { binary: binary });
        } else {
          const cached = MizarDevelopmentBundle.readCached(request.url);
          callback(cached === undefined ? error : undefined, { binary: cached });
        }
      });
      return;
    }
    callback(new TemplateError('Only the bundled template or configured Debug URL can be loaded.'), { binary: undefined });
  }

  fetchSSRData(_request: LynxResourceRequest, callback: AsyncCallback<ArrayBuffer, void>): void {
    callback(new TemplateError('SSR resources are not enabled in this minimal host.'), undefined);
  }

  private fetchRemote(url: string, callback: (error: BusinessError | undefined, binary?: ArrayBuffer) => void): void {
    let request: http.HttpRequest | undefined = undefined;
    let completed: boolean = false;
    const finish = (error: BusinessError | undefined, binary?: ArrayBuffer): void => {
      if (completed) return;
      completed = true;
      try { callback(error, binary); } finally { request?.destroy(); }
    };
    try {
      request = http.createHttp();
      request.request(url, { expectDataType: http.HttpDataType.ARRAY_BUFFER,
        connectTimeout: 2000, readTimeout: 30000, maxLimit: MIZAR_DEVELOPMENT_BUNDLE_LIMIT })
        .then((response: http.HttpResponse): void => {
          const valid = response.responseCode >= 200 && response.responseCode < 300 &&
            response.result instanceof ArrayBuffer && (response.result as ArrayBuffer).byteLength > 0 &&
            (response.result as ArrayBuffer).byteLength <= MIZAR_DEVELOPMENT_BUNDLE_LIMIT;
          finish(valid ? undefined : new TemplateError('Development bundle response was invalid.'), valid ? response.result as ArrayBuffer : undefined);
        }, (error: BusinessError): void => { finish(error); });
    } catch (error) { finish(error as BusinessError); }
  }
}
