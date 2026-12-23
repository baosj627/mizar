import { LynxGenericResourceFetcher, LynxResourceRequest, LynxResourceType } from '@lynx/lynx';
import { CacheStrategy, ImageKnife, ImageKnifeOption } from '@ohos/imageknifepro';
import { AsyncCallback, BusinessError } from '@ohos.base';
import { url } from '@kit.ArkTS';
import http from '@ohos.net.http';

class GenericResourceError extends Error implements BusinessError {
  code: number;
  constructor(code: number, message: string) { super(message); this.code = code; }
}

class ResourceJob {
  key: string;
  onError: (error: BusinessError) => void;
  done: boolean = false;
  timer: number = -1;
  request: http.HttpRequest | undefined = undefined;
  constructor(key: string, onError: (error: BusinessError) => void) { this.key = key; this.onError = onError; }
}

/** Lynx 通用资源契约：图片路径复用官方渲染器文件缓存，二进制请求有界下载。 */
export class MizarGenericResourceFetcher extends LynxGenericResourceFetcher {
  private jobs: Set<ResourceJob> = new Set();
  private readonly limit: number = 16 * 1024 * 1024;
  private readonly timeout: number = 15000;

  private remote(value: string): boolean {
    if (typeof value !== 'string' || !value.length || value.length > 8192 || /[\s\\\x00-\x1f\x7f]/.test(value)) return false;
    try {
      const parsed = url.URL.parseURL(value);
      return ['http:', 'https:'].includes(parsed.protocol) && !!parsed.hostname && !parsed.username && !parsed.password;
    } catch (_) { return false; }
  }
  private key(request: LynxResourceRequest): string { return request.type.toString() + '\n' + request.url; }
  private deliver(callback: () => void): void { try { callback(); } catch (_) { /* 回执异常不重新交付已结束请求。 */ } }
  private start(request: LynxResourceRequest, onError: (error: BusinessError) => void): ResourceJob | undefined {
    if (this.jobs.size >= 64) {
      this.deliver((): void => onError(new GenericResourceError(429, '资源请求数量已达上限。')));
      return undefined;
    }
    const job = new ResourceJob(this.key(request), onError); this.jobs.add(job);
    job.timer = setTimeout((): void => this.reject(job, new GenericResourceError(408, '资源请求超时。')), this.timeout);
    return job;
  }
  private finish(job: ResourceJob): boolean {
    if (job.done) return false;
    job.done = true; this.jobs.delete(job);
    if (job.timer >= 0) { clearTimeout(job.timer); job.timer = -1; }
    try { job.request?.destroy(); } catch (_) { /* 仅清理本请求拥有的 HTTP 句柄。 */ }
    job.request = undefined;
    return true;
  }
  private reject(job: ResourceJob, error: BusinessError): void {
    if (this.finish(job)) this.deliver((): void => job.onError(error));
  }

  fetchResourcePath(request: LynxResourceRequest, callback: AsyncCallback<string>): void {
    if (!request || request.type !== LynxResourceType.LYNX_RESOURCE_TYPE_IMAGE) {
      this.deliver((): void => callback(new GenericResourceError(801, '不支持此资源路径类型。'), undefined)); return;
    }
    if (!this.remote(request.url)) {
      this.deliver((): void => callback(new GenericResourceError(401, '仅支持 HTTP 或 HTTPS 网络资源。'), undefined)); return;
    }
    const job = this.start(request, (error: BusinessError): void => callback(error, undefined)); if (!job) return;
    try {
      const options = new ImageKnifeOption();
      options.loadSrc = request.url; options.writeCacheStrategy = CacheStrategy.FILE;
      options.httpOption = { connectTimeout: this.timeout, readTimeout: this.timeout };
      // 与官方 Explorer 相同：由 ImageKnife 解析并返回自己的实际文件缓存路径。
      ImageKnife.getInstance().preloadCache(options).then((path: string): void => {
        if (typeof path !== 'string' || !path.length || path.length > 8192 || /[\\\x00-\x1f\x7f]/.test(path)
          || !(path.startsWith('/') || path.startsWith('file://'))) {
          this.reject(job, new GenericResourceError(500, '图片缓存未返回有效本地路径。')); return;
        }
        if (this.finish(job)) this.deliver((): void => callback(undefined, path));
      }, (_error: Error): void => this.reject(job, new GenericResourceError(500, '无法获取图片资源的本地路径。')));
    } catch (_) { this.reject(job, new GenericResourceError(500, '无法获取图片资源的本地路径。')); }
  }

  fetchResource(request: LynxResourceRequest, callback: AsyncCallback<ArrayBuffer>): void {
    if (!request || typeof request.type !== 'number' || !Number.isInteger(request.type) || !this.remote(request.url)) {
      this.deliver((): void => callback(new GenericResourceError(401, '仅支持 HTTP 或 HTTPS 网络资源。'), undefined)); return;
    }
    const job = this.start(request, (error: BusinessError): void => callback(error, undefined)); if (!job) return;
    try {
      const connection = http.createHttp(); job.request = connection;
      connection.request(request.url, { expectDataType: http.HttpDataType.ARRAY_BUFFER,
        connectTimeout: this.timeout, readTimeout: this.timeout, maxLimit: this.limit }).then((response: http.HttpResponse): void => {
        const valid = !!response && response.responseCode >= 200 && response.responseCode < 300 && response.result instanceof ArrayBuffer
          && (response.result as ArrayBuffer).byteLength > 0 && (response.result as ArrayBuffer).byteLength <= this.limit;
        if (!valid) { this.reject(job, new GenericResourceError(500, '资源响应无效。')); return; }
        if (this.finish(job)) this.deliver((): void => callback(undefined, response.result as ArrayBuffer));
      }, (_error: BusinessError): void => this.reject(job, new GenericResourceError(500, '资源请求失败。')));
    } catch (_) { this.reject(job, new GenericResourceError(500, '资源请求失败。')); }
  }

  cancel(request: LynxResourceRequest): void {
    if (!request || typeof request.url !== 'string' || typeof request.type !== 'number') return;
    const key = this.key(request);
    // ImageKnife 可能合并并共享下载，只结束本 Provider 的回执，不谎称物理取消共享任务。
    for (const job of Array.from<ResourceJob>(this.jobs)) {
      if (job.key === key) this.reject(job, new GenericResourceError(499, '资源请求已取消。'));
    }
  }
}
