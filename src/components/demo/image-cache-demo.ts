import { MizarError } from '@mizar/core';
import type { ClearImageCacheReceipt, ImageCacheAPI, ImageCacheCapabilities, ImageCacheInfo, ImageCacheTarget } from '@mizar/core';
export interface ImageCacheDemoState { busy: boolean; hidden: boolean; retired: boolean; consent: boolean; clearUnknown: boolean; capabilities: ImageCacheCapabilities | null; info: ImageCacheInfo | null; receipt: ClearImageCacheReceipt | null; output: unknown }
/** Nothing is queried or cleared automatically. Consent is local to the
 * visible panel, never persisted or carried across an async page transition.
 */
export function createImageCacheDemo(api: ImageCacheAPI, changed?: (value: ImageCacheDemoState) => void) {
  let hidden = false, retired = false, consent = false, busy = false, clearUnknown = false, revision = 0;
  let capabilities: ImageCacheCapabilities | null = null, info: ImageCacheInfo | null = null, receipt: ClearImageCacheReceipt | null = null, output: unknown = null;
  const snapshot = (): ImageCacheDemoState => ({ busy, hidden, retired, consent, clearUnknown, capabilities: capabilities ? { ...capabilities } : null, info: info ? { ...info, memory: { ...info.memory }, disk: { ...info.disk } } : null, receipt: receipt ? { ...receipt } : null, output });
  const notify = () => { if (!hidden && !retired) changed?.(snapshot()); };
  const active = (version: number) => { if (hidden || retired || version !== revision) throw new MizarError('CANCELLED', '原图片缓存面板已结束'); };
  const perform = async (clearing: boolean, work: (version: number) => Promise<void>) => {
    if (busy || hidden || retired) return;
    busy = true; const version = revision; output = null; notify();
    try { await work(version); } catch (error) { const code = (error as { code?: string })?.code ?? 'SYSTEM_ERROR'; if (clearing && !['INVALID_ARGUMENT', 'UNSUPPORTED', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED'].includes(code)) clearUnknown = true; if (!hidden && !retired && revision === version) output = { code, message: '未收到可用结果；清理不会自动重试，已显示图像和并发加载可能仍保留缓存。' }; }
    finally { busy = false; notify(); }
  };
  return {
    snapshot,
    capabilities: () => perform(false, async version => { const result = await api.getImageCacheCapabilities(); active(version); capabilities = { ...result }; consent = false; output = { note: '实际渲染器能力；unsupported/null 不是零缓存。' }; }),
    query: () => perform(false, async version => { const result = await api.getImageCacheInfo(); active(version); info = { ...result, memory: { ...result.memory }, disk: { ...result.disk } }; output = { note: 'SDK 统计，不是进程内存或业务文件大小；未初始化统计显示 null。' }; }),
    setConsent(value: boolean) { if (busy || hidden || retired) return; consent = value === true; notify(); },
    clear(target: ImageCacheTarget) {
      if (!consent || clearUnknown || !capabilities || target !== 'disk' && !capabilities.memoryClear || target !== 'memory' && !capabilities.diskClear) return Promise.resolve();
      consent = false;
      return perform(true, async version => { active(version); const result = await api.clearImageCache({ target, acceptSharedEffect: true }); active(version); receipt = { ...result }; info = null; output = { note: '真实 SDK 清理已完成；不承诺缓存为零，不回收显示中的图片，也不删除业务文件。' }; });
    },
    hide() { hidden = true; consent = false; revision++; },
    show() { if (retired) return; hidden = false; notify(); },
    dispose() { retired = true; hidden = true; consent = false; revision++; /* No automatic shared cache purge on page disposal. */ },
  };
}
