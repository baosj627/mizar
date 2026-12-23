import { MizarError, normalizeMizarError } from './errors.ts';
import { webViewFields, snapshotWebViewData } from './webview-context-validation.mjs';
import { editorSelection, editorContents, editorContentInput, snapshotEditorContextOptions, text, formatOptions, insertLinkOptions, formats, inlineFormats, blockFormats } from './editor-data.ts';
export { editorSelection, editorContents, editorContentInput, snapshotEditorContextOptions, editorOps, editorHTML } from './editor-data.ts';
import type { WebViewContext, WebViewContextSource, WebViewMessageReceipt, WebViewData } from './webview-context.ts';
import { editorImage, MAX_EDITOR_IMAGE_BYTES, MAX_EDITOR_IMAGES } from './editor-image.ts';
import type { EditorImageEmbedding } from './editor-image.ts';
import { editorImageAsset, MAX_EDITOR_ASSET_BYTES, MAX_EDITOR_ASSET_EDGE } from './editor-assets.ts';
import type { EditorImageAsset } from './editor-assets.ts';
import { sandboxFields, sandboxBase64Size, sandboxDecodeBytes, sandboxUtf8Size } from './sandbox-files.mjs';
export type { EditorImageEmbedding } from './editor-image.ts';
export type { EditorImageAsset } from './editor-assets.ts';

export interface EditorAttributes { bold?: boolean; italic?: boolean; underline?: boolean; color?: string; link?: string; fontSize?: number; fontFamily?: 'system-sans' | 'system-serif' | 'monospace'; backgroundColor?: string; heading?: 1 | 2 | 3; align?: 'left' | 'center' | 'right' | 'justify'; list?: 'bullet' | 'ordered'; indent?: 1 | 2 | 3 | 4 }
export type EditorDeltaOperation = { insert: string; attributes?: EditorAttributes } | { insert: { image: EditorImageEmbedding | EditorImageAsset }; attributes?: never };
export type EditorContentInput = { text: string } | { ops: readonly EditorDeltaOperation[] };
export interface EditorSelection { start: number; end: number }
export interface EditorContents { text: string; html: string; ops: EditorDeltaOperation[]; revision: number; selection: EditorSelection }
export interface EditorContextOptions { contents?: EditorContentInput; timeout?: number; signal?: AbortSignal }
export interface EditorFormatOptions { name: 'bold' | 'italic' | 'underline' | 'color' | 'link' | 'fontSize' | 'fontFamily' | 'backgroundColor' | 'heading' | 'align' | 'list' | 'indent'; value: boolean | string | number }
export interface EditorInsertLinkOptions { text: string; url: string }
/** Only a currently owned small PNG; no URL, data URI or arbitrary file path. */
export interface EditorInsertImageOptions { fileId: string; alt?: string; storage?: 'embedded' | 'asset' }
export interface EditorChange { contents: EditorContents; finished: boolean }
export interface EditorCapabilities {
  ready: boolean; source: WebViewContextSource | null; rendering: 'owned-window';
  formats: readonly EditorFormatOptions['name'][]; selection: boolean; undoRedo: boolean; links: boolean; images: boolean; arbitraryHTML: false;
  maxImageBytes: number; maxImageEdge: number; maxImages: number; assetImages: boolean; maxAssetImageBytes: number; maxAssetImageEdge: number;
}
/** An independent OS-owned editing window, not an inline DOM/HTML editor element. */
export interface EditorContext {
  readonly id: string;
  getCapabilities(): EditorCapabilities;
  getContents(): Promise<EditorContents>;
  setContents(input: EditorContentInput): Promise<EditorContents>;
  insertText(input: { text: string }): Promise<EditorContents>;
  /** Inserts escaped text with an explicit inert HTTP(S) link. Never opens it. */
  insertLink(input: EditorInsertLinkOptions): Promise<EditorContents>;
  insertImage(input: EditorInsertImageOptions): Promise<EditorContents>;
  /** Inline selection formats immediately; inline caret marks wait for input.
   * Block marks apply to intersected paragraphs or the caret's real paragraph;
   * an empty trailing paragraph waits for input without phantom text. */
  format(input: EditorFormatOptions): Promise<EditorContents>;
  removeFormat(): Promise<EditorContents>;
  getSelection(): Promise<EditorSelection>;
  setSelection(input: EditorSelection): Promise<EditorSelection>;
  undo(): Promise<EditorContents>;
  redo(): Promise<EditorContents>;
  onChange(listener: (value: EditorChange) => void): () => void;
  close(): Promise<void>;
  dispose(): Promise<void>;
}
type Operation = 'getContents' | 'setContents' | 'insertText' | 'insertLink' | 'insertImage' | 'format' | 'removeFormat' | 'getSelection' | 'setSelection' | 'undo' | 'redo';
export interface EditorImageSourcePort {
  available(): boolean; readOwned(fileId: string): Promise<unknown>;
  assetsAvailable?(): boolean;
  prepareAsset?(requestId: string, fileId: string): Promise<unknown>;
  bindAssets?(requestId: string, assetIds: string[]): Promise<unknown>;
  releaseAssets?(assetIds: string[]): Promise<unknown>;
}
const cancelled = () => new MizarError('CANCELLED', 'The exact editing document retired');
const fail = (output = false): never => { throw new MizarError(output ? 'SYSTEM_ERROR' : 'INVALID_ARGUMENT', 'Invalid bounded editor document data'); };

/** Compiled document commands need their own actual result, in addition to the
 * existing transport ACK. A received:true receipt is never editing completion. */
export function createOwnedEditorClient(view: WebViewContext, initial: EditorContentInput, deadline: number, signal?: AbortSignal, onClosed?: () => void, imageSource?: EditorImageSourcePort) {
  let dead = false, commandSequence = 0, latest: EditorContents | undefined, off: (() => void) | undefined, closing: Promise<void> | undefined, links = false, images = false, assets = false, preparingImage = false;
  const listeners = new Set<(value: EditorChange) => void>();
  const imageWaiters = new Set<() => void>();
  const inline = { fontSize: false, fontFamily: false, backgroundColor: false };
  const blocks = { heading: false, align: false, list: false, indent: false };
  let pending: { id: string; operation: Operation; features?: { links: boolean; images: boolean; assets: boolean; fontSize: boolean; fontFamily: boolean; backgroundColor: boolean; heading: boolean; align: boolean; list: boolean; indent: boolean }; resolve(value: unknown): void; reject(error: unknown): void } | undefined;
  function currentCommand() { return pending; }
  function releasePending(id: string) { if (pending?.id === id) pending = undefined; }
  const live = () => { if (dead || signal?.aborted || !view.getCapabilities().messaging) throw cancelled(); };
  function retire(error: MizarError = cancelled()) { if (dead) return; dead = true; clearInterval(monitor); off?.(); off = undefined; signal?.removeEventListener('abort', aborted); listeners.clear(); pending?.reject(error); for (const stop of [...imageWaiters]) stop(); }
  function close(): Promise<void> {
    retire(); if (closing) return closing;
    const actual = Promise.resolve().then(() => view.close()).then(() => { onClosed?.(); }); closing = actual;
    void actual.catch(() => { if (closing === actual) closing = undefined; }); return actual;
  }
  const aborted = () => { void close().catch(() => {}); };
  const monitor = setInterval(() => { try { live(); } catch { void close().catch(() => {}); } }, 200);
  function waitImage<T>(actual: Promise<T>, milliseconds: number, late?: (value: T) => void): Promise<T> {
    return new Promise((resolve, reject) => {
      let waiting = true;
      let timer: ReturnType<typeof setTimeout> | undefined;
      const finish = () => { waiting = false; if (timer) clearTimeout(timer); imageWaiters.delete(stop); };
      const stop = () => { if (!waiting) return; finish(); reject(cancelled()); };
      imageWaiters.add(stop);
      timer = setTimeout(() => {
        if (!waiting) return;
        const failure = new MizarError('TIMEOUT', 'The original editor image operation did not settle');
        finish(); reject(failure); retire(failure); void close().catch(() => {});
      }, milliseconds);
      actual.then(value => {
        if (!waiting || dead || signal?.aborted) { stop(); late?.(value); return; }
        finish(); resolve(value);
      }, error => { if (!waiting) return; finish(); reject(error); });
      if (dead || signal?.aborted) stop();
    });
  }
  function retireImage(image: EditorImageAsset) {
    // Physical native bindings/stream leases are retired by the exact window.
    // A failed close keeps the image pinned rather than pretending release.
    void close().then(() => imageSource!.releaseAssets!([image.assetId])).catch(() => {});
  }
  function receive(message: WebViewMessageReceipt) {
    if (dead) return;
    if (message.channel === 'mizar.editor.capabilities') {
      // This optional announcement accompanies an existing successful command;
      // old sealed documents need no new operation, delay or protocol upgrade.
      // Only the current document/command can describe its own extensions. An
      // absent or malformed optional packet never promotes support or retires
      // an otherwise compatible basic editor.
      try {
        const raw = webViewFields(message.data, ['version', 'commandId', 'operation', 'features'], true), current = pending;
        if (Object.keys(raw).length !== 4 || !current || current.operation !== 'setContents' || raw.version !== 1 || raw.commandId !== current.id || raw.operation !== current.operation || current.features !== undefined) return;
        const features = webViewFields(raw.features, ['links', 'images', 'assets', ...inlineFormats, ...blockFormats], true);
        if (typeof features.links === 'boolean' && ['images','assets',...inlineFormats,...blockFormats].every(key => features[key] === undefined || typeof features[key] === 'boolean')) current.features = { links: features.links, images: features.images === true, assets: features.assets === true, fontSize: features.fontSize === true, fontFamily: features.fontFamily === true, backgroundColor: features.backgroundColor === true, heading: features.heading === true, align: features.align === true, list: features.list === true, indent: features.indent === true };
      } catch { /* Optional, unconfirmed extensions remain unavailable. */ }
      return;
    }
    try {
      if (message.channel === 'mizar.editor.result') {
        const raw = webViewFields(message.data, ['version', 'commandId', 'operation', 'ok', 'result', 'errorCode'], true);
        const current = pending;
        if (!current || raw.version !== 1 || raw.commandId !== current.id || raw.operation !== current.operation) return;
        if (raw.ok === false && Object.keys(raw).length === 5 && ['INVALID_ARGUMENT', 'UNSUPPORTED', 'SYSTEM_ERROR', 'CANCELLED', 'RESOURCE_EXHAUSTED', 'MEDIA_ERROR', 'TIMEOUT'].includes(raw.errorCode as string)) current.reject(new MizarError(raw.errorCode as 'SYSTEM_ERROR', 'The local editing document rejected this command'));
        else if (raw.ok === true && Object.keys(raw).length === 5) current.resolve(raw.result);
        else throw new MizarError('SYSTEM_ERROR', 'Malformed actual editor result');
      } else if (message.channel === 'mizar.editor.change') {
        const raw = webViewFields(message.data, ['version', 'contents', 'finished'], true);
        if (Object.keys(raw).length !== 3 || raw.version !== 1 || typeof raw.finished !== 'boolean') return fail(true);
        const value = editorContents(raw.contents);
        if (latest && value.revision < latest.revision) return;
        latest = value;
        for (const listener of [...listeners]) { if (dead) break; try { listener({ contents: editorContents(value), finished: raw.finished }); } catch {} }
      }
    } catch { retire(new MizarError('SYSTEM_ERROR', 'The editor document returned invalid content')); void view.close().catch(() => {}); }
  }
  async function command(operation: Operation, payload: object = {}, creating = false): Promise<unknown> {
    live(); if (pending || preparingImage) throw new MizarError('RESOURCE_EXHAUSTED', 'One editor command is already pending');
    const timeout = creating ? Math.min(8000, deadline - Date.now()) : 8000;
    if (timeout < 1) throw new MizarError('TIMEOUT', 'Editing document preparation deadline expired');
    const id = 'editor-' + ++commandSequence;
    let timer: ReturnType<typeof setTimeout> | undefined;
    const result = new Promise<unknown>((resolve, reject) => {
      pending = { id, operation, resolve, reject };
      timer = setTimeout(() => { const error = new MizarError('TIMEOUT', 'The editing document did not confirm its command'); pending?.reject(error); retire(error); void view.close().catch(() => {}); }, timeout);
    });
    try {
      const [, value] = await Promise.all([view.postMessage({ channel: 'mizar.editor.command', data: snapshotWebViewData({ version: 1, commandId: id, operation, payload }) as WebViewData }), result]);
      live();
      // A feature announcement alone or an actual result without the original
      // transport ACK is not sufficient; validate actual content before even a
      // concurrent capability read can see the optional feature promoted.
      if (operation === 'setContents') { editorContents(value); const confirmed = currentCommand(); links = confirmed?.id === id && confirmed.features?.links === true; images = confirmed?.id === id && confirmed.features?.images === true; assets = confirmed?.id === id && confirmed.features?.assets === true; for (const name of inlineFormats) inline[name] = confirmed?.id === id && confirmed.features?.[name] === true; for (const name of blockFormats) blocks[name] = confirmed?.id === id && confirmed.features?.[name] === true; }
      return value;
    } catch (error) {
      const failure = normalizeMizarError(error, 'SYSTEM_ERROR', 'editorContext.' + operation);
      if (failure.code === 'SYSTEM_ERROR' || failure.code === 'TIMEOUT') { retire(failure); void view.close().catch(() => {}); }
      throw failure;
    } finally { if (timer) clearTimeout(timer); releasePending(id); }
  }
  async function contentsCommand(operation: Operation, payload: object = {}, creating = false): Promise<EditorContents> {
    const raw = await command(operation, payload, creating);
    try { const value = editorContents(raw);
      // A real later user input may arrive between this command's result and
      // the transport ACK. Return its real snapshot, but never roll latest back.
      if (!latest || value.revision >= latest.revision) latest = value;
      return editorContents(value);
    } catch (error) { retire(new MizarError('SYSTEM_ERROR', 'The editor returned invalid content')); void view.close().catch(() => {}); throw error; }
  }
  function requireLinks() { live(); if (!links) throw new MizarError('UNSUPPORTED', 'The exact local editing document has not confirmed safe links'); }
  function requireInline(name: typeof inlineFormats[number]) { live(); if (!inline[name]) throw new MizarError('UNSUPPORTED', 'The exact local editing document has not confirmed ' + name); }
  function requireBlock(name: typeof blockFormats[number]) { live(); if (!blocks[name]) throw new MizarError('UNSUPPORTED', 'The exact local editing document has not confirmed paragraph ' + name); }
  function requireImages(read = false) { live(); if (!images || read && !imageSource?.available()) throw new MizarError('UNSUPPORTED', 'The exact document and owned PNG reader have not confirmed images'); }
  function assetsAvailable() { return imageSource?.assetsAvailable?.() === true && !!imageSource.prepareAsset && !!imageSource.bindAssets && !!imageSource.releaseAssets; }
  function requireAssets() { live(); if (!assets || !assetsAvailable()) throw new MizarError('UNSUPPORTED', 'The exact document and private immutable image provider have not confirmed assets'); }
  function contentAssets(value: EditorContentInput) { return 'ops' in value ? [...new Set(value.ops.flatMap(run => typeof run.insert !== 'string' && 'assetId' in run.insert.image ? [run.insert.image.assetId] : []))] : []; }
  function requireContentsExtensions(value: EditorContentInput) { if ('ops' in value) { if (value.ops.some(run => run.attributes?.link !== undefined)) requireLinks(); for (const name of inlineFormats) if (value.ops.some(run => run.attributes?.[name] !== undefined)) requireInline(name); for (const name of blockFormats) if (value.ops.some(run => run.attributes?.[name] !== undefined)) requireBlock(name); if (value.ops.some(run => typeof run.insert !== 'string' && !('assetId' in run.insert.image))) requireImages(); if (contentAssets(value).length) requireAssets(); } }
  async function bindAssets(ids: string[]) { if (!ids.length) return; requireAssets(); const actual = Promise.resolve().then(() => { live(); return imageSource!.bindAssets!(view.id, ids); }); const result = webViewFields(await waitImage(actual, 8000), ['bound'], true); live(); if (Object.keys(result).length !== 1 || result.bound !== true) throw new MizarError('SYSTEM_ERROR', 'Exact private image resource binding did not settle'); }
  async function restoreContents(value: EditorContentInput, creating = false) {
    const ids = contentAssets(value); if (!ids.length) return contentsCommand('setContents', value, creating);
    if (pending || preparingImage) throw new MizarError('RESOURCE_EXHAUSTED', 'One editor command is already pending'); preparingImage = true;
    try { await bindAssets(ids); live(); preparingImage = false; return await contentsCommand('setContents', value, creating); } finally { preparingImage = false; }
  }
  async function insertAsset(fileId: string, alt: string) {
    requireAssets(); if (pending || preparingImage) throw new MizarError('RESOURCE_EXHAUSTED', 'One editor command is already pending');
    preparingImage = true; let prepared: EditorImageAsset | undefined;
    const actual = Promise.resolve().then(() => { live(); return imageSource!.prepareAsset!(view.id, fileId); }).then(raw => {
      const image = editorImageAsset({ ...webViewFields(raw, ['assetId', 'mimeType', 'size', 'width', 'height'], true), alt }, true);
      return image;
    });
    try { const image = await waitImage(actual, 30000, retireImage); prepared = image; live(); await bindAssets([image.assetId]); live(); preparingImage = false; return await contentsCommand('insertImage', { image }); }
    catch (error) { const failure = normalizeMizarError(error, 'SYSTEM_ERROR', 'editorContext.insertImage'); if (prepared) retireImage(prepared); else if (failure.code === 'SYSTEM_ERROR' || failure.code === 'TIMEOUT') { retire(failure); void close().catch(() => {}); } throw failure; }
    finally { preparingImage = false; }
  }
  const context: EditorContext = {
    id: view.id,
    getCapabilities() { const available = !dead && !signal?.aborted && view.getCapabilities().messaging, confirmedLinks = available && !!latest && links, confirmedImages = available && !!latest && images && imageSource?.available() === true; return { ready: available && !!latest, source: available ? view.getCapabilities().source : null, rendering: 'owned-window', formats: formats.filter(name => name === 'link' ? confirmedLinks : inlineFormats.includes(name as typeof inlineFormats[number]) ? available && !!latest && inline[name as typeof inlineFormats[number]] : blockFormats.includes(name as typeof blockFormats[number]) ? available && !!latest && blocks[name as typeof blockFormats[number]] : true), selection: available && !!latest, undoRedo: available && !!latest, links: confirmedLinks, images: confirmedImages, arbitraryHTML: false, maxImageBytes: MAX_EDITOR_IMAGE_BYTES, maxImageEdge: 256, maxImages: MAX_EDITOR_IMAGES, assetImages: available && !!latest && assets && assetsAvailable(), maxAssetImageBytes: MAX_EDITOR_ASSET_BYTES, maxAssetImageEdge: MAX_EDITOR_ASSET_EDGE }; },
    getContents: () => contentsCommand('getContents'),
    setContents(input) { try { const value = editorContentInput(input); requireContentsExtensions(value); return restoreContents(value); } catch (error) { return Promise.reject(error); } },
    insertText(input) { try { const raw = webViewFields(input, ['text']); if (Object.keys(raw).length !== 1) return fail(); return contentsCommand('insertText', { text: text(raw.text) }); } catch (error) { return Promise.reject(error); } },
    insertLink(input) { try { const value = insertLinkOptions(input); requireLinks(); return contentsCommand('insertLink', value); } catch (error) { return Promise.reject(error); } },
    async insertImage(input) {
      const value = webViewFields(input, ['fileId', 'alt', 'storage']);
      if (typeof value.fileId !== 'string' || !value.fileId || sandboxUtf8Size(value.fileId) > 256 || /[\u0000-\u001f\u007f]/.test(value.fileId) || value.alt !== undefined && (typeof value.alt !== 'string' || /[\u0000-\u001f\u007f-\u009f]/.test(value.alt) || sandboxUtf8Size(value.alt) > 256) || value.storage !== undefined && !['embedded', 'asset'].includes(value.storage as string)) return fail();
      const fileId = value.fileId, alt = value.alt as string | undefined ?? '';
      if (value.storage === 'asset') return insertAsset(fileId, alt);
      requireImages(true); if (pending || preparingImage) throw new MizarError('RESOURCE_EXHAUSTED', 'One editor command is already pending');
      preparingImage = true; let timer: ReturnType<typeof setTimeout> | undefined;
      const timeout = new Promise<never>((_, reject) => { timer = setTimeout(() => { const error = new MizarError('TIMEOUT', 'The owned editor image read did not settle'); retire(error); void view.close().catch(() => {}); reject(error); }, 8000); });
      try {
        const raw = await Promise.race([Promise.resolve().then(() => { live(); return imageSource!.readOwned(fileId); }), timeout]); live();
        let embedding: EditorImageEmbedding;
        try {
          const data = sandboxFields(raw, ['base64', 'size']);
          if (typeof data.base64 !== 'string' || !Number.isSafeInteger(data.size) || Number(data.size) < 33 || Number(data.size) > MAX_EDITOR_IMAGE_BYTES || sandboxBase64Size(data.base64) !== data.size) throw 0;
          const bytes = sandboxDecodeBytes(data.base64), header = new DataView(bytes);
          embedding = editorImage({ base64: data.base64, width: header.getUint32(16), height: header.getUint32(20), alt });
        } catch { throw new MizarError('MEDIA_ERROR', 'Owned editor source must be a complete bounded PNG'); }
        live(); preparingImage = false;
        return await contentsCommand('insertImage', { image: embedding });
      } finally { if (timer) clearTimeout(timer); preparingImage = false; }
    },
    format(input) { try { const value = formatOptions(input); if (value.name === 'link') requireLinks(); if (inlineFormats.includes(value.name as typeof inlineFormats[number])) requireInline(value.name as typeof inlineFormats[number]); if (blockFormats.includes(value.name as typeof blockFormats[number])) requireBlock(value.name as typeof blockFormats[number]); return contentsCommand('format', value); } catch (error) { return Promise.reject(error); } },
    removeFormat: () => contentsCommand('removeFormat'),
    async getSelection() { return (await contentsCommand('getContents')).selection; },
    async setSelection(input) { const range = editorSelection(input, latest?.text); const actual = editorSelection(await command('setSelection', range), undefined, true); if (range.start !== actual.start || range.end !== actual.end) throw new MizarError('SYSTEM_ERROR', 'The actual editing selection did not match'); return actual; },
    undo: () => contentsCommand('undo'), redo: () => contentsCommand('redo'),
    onChange(listener) { live(); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'Editor change listener required'); if (listeners.size >= 32) throw new MizarError('RESOURCE_EXHAUSTED', 'Editor listener limit reached'); const wrapped = (value: EditorChange) => listener(value); listeners.add(wrapped); return () => { listeners.delete(wrapped); }; },
    close, dispose: close,
  };
  async function prepare(): Promise<EditorContext> {
    try { off = view.onMessage(receive); signal?.addEventListener('abort', aborted, { once: true }); live();
      const extended = 'ops' in initial && initial.ops.some(run => typeof run.insert !== 'string' || run.attributes?.link !== undefined || [...inlineFormats,...blockFormats].some(name => run.attributes?.[name] !== undefined));
      await contentsCommand('setContents', extended ? { text: '' } : initial, true);
      if (extended) { requireContentsExtensions(initial); await restoreContents(initial, true); }
      live(); return context; }
    catch (error) { retire(); void view.close().catch(() => {}); throw normalizeMizarError(error, 'SYSTEM_ERROR', 'createEditorContext'); }
  }
  return { context, prepare };
}
