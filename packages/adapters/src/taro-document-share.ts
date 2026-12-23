import { MizarError } from '../../core/src/errors.ts';
import { openDocumentOptions } from '../../core/src/document-share.ts';
import type { DocumentSharePort, DocumentFileType } from '../../core/src/document-share.ts';
import type { ManagedFile } from '../../core/src/types.ts';
import { taroCaptureSessions } from './taro-capture.ts';
interface TaroDocuments { canIUse?(schema: string): boolean; openDocument?(options: { filePath: string; fileType: 'pdf' | 'doc' | 'docx' | 'xls' | 'xlsx' | 'ppt' | 'pptx'; showMenu: false; success(): void; fail(error: { errMsg?: string }): void }): unknown }
interface OwnedFiles { acquire(id: string): { file: ManagedFile; release(): void }; active(): void }
/** wx.openDocument has no close event. Its live owner pin lasts until retirement,
 * and is capped at eight documents; no private path is returned to business code. */
export function createTaroDocumentShare(taro: TaroDocuments, files: OwnedFiles): DocumentSharePort & { capabilities(): { openDocument: boolean; share: false }; dispose(): void } {
  let disposed = false; const pins = new Map<string, () => void>(); const waiting = new Set<() => void>();
  const supported = () => !disposed && typeof taro.openDocument === 'function' && taro.canIUse?.('openDocument') === true;
  return {
    capabilities: () => ({ openDocument: supported(), share: false }),
    async share() { throw new MizarError('UNSUPPORTED', 'WeChat has no generic user-invoked OS share sheet'); },
    async openDocument(input) {
      const options = openDocumentOptions(input); files.active();
      if (!supported() || options.fileType === 'text') throw new MizarError('UNSUPPORTED', 'WeChat document preview supports PDF and Office formats');
      if (options.signal?.aborted) throw new MizarError('CANCELLED', 'Document preview was cancelled');
      if (taroCaptureSessions.has(taro)) throw new MizarError('RESOURCE_EXHAUSTED', 'A file/media system interaction is already open');
      if (pins.size >= 8 && !pins.has(options.fileId)) throw new MizarError('RESOURCE_EXHAUSTED', 'Document preview owner reached eight retained resources');
      const lease = files.acquire(options.fileId);
      if (lease.file.size > 52428800) { lease.release(); throw new MizarError('RESOURCE_EXHAUSTED', 'Document preview is limited to 50MiB'); }
      return await new Promise((resolve, reject) => {
        const token = {}; taroCaptureSessions.set(taro, token);
        const unlock = () => { if (taroCaptureSessions.get(taro) === token) taroCaptureSessions.delete(taro); };
        let terminal = false, dispatched = false;
        const finish = (error?: MizarError) => { if (terminal) return; terminal = true; clearTimeout(timer); waiting.delete(cancel); options.signal?.removeEventListener('abort', cancel); if (error) reject(error); else resolve({ opened: true, source: 'wechat-document', acknowledgement: 'system-opened' }); };
        const cancel = () => finish(new MizarError('CANCELLED', 'Document preview waiting was cancelled'));
        const timer = setTimeout(() => finish(new MizarError('TIMEOUT', 'Document preview waiting timed out')), options.timeout);
        waiting.add(cancel); options.signal?.addEventListener('abort', cancel, { once: true });
        const end = () => { if (!dispatched) { lease.release(); unlock(); } };
        try {
          if (options.signal?.aborted || disposed) { cancel(); end(); return; }
          dispatched = true;
          taro.openDocument!({ filePath: lease.file.path, fileType: options.fileType as Exclude<DocumentFileType, 'text'>, showMenu: false,
            success() { unlock(); if (pins.has(options.fileId)) lease.release(); else pins.set(options.fileId, lease.release); if (disposed) { pins.get(options.fileId)?.(); pins.delete(options.fileId); } try { files.active(); if (!disposed) finish(); else cancel(); } catch { cancel(); } },
            fail(error) { unlock(); lease.release(); finish(new MizarError(/cancel/i.test(error?.errMsg ?? '') ? 'CANCELLED' : 'MEDIA_ERROR', 'The system could not preview this document')); },
          });
        } catch { dispatched = false; end(); finish(new MizarError('SYSTEM_ERROR', 'Document preview could not start')); }
      });
    },
    dispose() { if (disposed) return; disposed = true; for (const cancel of [...waiting]) cancel(); for (const release of pins.values()) release(); pins.clear(); },
  };
}
