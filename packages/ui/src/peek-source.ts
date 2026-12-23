import { inject, onScopeDispose, provide, useOptionalPageContext, type InjectionKey } from '@mizar/vue';

export interface PeekItem { id: string; image: string }
export interface PeekPort<T extends PeekItem> {
  visible(): boolean;
  prepare(item: T, id: string, thumbnailWidth: number, originKey?: string): void;
  preview(item: T, id: string, open: (isCurrent?: () => boolean) => void | Promise<void>, thumbnailWidth: number, originKey?: string): void;
  detail(key: string, read: () => { image: string; scrollTop: number } | null): () => void;
  preferredImage(key: string): string | undefined;
  movingHero(key: string): boolean;
  imageHandoff?(detailKey?: string): (() => void) | undefined;
}


/** 每棵页面子树独立提供端口，卡片可以先于宿主挂载。 */
export function createPeekChannel<T extends PeekItem>() {
  type Port = PeekPort<T>;
  const key: InjectionKey<Port> = Symbol('mz-peek');
  const attachKey: InjectionKey<(value: Port) => () => void> = Symbol('mz-peek-attach');
  function provideChannel() {
    let host: Port | undefined;
    const port: Port = {
      visible: () => host?.visible() ?? false,
      prepare: (...args) => host?.prepare(...args),
      preview: (...args) => host?.preview(...args),
      detail: (...args) => host?.detail(...args) ?? (() => {}),
      preferredImage: id => host?.preferredImage(id),
      movingHero: id => host?.movingHero(id) ?? false,
      imageHandoff: id => host?.imageHandoff?.(id)
    };
    provide(key, port);
    provide(attachKey, value => {
      host = value;
      return () => { if (host === value) host = undefined; };
    });
    return port;
  }
  return { provide: provideChannel, use: () => inject(key), useRegistration: () => inject(attachKey) };
}

let nextList = 0;

/** 同一次有效校验只发一次。预览关闭或页面失效后可立即重试，旧请求不能跳转或释放新请求的锁。 */
export function createPeekOpenGuard() {
  let pending: (() => boolean) | undefined;
  function begin(pageActive: () => boolean, previewActive?: () => boolean) {
    if (pending?.() || !pageActive() || previewActive?.() === false) return;
    const current = (): boolean => pending === current && pageActive() && previewActive?.() !== false;
    pending = current;
    return {
      current,
      finish() {
        if (pending !== current) return false;
        pending = undefined;
        return true;
      }
    };
  }
  return { begin, reset() { pending = undefined; } };
}

/** 每个列表只建一份入口；不在卡片挂载、滚动或回收时查询坐标。 */
export function usePeekSource<T extends PeekItem>(peek: PeekPort<T> | undefined, open: (item: T, isCurrent?: () => boolean) => void | Promise<void>,
  thumbnailWidth = 0, idPrefix = 'mz-peek') {
  const page = useOptionalPageContext();
  const prefix = (/^[a-zA-Z][\w-]*$/.test(idPrefix) ? idPrefix : 'mz-peek') + '-' + ++nextList + '-';
  let disposed = false;
  onScopeDispose(() => { disposed = true; });

  // 使用列表的稳定行键（含同 ID 出现次序）；引号、冒号等不能直接拼进跨端选择器。
  function imageId(key: string) {
    return prefix + key.replace(/[^a-zA-Z0-9-]/g, ch => '_' + ch.charCodeAt(0) + '_');
  }
  function tap(item: T, key = item.id) {
    // 一些宿主会在长按抬手后再派发 tap。预览已接管时不触发下层卡片。
    if (disposed || peek?.visible()) return;
    peek?.prepare(item, imageId(key), thumbnailWidth, page?.key);
    return open(item);
  }
  function preview(item: T, key = item.id) {
    if (disposed || page?.visible === false || !peek || peek.visible()) return;
    // 列表可能在用户点击「查看详情」前复用行；保留本次长按的内容，仍走原打开校验。
    const snapshot = { ...item };
    peek.preview(snapshot, imageId(key), isCurrent => {
      const current = () => !disposed && page?.visible !== false && isCurrent?.() !== false;
      if (current()) return open(snapshot, current);
    }, thumbnailWidth, page?.key);
  }
  return { imageId, tap, preview };
}
