import { MizarError } from '@mizar/core';
import type { FontFaceReceipt, ManagedFile, Mizar } from '@mizar/core';
import { ownedFontFixture } from './owned-font-fixture.ts';
type Services = Pick<Mizar, 'getFontCapabilities' | 'fileExists' | 'writeFile' | 'readFile' | 'removeFile' | 'loadSandboxFile' | 'loadFontFace' | 'releaseFiles'>;
export interface OwnedFontSnapshot { phase: 'idle' | 'loading' | 'ready' | 'cleanup-pending' | 'unknown'; path: string; sourceId: string | null; inputReleased: boolean; pathRemoved: boolean; family: string | null; source: FontFaceReceipt['source'] | null; registrationAttempted: boolean }
interface Owner { path: string; assertAlive(): void; remember(file: ManagedFile): void; released(id: string): void; registered(receipt: FontFaceReceipt): void }
/** Runs inside the panel's original serial queue, never a second physical queue.
 * Only own fixture bytes/path/ID are retired. SDK aliases remain process-cached. */
export function createOwnedFontDemo(api: Services, owner: Owner) {
  const state: OwnedFontSnapshot = { phase: 'idle', path: owner.path, sourceId: null, inputReleased: false, pathRemoved: false, family: null, source: null, registrationAttempted: false };
  let touched = false;
  function snapshot(): OwnedFontSnapshot { return { ...state }; }
  async function committing<T>(work: () => Promise<T>): Promise<T> {
    try { return await work(); }
    catch (error) {
      // Provider-side logical cancellation/timeout can precede a late write or
      // owned-file import. A page guard after actual completion is different.
      if (error instanceof MizarError && ['TIMEOUT', 'CANCELLED'].includes(error.code)) state.phase = 'unknown';
      throw error;
    }
  }
  async function cleanup() {
    if (state.phase === 'unknown') throw new MizarError('MEDIA_ERROR', '字体实际工作或清理状态不明；保留原记录，不重复关闭');
    owner.assertAlive();
    if (state.sourceId) {
      const id = state.sourceId;
      try { await api.releaseFiles({ ids: [id] }); }
      catch (error) { state.phase = 'unknown'; throw error; }
      owner.released(id); state.sourceId = null; state.inputReleased = true;
    }
    if (touched) {
      const exists = await api.fileExists({ path: state.path }); owner.assertAlive();
      if (exists.exists) {
        const original = await api.readFile({ path: state.path, encoding: 'base64' }); owner.assertAlive();
        if (original.size !== ownedFontFixture.size || original.data !== ownedFontFixture.base64) throw new MizarError('STORAGE_ERROR', '自有字体路径内容已变化，不删除未知文件');
        try {
          await api.removeFile({ path: state.path }); owner.assertAlive();
          const after = await api.fileExists({ path: state.path }); owner.assertAlive();
          if (after.exists) throw new MizarError('STORAGE_ERROR', '自有字体路径仍存在，不报告为已清理');
        }
        catch (error) { state.phase = 'unknown'; throw error; }
      }
      touched = false; state.pathRemoved = true;
    }
    state.phase = state.family ? 'ready' : 'idle';
    return { inputReleased: state.inputReleased, pathRemoved: state.pathRemoved, physicalLifetime: 'process-cache' as const, fontUnloaded: false as const };
  }
  return {
    snapshot,
    async load(check: () => void) {
      check();
      if (state.registrationAttempted || state.phase !== 'idle' || touched || state.sourceId) throw new MizarError('RESOURCE_EXHAUSTED', '本面板仅注册一次自有字体，不重复占用原生进程缓存');
      const capabilities = await api.getFontCapabilities(); check();
      if (!capabilities.available) throw new MizarError('UNSUPPORTED', '当前端没有真实 Lynx 字体后端；未写入测试字体');
      state.phase = 'loading'; state.inputReleased = false; state.pathRemoved = false;
      try {
        const exists = await api.fileExists({ path: state.path }); check();
        if (exists.exists) throw new MizarError('STORAGE_ERROR', '独立自有字体路径已有记录，不覆盖');
        touched = true; // Intent/tombstone precedes a possibly late commit.
        await committing(() => api.writeFile({ path: state.path, encoding: 'base64', data: ownedFontFixture.base64 })); check();
        const bytes = await api.readFile({ path: state.path, encoding: 'base64' }); check();
        if (bytes.size !== ownedFontFixture.size || bytes.data !== ownedFontFixture.base64) throw new MizarError('STORAGE_ERROR', '实际沙箱字体字节不匹配，保留原记录');
        const input = await committing(() => api.loadSandboxFile({ path: state.path }));
        state.sourceId = input.id; owner.remember(input); check();
        if (input.size !== ownedFontFixture.size) throw new MizarError('MEDIA_ERROR', '实际受管字体大小不匹配');
        state.registrationAttempted = true;
        const receipt = await api.loadFontFace({ fileId: input.id, family: 'OwnedProof', timeout: 30000 });
        state.family = receipt.family; state.source = receipt.source; owner.registered(receipt);
        // A late successful ACK still owns exact cleanup obligations. Hidden
        // pages do not make their own safe input/path retirement a foreign IO.
        const retired = await cleanup(); check();
        return { ...receipt, fixtureBytes: ownedFontFixture.size, fixtureSha256: ownedFontFixture.sha256, ...retired, glyphsVerified: false as const };
      } catch (error) {
        if (snapshot().phase !== 'unknown') state.phase = state.registrationAttempted && !state.family && error instanceof MizarError && ['TIMEOUT', 'CANCELLED'].includes(error.code) ? 'unknown' : touched || state.sourceId ? 'cleanup-pending' : state.family ? 'ready' : 'idle';
        throw error;
      }
    },
    cleanup,
  };
}
