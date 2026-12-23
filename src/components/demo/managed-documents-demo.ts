import { MizarError } from '@mizar/core';
import type { DocumentFileType, FileAccessGrant, ManagedFile, Mizar, TaskContext, TaskHandle } from '@mizar/core';
import { createOwnedFontDemo } from './owned-font-demo.ts';
import type { OwnedFontSnapshot } from './owned-font-demo.ts';
type Services = Pick<Mizar, 'createTaskQueue' | 'canIUse' | 'chooseFile' | 'openDocument' | 'fileExists' | 'writeFile' | 'readFile' | 'removeFile' | 'loadSandboxFile' | 'saveManagedFile' | 'releaseFiles' | 'chooseFileAccess' | 'listFileAccess' | 'importFileAccess' | 'releaseFileAccess' | 'exportManagedFile' | 'getAppDirectories' | 'resolveFilePath' | 'getManagedFileCacheInfo' | 'clearManagedFileCache' | 'getFontCapabilities' | 'loadFontFace'>;
export interface ManagedDocumentsSnapshot { busy: boolean; hidden: boolean; retired: boolean; paths: string[]; touchedPaths: string[]; files: ManagedFile[]; grants: FileAccessGrant[]; selectedGrant: string | null; selectedFile: string | null; document: ManagedFile | null; documentType: DocumentFileType | null; message: string; fontFamily: string | null; ownFont: OwnedFontSnapshot; output: unknown; capabilities: Record<string, boolean> }
interface Events { change?(state: ManagedDocumentsSnapshot): void }
const fixture = 'AAECA/7/'; // 00 01 02 03 FE FF; never reads private bytes automatically.
let sequence = 0;
const cancelled = () => new MizarError('CANCELLED', '本面板的页面或运行实例已结束');
const documentExtensions = ['pdf', 'txt', 'doc', 'docx', 'xls', 'xlsx', 'ppt', 'pptx'];
function fileType(file: ManagedFile | undefined): DocumentFileType | null {
  const extension = /\.([a-z0-9]+)$/i.exec(file?.name ?? '')?.[1]?.toLowerCase();
  return extension === 'txt' ? 'text' : extension && documentExtensions.includes(extension) ? extension as DocumentFileType : null;
}
const feedback: Record<string, string> = { chooseDocument: '文档已选好，名称和大小已显示在上方', openDocument: '已打开文档预览', exportDocument: '副本已保存', loadOwnFontFixture: '演示字体已加载，下面就是实际字形', chooseFileAccess: '已选好文档，可在下方导入', importFileAccess: '文档已导入', releaseOwnManagedFiles: '临时文件已释放' };
function failureMessage(error: unknown): string {
  const code = (error as { code?: string })?.code;
  return code === 'CANCELLED' ? '已取消' : code === 'UNSUPPORTED' ? '当前平台暂不支持这个功能' : code === 'PERMISSION_DENIED' ? '请允许访问你选择的文件' : code === 'TIMEOUT' ? '等待超时，请重试' : code === 'INVALID_ARGUMENT' ? '请先选择支持的文档' : '操作没有完成，请重新选择文件或稍后再试';
}

export function createManagedDocumentsDemo(mz: Services, events: Events = {}) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 });
  const owner = `${Date.now().toString(36)}-${++sequence}-${Math.random().toString(36).slice(2, 10)}`;
  const paths = [`demo/managed-documents-${owner}/source.bin`, `demo/managed-documents-${owner}/copy.bin`], touched = new Set<string>(), files = new Map<string, ManagedFile>();
  let grants: FileAccessGrant[] = [], selectedGrant: string | null = null, selectedFile: string | null = null, documentId: string | null = null, message = '', hidden = false, retired = false, revision = 0, operationSequence = 0;
  let pending: Promise<void> | undefined, task: TaskHandle<unknown> | undefined, output: unknown = null, fontFamily: string | null = null;
  const runtimeAlive = () => !queue.getStats().disposed;
  const ownFont = createOwnedFontDemo(mz, { path: `demo/managed-documents-${owner}/own-proof.ttf`, assertAlive() { if (!runtimeAlive()) throw cancelled(); }, remember(file) { files.set(file.id, { ...file }); }, released(id) { files.delete(id); if (selectedFile === id) selectedFile = null; }, registered(receipt) { fontFamily = receipt.family; } });
  const current = (version: number) => runtimeAlive() && !retired && !hidden && revision === version;
  function guard(version: number, context?: TaskContext) { context?.throwIfCancelled(); if (!current(version)) throw cancelled(); }
  function capabilities() { return Object.fromEntries(['chooseFile', 'openDocument', 'getFontCapabilities', 'loadFontFace', 'loadSandboxFile', 'saveManagedFile', 'chooseFileAccess', 'listFileAccess', 'importFileAccess', 'exportManagedFile', 'releaseFileAccess'].map(name => [name, runtimeAlive() && mz.canIUse(name)])); }
  function snapshot(): ManagedDocumentsSnapshot { const selectedDocument = documentId ? files.get(documentId) : undefined; return { busy: !!pending || ownFont.snapshot().phase === 'unknown', hidden, retired: retired || !runtimeAlive(), paths: [...paths], touchedPaths: [...touched], files: [...files.values()].map(file => ({ ...file })), grants: grants.map(grant => ({ ...grant })), selectedGrant, selectedFile, document: selectedDocument ? { ...selectedDocument } : null, documentType: fileType(selectedDocument), message, fontFamily, ownFont: ownFont.snapshot(), output, capabilities: capabilities() }; }
  function notify() { if (!hidden && !retired && runtimeAlive()) events.change?.(snapshot()); }
  function requireFile() { const file = selectedFile ? files.get(selectedFile) : undefined; if (!file) throw new MizarError('INVALID_ARGUMENT', '请先创建固定临时文件，或手动导入选中文档'); return file; }
  function requireGrant() { if (!selectedGrant || !grants.some(grant => grant.id === selectedGrant)) throw new MizarError('INVALID_ARGUMENT', '请先手动选择授权记录'); return selectedGrant; }
  function rememberFile(file: ManagedFile) { if (runtimeAlive()) { files.set(file.id, { ...file }); selectedFile = file.id; } }
  async function admit(path: string, version: number, context: TaskContext) {
    guard(version, context); const exists = await mz.fileExists({ path }); guard(version, context);
    if (exists.exists) {
      if (!touched.has(path)) throw new MizarError('STORAGE_ERROR', '生成路径已有文件，本面板不会覆盖它');
      const actual = await mz.readFile({ path, encoding: 'base64' }); guard(version, context);
      if (actual.size !== 6 || actual.data !== fixture) throw new MizarError('STORAGE_ERROR', '本示例路径内容已变化，不覆盖或删除未知内容');
    }
    // Record intent before dispatch: a failed/late write may already commit.
    touched.add(path);
  }
  async function fixedFile(version: number, context: TaskContext) {
    await admit(paths[0]!, version, context); guard(version, context);
    await mz.writeFile({ path: paths[0]!, encoding: 'base64', data: fixture }); guard(version, context);
    const file = await mz.loadSandboxFile({ path: paths[0]! }); rememberFile(file); guard(version, context); return file;
  }
  async function releaseIds(ids: string[]) {
    if (!runtimeAlive() || !ids.length) return;
    await mz.releaseFiles({ ids });
    for (const id of ids) { files.delete(id); if (selectedFile === id) selectedFile = null; if (documentId === id) documentId = null; }
  }
  async function cleanupPaths(version: number, context: TaskContext) {
    const removed: string[] = [];
    for (const path of [...touched]) {
      guard(version, context); const exists = await mz.fileExists({ path }); guard(version, context);
      if (exists.exists) {
        const actual = await mz.readFile({ path, encoding: 'base64' }); guard(version, context);
        if (actual.size !== 6 || actual.data !== fixture) throw new MizarError('STORAGE_ERROR', '自有测试路径内容已变化；保留记录供人工核对');
        await mz.removeFile({ path });
      }
      touched.delete(path); removed.push(path); guard(version, context);
    }
    return { removed, remaining: [...touched] };
  }
  function run(operation: string, work: (version: number, context: TaskContext) => Promise<unknown>): Promise<void> {
    if (pending || ownFont.snapshot().phase === 'unknown' || !current(revision)) return Promise.resolve();
    const version = ++revision, seq = ++operationSequence; output = null; message = '';
    let actual: Promise<unknown> | undefined;
    const job = Promise.resolve().then(async () => {
      let value: unknown, error: unknown;
      try { task = queue.submit(context => { actual = work(version, context); return actual; }); value = await task.result; }
      catch (cause) { error = cause; }
      // Logical cancellation does not release the actual IO slot early.
      await actual?.catch(() => {}); task = undefined;
      if (current(version)) {
        output = error ? { operation, seq, code: (error as { code?: string })?.code ?? 'MEDIA_ERROR', message: error instanceof Error ? error.message : '操作未完成' } : { operation, seq, result: value };
        message = error ? failureMessage(error) : feedback[operation] ?? '已完成';
      }
    }).finally(() => { if (pending === job) pending = undefined; notify(); });
    pending = job; notify(); return job;
  }
  return {
    chooseDocument: () => run('chooseDocument', async (version, context) => {
      guard(version, context);
      const result = await mz.chooseFile({ count: 1, extensions: documentExtensions, maxBytes: 50 * 1024 * 1024, timeout: 120000, signal: context.signal });
      // Remember returned resources before checking page visibility, so a late
      // picker completion is still released by this panel's owner.
      for (const file of result.files) if (runtimeAlive()) files.set(file.id, { ...file });
      guard(version, context);
      const file = result.files[0]; if (!file) throw cancelled();
      const previous = documentId; documentId = file.id; selectedFile = file.id;
      if (previous && previous !== file.id) await releaseIds([previous]);
      guard(version, context); return { file };
    }),
    openDocument: () => run('openDocument', async (version, context) => {
      const file = documentId ? files.get(documentId) : undefined, type = fileType(file);
      if (!file || !type) throw new MizarError('INVALID_ARGUMENT', '请先选择 PDF、文本或 Office 文档');
      guard(version, context); const result = await mz.openDocument({ fileId: file.id, fileType: type, timeout: 120000, signal: context.signal }); guard(version, context); return result;
    }),
    exportDocument: () => run('exportDocument', async (version, context) => {
      const file = documentId ? files.get(documentId) : undefined;
      if (!file) throw new MizarError('INVALID_ARGUMENT', '请先选择文档');
      guard(version, context); const result = await mz.exportManagedFile({ fileId: file.id, suggestedName: file.name || 'mizar-document.pdf', mimeType: file.mimeType || 'application/octet-stream' }); guard(version, context); return result;
    }),
    directories: () => run('getAppDirectories', async (version, context) => { guard(version, context); const result = await mz.getAppDirectories(); guard(version, context); return result; }),
    cacheInfo: () => run('getManagedFileCacheInfo', async (version, context) => { guard(version, context); const result = await mz.getManagedFileCacheInfo(); guard(version, context); return result; }),
    fontCapabilities: () => run('getFontCapabilities', async (version, context) => { guard(version, context); const result = await mz.getFontCapabilities(); guard(version, context); return result; }),
    ownFont: () => run('loadOwnFontFixture', async (version, context) => { if (fontFamily) throw new MizarError('RESOURCE_EXHAUSTED', '本面板已加载一个字体，不重复占用进程缓存'); return ownFont.load(() => guard(version, context)); }),
    cleanupOwnFont: () => run('cleanupOwnFontFixture', async (version, context) => { guard(version, context); const result = await ownFont.cleanup(); guard(version, context); return result; }),
    loadFont: () => run('loadFontFace', async (version, context) => {
      if (fontFamily || ownFont.snapshot().registrationAttempted) throw new MizarError('RESOURCE_EXHAUSTED', '本面板已加载或尝试注册一个字体；不会重复占用进程字体缓存');
      const file = requireFile(); guard(version, context);
      const result = await mz.loadFontFace({ fileId: file.id, family: 'Demo', timeout: 30000 }); guard(version, context);
      fontFamily = result.family; return result;
    }),
    clearOwnCache: () => run('clearManagedFileCache', async (version, context) => {
      const file = requireFile(); guard(version, context);
      const result = await mz.clearManagedFileCache({ ids: [file.id] });
      files.delete(file.id); if (selectedFile === file.id) selectedFile = null; if (documentId === file.id) documentId = null;
      guard(version, context); return result;
    }),
    resolve: () => run('resolveFilePath', async (version, context) => { guard(version, context); const result = await mz.resolveFilePath(selectedFile ? { directory: 'cache', fileId: selectedFile } : { directory: 'sandbox', path: paths[0] }); guard(version, context); return result; }),
    snapshot,
    roundTrip: () => run('managedFixtureRoundTrip', async (version, context) => {
      const file = await fixedFile(version, context);
      await admit(paths[1]!, version, context); guard(version, context);
      await mz.saveManagedFile({ fileId: file.id, path: paths[1]! }); guard(version, context);
      const copy = await mz.readFile({ path: paths[1]!, encoding: 'base64' }); guard(version, context);
      if (copy.size !== 6 || copy.data !== fixture) throw new MizarError('MEDIA_ERROR', '固定6字节往返校验不一致');
      await releaseIds([file.id]); guard(version, context);
      return { verified: true, bytes: 6, managedReleased: true, cleanup: await cleanupPaths(version, context) };
    }),
    createFixed: () => run('createFixtureManagedFile', async (version, context) => ({ file: await fixedFile(version, context), fixtureBytes: 6 })),
    cleanup: () => run('cleanupOwnFixturePaths', cleanupPaths),
    choose: () => run('chooseFileAccess', async (version, context) => {
      guard(version, context); const result = await mz.chooseFileAccess({ timeout: 120000 });
      if (runtimeAlive()) { grants = [...grants.filter(grant => grant.id !== result.grant.id), { ...result.grant }]; selectedGrant = result.grant.id; } guard(version, context); return result;
    }),
    list: () => run('listFileAccess', async (version, context) => { guard(version, context); const result = await mz.listFileAccess(); guard(version, context); grants = result.grants.map(grant => ({ ...grant })); if (selectedGrant && !grants.some(grant => grant.id === selectedGrant)) selectedGrant = null; return result; }),
    selectGrant(id: string) { if (!pending && current(revision) && grants.some(grant => grant.id === id)) { selectedGrant = id; output = null; notify(); } },
    import: () => run('importFileAccess', async (version, context) => { const grantId = requireGrant(); guard(version, context); const file = await mz.importFileAccess({ grantId, maxBytes: 2097152 }); rememberFile(file); guard(version, context); documentId = file.id; return { file, maxBytes: 2097152 }; }),
    export: () => run('exportManagedFile', async (version, context) => { const file = requireFile(); guard(version, context); const result = await mz.exportManagedFile({ fileId: file.id, suggestedName: 'mizar-document.bin', mimeType: 'application/octet-stream' }); guard(version, context); return result; }),
    releaseGrant: () => run('releaseFileAccess', async (version, context) => { const grantId = requireGrant(); guard(version, context); const result = await mz.releaseFileAccess({ grantId }); grants = grants.filter(grant => grant.id !== grantId); if (selectedGrant === grantId) selectedGrant = null; guard(version, context); return result; }),
    releaseFiles: () => run('releaseOwnManagedFiles', async (version, context) => { guard(version, context); const ids = [...files.keys()]; await releaseIds(ids); guard(version, context); return { released: ids.length }; }),
    refresh() { notify(); },
    hide() { hidden = true; revision++; output = null; task?.cancel(); },
    show() { if (!retired) { hidden = false; notify(); } },
    dispose() {
      if (retired) return; hidden = true; retired = true; revision++; output = null; task?.cancel();
      // Persistent fixture files and external access records are never erased
      // automatically. Only temporary resources from this panel are released.
      void (pending ?? Promise.resolve()).then(() => releaseIds([...files.keys()]).catch(() => {})).finally(() => queue.dispose());
    },
  };
}
