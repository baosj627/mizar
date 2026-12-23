import { MizarError } from '@mizar/core';
import type { CanvasContext, ImageCompositionCapabilities, ImageEditorContext, ImageEditorState, ImagePixelCapabilities, ImagePixelData, ManagedImage, Mizar, TaskContext, TaskHandle } from '@mizar/core';
type Services = Pick<Mizar, 'createTaskQueue' | 'getImagePixelCapabilities' | 'writeImagePixels' | 'readImagePixels' | 'createImageEditorContext' | 'getImageCompositionCapabilities' | 'createCanvasContext' | 'releaseFiles'>;
export interface PixelComparison { matched: boolean; expectedBytes: number; actualBytes: number; width: number; height: number; rowStride: number; source: ImagePixelData['source']; differentBytes: number | null; alphaMode: string; pixelFormat: string; colorSpace: string; origin: string }
export interface ImageWorkbenchSnapshot {
  busy: boolean; hidden: boolean; retired: boolean; phase: string; cleanupUnknown: boolean;
  owned: ManagedImage[]; image: ManagedImage | null; original: ManagedImage | null;
  editor: ImageEditorState | null; pixelCapabilities: ImagePixelCapabilities | null;
  compositionCapabilities: ImageCompositionCapabilities | null; comparison: PixelComparison | null; output: unknown;
}
/** Synthetic private plane only. Transparent RGB is canonical zero; partial
 * alpha uses channel endpoints to avoid claiming arbitrary RGB is lossless. */
export function imageWorkbenchPixels(): Uint8Array<ArrayBuffer> {
  const data = new ArrayBuffer(32 * 24 * 4), bytes = new Uint8Array(data);
  for (let y = 0; y < 24; y++) for (let x = 0; x < 32; x++) {
    const offset = (y * 32 + x) * 4, transparent = x < 8 && y < 8, half = x >= 24 && y < 8;
    bytes[offset] = transparent ? 0 : 255; bytes[offset + 1] = transparent || half ? 0 : (y >= 12 ? 255 : 77);
    bytes[offset + 2] = transparent ? 0 : half ? 255 : 94; bytes[offset + 3] = transparent ? 0 : half ? 128 : 255;
  }
  return bytes;
}
const metadata = (image: ManagedImage) => ({ ...image });
const admission = (error: unknown) => ['UNSUPPORTED', 'INVALID_ARGUMENT', 'RESOURCE_EXHAUSTED', 'NOT_INITIALIZED', 'PERMISSION_DENIED'].includes((error as { code?: string })?.code ?? '');
export function createImageWorkbenchDemo(mz: Services, changed?: (state: ImageWorkbenchSnapshot) => void) {
  const queue = mz.createTaskQueue({ concurrency: 1, maxPending: 0 }), owned = new Map<string, ManagedImage>();
  let hidden = false, retired = false, revision = 0, sequence = 0, unknown = false, phase = 'idle', output: unknown = null;
  let original: ManagedImage | undefined, displayed: ManagedImage | undefined, editor: ImageEditorContext | undefined, canvas: CanvasContext | undefined;
  let pixelCapabilities: ImagePixelCapabilities | null = null, compositionCapabilities: ImageCompositionCapabilities | null = null, comparison: PixelComparison | null = null;
  let pending: Promise<void> | undefined, cleanup: Promise<void> | undefined, task: TaskHandle<unknown> | undefined;
  const runtime = () => !queue.getStats().disposed, alive = () => runtime() && !retired, current = (version: number) => alive() && !hidden && revision === version;
  function editorState(): ImageEditorState | null { if (!editor) return null; const value = editor.getState(); return { ...value, image: value.image ? metadata(value.image) : null }; }
  const snapshot = (): ImageWorkbenchSnapshot => ({ busy: !!pending || !!cleanup || unknown, hidden, retired: !alive(), phase, cleanupUnknown: unknown, owned: [...owned.values()].map(metadata), image: displayed ? metadata(displayed) : null, original: original ? metadata(original) : null, editor: editorState(), pixelCapabilities: pixelCapabilities ? { ...pixelCapabilities, supportedFormats: [...pixelCapabilities.supportedFormats] } : null, compositionCapabilities: compositionCapabilities ? { ...compositionCapabilities } : null, comparison: comparison ? { ...comparison } : null, output });
  const notify = () => { if (alive() && !hidden) try { changed?.(snapshot()); } catch { /* UI callback cannot refund actual owned work. */ } };
  const guard = (version: number, context: TaskContext) => { context.throwIfCancelled(); if (!current(version)) throw new MizarError('CANCELLED', '原图像工作台页面或运行实例已结束'); };
  async function physical<T>(work: () => Promise<T>): Promise<T> { try { return await work(); } catch (error) { if (!admission(error)) { unknown = true; phase = 'unknown'; } throw error; } }
  function keep(image: ManagedImage) {
    if (owned.has(image.id) || [...owned.values()].some(value => value.path === image.path) || editor?.getState().image?.id === image.id) { unknown = true; throw new MizarError('MEDIA_ERROR', '结果复用了已有资源；不会释放原图或借用帧'); }
    owned.set(image.id, metadata(image));
  }
  function release(): Promise<void> {
    if (cleanup) return cleanup;
    const actual = Promise.resolve().then(async () => {
      if (unknown) throw new MizarError('MEDIA_ERROR', '原任务物理状态未知，不重试原生关闭或删除借用中的文件');
      displayed = undefined; phase = 'cleaning';
      if (editor) { const captured = editor; await captured.dispose(); if (editor === captured) editor = undefined; }
      if (canvas) { canvas.dispose(); canvas = undefined; }
      if (owned.size) {
        // Stable mz facade may now point at a new namespace. Never forward the
        // old ledger to it; the original SDK/native owner remains responsible.
        if (!runtime()) throw new MizarError('CANCELLED', '原运行实例已更换，旧ID不能发给新实例');
        const ids = [...owned.keys()]; await mz.releaseFiles({ ids }); ids.forEach(id => owned.delete(id));
      }
      original = undefined; phase = 'idle';
    }).catch(error => { unknown = true; phase = 'unknown'; throw error; }).finally(() => { if (cleanup === actual) cleanup = undefined; notify(); });
    cleanup = actual; notify(); return actual;
  }
  function run(operation: string, work: (version: number, context: TaskContext) => Promise<unknown>): Promise<void> {
    if (!current(revision) || pending || cleanup || unknown) return Promise.resolve();
    const version = ++revision, seq = ++sequence; output = null; let actual: Promise<unknown> | undefined;
    const job = Promise.resolve().then(async () => {
      let result: unknown, error: unknown;
      try { task = queue.submit(context => { guard(version, context); actual = work(version, context); return actual; }); result = await task.result; } catch (cause) { error = cause; }
      await actual?.catch(() => {}); task = undefined;
      if (!current(version)) await release().catch(() => {});
      else { if (!unknown) phase = 'ready'; output = error ? { operation, seq, code: (error as { code?: string })?.code ?? 'MEDIA_ERROR', completed: false } : { operation, seq, result }; }
    }).finally(() => { if (pending === job) pending = undefined; notify(); });
    pending = job; notify(); return job;
  }
  async function source(version: number, context: TaskContext): Promise<ManagedImage> {
    if (original) return original;
    guard(version, context); pixelCapabilities = await mz.getImagePixelCapabilities(); guard(version, context);
    if (!pixelCapabilities.write) throw new MizarError('UNSUPPORTED', '当前实例没有真实RGBA写入后端');
    phase = 'writing'; const bytes = imageWorkbenchPixels();
    const image = await physical(() => mz.writeImagePixels({ data: bytes.buffer, width: 32, height: 24, rowStride: 128, timeout: 30000, signal: context.signal }));
    keep(image); original = metadata(image); guard(version, context); displayed = metadata(image); return image;
  }
  const requireEditor = () => { if (!editor) throw new MizarError('NOT_INITIALIZED', '请先显式创建本面板编辑器'); return editor; };
  function hide() { hidden = true; revision++; output = null; displayed = undefined; task?.cancel(); if (!pending) void release().catch(() => {}); }
  return {
    snapshot,
    pixelCapabilities: () => run('getImagePixelCapabilities', async (version, context) => { guard(version, context); const value = await mz.getImagePixelCapabilities(); guard(version, context); pixelCapabilities = value; return value; }),
    roundTrip: () => run('imagePixels.fixtureRoundTrip', async (version, context) => {
      const image = await source(version, context); guard(version, context);
      if (!pixelCapabilities?.read) throw new MizarError('UNSUPPORTED', '当前实例没有真实RGBA读取后端');
      phase = 'reading'; const value = await physical(() => mz.readImagePixels({ fileId: image.id, timeout: 30000, signal: context.signal })); guard(version, context);
      const actual = new Uint8Array(value.data), expected = imageWorkbenchPixels(), geometry = value.width === 32 && value.height === 24 && value.rowStride === 128 && actual.length === expected.length;
      let differences = 0; if (geometry) for (let i = 0; i < expected.length; i++) if (actual[i] !== expected[i]) differences++;
      comparison = { matched: geometry && differences === 0, expectedBytes: expected.length, actualBytes: actual.length, width: value.width, height: value.height, rowStride: value.rowStride, source: value.source, differentBytes: geometry ? differences : null, alphaMode: value.alphaMode, pixelFormat: value.pixelFormat, colorSpace: value.colorSpace, origin: value.origin };
      if (!comparison.matched) throw new MizarError('MEDIA_ERROR', '真实固定像素回执不匹配；保留实际差异，不模拟通过');
      return { comparison: { ...comparison }, encodedImage: metadata(image) };
    }),
    createEditor: () => run('createImageEditorContext', async (version, context) => {
      if (editor) throw new MizarError('RESOURCE_EXHAUSTED', '本面板已有编辑器'); const image = await source(version, context); guard(version, context);
      phase = 'editing'; const captured = await physical(() => mz.createImageEditorContext({ fileId: image.id, historyLimit: 2, maxHistoryBytes: 1048576, timeout: 30000, signal: context.signal }));
      editor = captured; guard(version, context); displayed = captured.getState().image ? metadata(captured.getState().image!) : undefined;
      return { originalStillOwned: owned.has(image.id), original: metadata(image), state: editorState(), capabilities: captured.getCapabilities() };
    }),
    crop: () => run('imageEditor.crop', async (version, context) => { guard(version, context); const captured = requireEditor(); phase = 'editing'; const value = await physical(() => captured.crop({ rect: { x: 4, y: 3, width: 16, height: 12 }, format: 'png', timeout: 30000, signal: context.signal })); guard(version, context); displayed = value.image ? metadata(value.image) : undefined; return { state: editorState(), originalStillOwned: !!original && owned.has(original.id) }; }),
    rotate90: () => run('imageEditor.rotate90', async (version, context) => { guard(version, context); const captured = requireEditor(); phase = 'editing'; const value = await physical(() => captured.rotate({ degrees: 90, timeout: 30000, signal: context.signal })); guard(version, context); displayed = value.image ? metadata(value.image) : undefined; return { state: editorState(), actualDimensions: { width: value.width, height: value.height }, originalStillOwned: !!original && owned.has(original.id), rotatedPixelsVerified: false }; }),
    rotate45: () => run('imageEditor.rotate45', async (version, context) => { guard(version, context); const captured = requireEditor(); phase = 'editing'; const value = await physical(() => captured.rotate({ degrees: 45, timeout: 30000, signal: context.signal })); guard(version, context); displayed = value.image ? metadata(value.image) : undefined; return { state: editorState(), actualDimensions: { width: value.width, height: value.height }, originalStillOwned: !!original && owned.has(original.id), rotatedPixelsVerified: false }; }),
    grayscale: () => run('imageEditor.filter.grayscale', async (version, context) => {
      guard(version, context); const captured = requireEditor(), before = captured.getState().image;
      if (!before) throw new MizarError('NOT_INITIALIZED', '本编辑器没有实际基线');
      const input = await physical(() => mz.readImagePixels({ fileId: before.id, timeout: 30000, signal: context.signal })); guard(version, context);
      phase = 'editing'; const value = await physical(() => captured.filter({ name: 'grayscale', timeout: 30000, signal: context.signal })); guard(version, context);
      if (!value.image) throw new MizarError('MEDIA_ERROR', '滤镜没有返回新的实际图片'); displayed = metadata(value.image);
      const result = await physical(() => mz.readImagePixels({ fileId: value.image!.id, timeout: 30000, signal: context.signal })); guard(version, context);
      const oldBytes = new Uint8Array(input.data), newBytes = new Uint8Array(result.data);
      const geometry = input.width === result.width && input.height === result.height && input.rowStride === result.rowStride && oldBytes.length === newBytes.length;
      let differentBytes = 0, outsideQuantizationBytes = 0, maxChannelDifference = 0;
      if (geometry) for (let i = 0; i < oldBytes.length; i += 4) {
        const gray = oldBytes[i + 3] ? Math.round((54 * oldBytes[i] + 183 * oldBytes[i + 1] + 19 * oldBytes[i + 2]) / 256) : 0;
        // Actual codecs can quantize straight -> premultiplied -> straight RGB.
        // Keep the observed differences visible; never call this lossless.
        const tolerance = oldBytes[i + 3] > 0 && oldBytes[i + 3] < 255 ? Math.ceil(255 / (2 * oldBytes[i + 3])) : 0;
        for (let channel = 0; channel < 3; channel++) { const difference = Math.abs(newBytes[i + channel] - gray); if (difference) differentBytes++; maxChannelDifference = Math.max(maxChannelDifference, difference); if (difference > tolerance) outsideQuantizationBytes++; }
        if (newBytes[i + 3] !== oldBytes[i + 3]) { differentBytes++; outsideQuantizationBytes++; }
      }
      const matched = geometry && differentBytes === 0, withinQuantization = geometry && outsideQuantizationBytes === 0;
      if (!withinQuantization) throw new MizarError('MEDIA_ERROR', '真实滤镜像素超出声明的alpha量化边界；不模拟成功');
      return { state: editorState(), capabilities: captured.getCapabilities(), actualPixelComparison: { matched, withinQuantization, comparedBytes: newBytes.length, differentBytes, outsideQuantizationBytes, maxChannelDifference, partialAlphaTolerance: 'ceil(255/(2*alpha)); opaque/zero-alpha exact', source: result.source, alphaPreserved: true }, originalStillOwned: !!original && owned.has(original.id) };
    }),
    undo: () => run('imageEditor.undo', async (version, context) => { guard(version, context); const value = requireEditor().undo(); guard(version, context); displayed = value.image ? metadata(value.image) : undefined; return { state: editorState() }; }),
    redo: () => run('imageEditor.redo', async (version, context) => { guard(version, context); const value = requireEditor().redo(); guard(version, context); displayed = value.image ? metadata(value.image) : undefined; return { state: editorState() }; }),
    exportEditor: () => run('imageEditor.exportImage', async (version, context) => { guard(version, context); if (owned.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', '本面板最多持有8个独立生成ID，请先明确释放'); phase = 'editing'; const image = await physical(() => requireEditor().exportImage({ format: 'png', timeout: 30000, signal: context.signal })); keep(image); guard(version, context); displayed = metadata(image); return { exported: metadata(image), originalStillOwned: !!original && owned.has(original.id) }; }),
    drawAdvanced: () => run('canvas.advancedFixture', async (version, context) => {
      guard(version, context); const known = await mz.getImageCompositionCapabilities(); guard(version, context); compositionCapabilities = { ...known };
      if (!known.text || !known.pathCommands || !known.transform) throw new MizarError('UNSUPPORTED', '真实合成器未同时声明文字、曲线与仿射变换');
      if (owned.size >= 8) throw new MizarError('RESOURCE_EXHAUSTED', '本面板最多持有8个独立生成ID，请先明确释放');
      const captured = mz.createCanvasContext({ width: 160, height: 112, background: '#FFFFFF' }); canvas = captured; const caps = captured.getCapabilities();
      try {
        if (!caps.text || !caps.curves || !caps.transforms) throw new MizarError('UNSUPPORTED', '当前Canvas没有对应真实细能力');
        phase = 'drawing'; captured.save(); captured.transform(.9, 0, 0, .9, 12, 8); captured.setFillStyle('#FF4D5E80'); captured.fillRect({ x: 16, y: 62, width: 48, height: 24 }); captured.restore();
        captured.setFillStyle('#D83A48'); captured.setFontSize(22); captured.fillText({ text: 'Mizar', x: 16, y: 12, width: 128, height: 32 });
        captured.setStrokeStyle('#934EB2'); captured.setLineWidth(3); captured.beginPath(); captured.moveTo(16, 76); captured.quadraticCurveTo(80, 32, 144, 76); captured.bezierCurveTo(128, 104, 48, 104, 16, 76); captured.stroke();
        const image = await physical(() => captured.exportImage({ format: 'png', timeout: 30000, signal: context.signal })); keep(image); guard(version, context); displayed = metadata(image);
        return { image: metadata(image), compositionCapabilities: { ...known }, canvasCapabilities: caps, glyphPixelQualityVerified: false };
      } finally { if (!unknown) { captured.dispose(); if (canvas === captured) canvas = undefined; } }
    }),
    clear: () => run('imageWorkbench.releaseOwnResources', async (version, context) => { guard(version, context); const ids = [...owned.keys()]; await release(); guard(version, context); return { acknowledgedReleasedIds: ids, editorDisposed: !editor, remainingOwnedIds: [...owned.keys()] }; }),
    hide,
    show() { if (!alive()) return; hidden = false; notify(); },
    dispose() { if (retired) return; hide(); retired = true; void (pending ?? Promise.resolve()).then(() => release()).catch(() => {}).finally(() => queue.dispose()); },
  };
}
