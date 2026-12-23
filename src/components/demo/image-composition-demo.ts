import { MizarError } from '@mizar/core';
import type { ComposeImageOptions, ManagedFile, ManagedImage, Mizar, TaskContext, TaskHandle } from '@mizar/core';
import type { MzSignatureReceipt } from '@mizar/ui';
type Services = Pick<Mizar, 'getCapabilities' | 'createTaskQueue' | 'downloadFile' | 'getImageInfo' | 'composeImage' | 'releaseFiles'>;
export function imageCompositionFixture(apiUrl: string, environment: string) {
  const local = /^https?:\/\/(?:127\.0\.0\.1|localhost|\[::1\])(?::\d+)?\/api\/capability(?:\?[^#]*)?$/.test(apiUrl);
  return { enabled: environment === 'development' && local, url: apiUrl.replace(/\/api\/capability(?:\?.*)?$/, '/api/image/sample.png') };
}
/** Stable non-business scene for image/pixel QA; no signature points are fabricated. */
export function imageCompositionScene(fileId: string): ComposeImageOptions {
  return { width: 320, height: 240, background: '#FFFFFF', format: 'png', layers: [
    { type: 'rect', x: 0, y: 0, width: 320, height: 40, color: '#E66B5B' },
    { type: 'image', fileId, x: 16, y: 56, width: 160, height: 120, fit: 'contain' },
    { type: 'rect', x: 192, y: 56, width: 96, height: 96, color: '#0000FF80' },
    { type: 'path', points: [{ x: 24, y: 208 }, { x: 80, y: 184 }, { x: 136, y: 208 }], color: '#1E2330', lineWidth: 6 },
  ] };
}
export interface ImageCompositionSnapshot {
  busy: boolean; hidden: boolean; retired: boolean; phase: string; error: unknown;
  source: ManagedFile | null; composed: ManagedImage | null; signature: ManagedImage | null; ownedCount: number;
  capabilities: { target: string; environment: string; operations: Pick<ReturnType<Mizar['getCapabilities']>['operations'], 'composeImage' | 'renderSignature' | 'downloadFile' | 'getImageInfo' | 'releaseFiles'> };
}
export function createImageCompositionDemo(mz: Services, apiUrl: string, events: { change?(state: ImageCompositionSnapshot): void; result?(result: unknown): void } = {}) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 }), owned = new Set<string>(), releasing = new Map<string, Promise<void>>();
  function readCapabilities() { const value = mz.getCapabilities(), op = value.operations; return { target: value.target, environment: value.environment, operations: { composeImage: op.composeImage, renderSignature: op.renderSignature, downloadFile: op.downloadFile, getImageInfo: op.getImageInfo, releaseFiles: op.releaseFiles } }; }
  let capabilities = readCapabilities(); const fixture = imageCompositionFixture(apiUrl, capabilities.environment);
  let hidden = false, retired = false, revision = 0, phase = 'idle', error: unknown = null;
  let source: ManagedFile | null = null, composed: ManagedImage | null = null, signature: ManagedImage | null = null;
  let active: TaskHandle<void> | undefined, pending: Promise<void> | undefined, closing: Promise<void> | undefined;
  const safely = (fn: () => void) => { try { fn(); } catch { /* UI callbacks must not affect ownership. */ } };
  function alive() { if (!queue.getStats().disposed) return true; owned.clear(); source = composed = signature = null; retired = true; return false; }
  function snapshot(): ImageCompositionSnapshot { alive(); return { busy: !!pending, hidden, retired, phase, error, source: source ? { ...source } : null, composed: composed ? { ...composed } : null, signature: signature ? { ...signature } : null, ownedCount: owned.size, capabilities: { ...capabilities, operations: { ...capabilities.operations } } }; }
  const notify = () => safely(() => events.change?.(snapshot()));
  const current = (version: number) => alive() && !retired && !hidden && version === revision;
  function assertCurrent(version: number, context: TaskContext) { context.throwIfCancelled(); if (!current(version)) throw new MizarError('CANCELLED', '图片合成示例已取消'); }
  async function releaseIds(ids: string[]) {
    for (const id of ids) {
      if (!alive() || !owned.has(id)) continue;
      let work = releasing.get(id);
      if (!work) { work = Promise.resolve().then(async () => { if (!alive()) return; await mz.releaseFiles({ ids: [id] }); owned.delete(id); }).finally(() => releasing.delete(id)); releasing.set(id, work); }
      await work;
    }
  }
  function fail(cause: unknown) { error = cause; phase = 'error'; notify(); }
  function run(label: string, work: (version: number, context: TaskContext) => Promise<void>) {
    if (!alive() || hidden || retired || pending) return Promise.resolve();
    const version = ++revision; phase = label; error = null;
    const operation = Promise.resolve().then(async () => {
      let actual: Promise<void> | undefined, failure: unknown;
      try { if (!current(version)) return; active = queue.submit(context => { actual = work(version, context); return actual; }); await active.result; }
      catch (cause) { failure = cause; }
      await actual?.catch(() => {}); active = undefined;
      if (!current(version)) { if (hidden || retired) { source = composed = signature = null; await releaseIds([...owned]).catch(fail); } else await releaseIds([...owned].filter(id => ![source?.id, composed?.id, signature?.id].includes(id))).catch(fail); phase = 'cancelled'; }
      else if (failure) { await releaseIds([...owned].filter(id => ![source?.id, composed?.id, signature?.id].includes(id))).catch(() => {}); fail(failure); }
      else phase = 'ready';
    }).finally(() => { if (pending === operation) pending = undefined; notify(); });
    pending = operation; notify(); return operation;
  }
  function downloadFixture() {
    if (!fixture.enabled) return Promise.resolve();
    return run('downloading', async (version, context) => {
      assertCurrent(version, context); capabilities = readCapabilities();
      if (!capabilities.operations.downloadFile || !capabilities.operations.getImageInfo || !capabilities.operations.releaseFiles) throw new MizarError('UNSUPPORTED', '当前平台无法持有本示例图片');
      const old = [source?.id, composed?.id].filter((id): id is string => !!id); source = composed = null;
      await releaseIds(old); assertCurrent(version, context);
      const response = await mz.downloadFile({ url: fixture.url, maxBytes: 65536, allowInsecureLocalhost: true, timeout: 15000, signal: context.signal });
      if (alive()) owned.add(response.file.id); assertCurrent(version, context);
      if (response.statusCode < 200 || response.statusCode >= 300) throw new MizarError('NETWORK_ERROR', `示例图片下载失败，HTTP ${response.statusCode}`);
      const info = await mz.getImageInfo({ fileId: response.file.id, timeout: 30000, signal: context.signal }); assertCurrent(version, context);
      if (info.width !== 256 || info.height !== 160 || info.mimeType !== 'image/png') throw new MizarError('MEDIA_ERROR', '示例服务未返回 256 × 160 四色 PNG');
      source = { ...response.file };
    });
  }
  function compose() {
    if (!source) return Promise.resolve();
    const input = { ...source };
    return run('composing', async (version, context) => {
      assertCurrent(version, context); capabilities = readCapabilities();
      if (!capabilities.operations.composeImage) throw new MizarError('UNSUPPORTED', '当前平台不支持图片合成');
      const old = composed; composed = null; if (old) await releaseIds([old.id]); assertCurrent(version, context);
      const image = await mz.composeImage({ ...imageCompositionScene(input.id), timeout: 30000, signal: context.signal });
      if (alive()) owned.add(image.id); assertCurrent(version, context);
      composed = { ...image }; notify(); if (current(version)) safely(() => events.result?.({ operation: 'composeImage', image: { ...image } }));
    });
  }
  function receiveSignature(receipt: MzSignatureReceipt) {
    if (!alive() || retired || hidden || pending) return false;
    const image = receipt.take(); if (!image) return false;
    const old = signature; owned.add(image.id); signature = { ...image }; error = null;
    if (old) void releaseIds([old.id]).catch(fail).finally(notify);
    notify(); safely(() => events.result?.({ operation: 'renderSignature', image: { ...image } })); return true;
  }
  function cancel() { revision++; active?.cancel(); phase = 'cancelling'; notify(); }
  async function release() { if (!alive()) return; cancel(); await pending; source = composed = signature = null; try { await releaseIds([...owned]); phase = 'released'; } catch (cause) { fail(cause); } notify(); }
  function hide() { hidden = true; return release(); }
  function show() { if (alive() && !retired) { hidden = false; capabilities = readCapabilities(); notify(); } }
  function dispose() { if (closing) return closing; retired = true; closing = hide().finally(() => { queue.dispose(); notify(); }); return closing; }
  return { fixture, snapshot, downloadFixture, compose, receiveSignature, cancel, release, hide, show, dispose };
}
