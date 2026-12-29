import { image } from '@kit.ImageKit';
import { drawing, common2D, text } from '@kit.ArkGraphics2D';
import { fileIo, fileUri } from '@kit.CoreFileKit';
import { util } from '@kit.ArkTS';
import { BusinessError } from '@kit.BasicServicesKit';
import { common } from '@kit.AbilityKit';
import { photoAccessHelper } from '@kit.MediaLibraryKit';
import { detectBarcode, scanBarcode, scanCore } from '@kit.ScanKit';
import { DocumentFileLease } from './MizarDocumentAccess';

export interface ImageRect { x: number; y: number; width: number; height: number }
interface ComposePoint { x: number; y: number }
interface ComposeCommand { op: string; x?: number; y?: number; cpx?: number; cpy?: number; cp1x?: number; cp1y?: number; cp2x?: number; cp2y?: number }
interface ComposeStroke { lineCap?: string; lineJoin?: string; miterLimit?: number; lineDash?: number[]; dashOffset?: number }
interface ComposeLayer { type: string; x?: number; y?: number; width?: number; height?: number; color?: string; fileId?: string; fit?: string; points?: ComposePoint[]; lineWidth?: number; transform?: number[]; text?: string; align?: string; fontFamily?: string; fontSize?: number; commands?: ComposeCommand[]; fillRule?: string; opacity?: number; strokeStyle?: ComposeStroke; cells?: string; modules?: number; size?: number }
interface CompositionCapabilities { version: number; rect: boolean; image: boolean; path: boolean; text: boolean; pathCommands: boolean; transform: boolean; pathFill: boolean; multipleContours: boolean; evenOddFill: boolean; measureText: boolean; globalAlpha: boolean; strokeStyle: boolean; registeredFonts: boolean; coordinateSpace: string; maxLayers: number; maxTextLength: number; maxPathCommands: number }
export interface ImageArgs { requestId: string; fileId?: string; timeout?: number; maxWidth?: number; maxHeight?: number; quality?: number; format?: string; rect?: ImageRect; scanType?: string[]; width?: number; height?: number; background?: string; layers?: ComposeLayer[]; text?: string; fontSize?: number; fontFamily?: string }
interface TextMeasurementReceipt { physicalEnded: boolean; errorCode?: string; width?: number; ascent?: number; descent?: number; fontSize?: number; fontFamily?: string; coordinateSpace?: string; source?: string }
export interface ImageFiles {
  acquireDocumentFileLease(id: string): DocumentFileLease | undefined;
  releaseDocumentFileLease(token: string): boolean;
  reserveDownload(id: string, maximum: number): boolean;
  registerDownload(id: string, path: string): boolean;
  discardCaptureFile(id: string, path: string): void;
  releaseCapturedFile(id: string): boolean;
}
interface ImageInfo { width: number; height: number; encodedWidth: number; encodedHeight: number; orientation: number; mimeType: string; size: number }
interface ImageContainer { mimeType: string; hasExif: boolean }
interface ManagedImage { id: string; path: string; size: number; name: string; mimeType: string; type: string; width: number; height: number }
interface ImageScanResult { result: string; scanType: string; format: string }
/** Internal capture receipt, not a new public API or caller-supplied option. */
export interface CaptureImageScanReceipt { physicalEnded: boolean; errorCode?: string; message?: string; result?: ImageScanResult }
interface ImageSaveResult { saved: boolean }
export class MizarImageError extends Error {
  code: string;
  constructor(code: string, message: string) { super(message); this.code = code; }
}
class ImageTask {
  owner: MizarImageProcessor; args: ImageArgs; action: string; source: string; sourceId: string;
  sources: Map<string, string> = new Map<string, string>(); deadline: number;
  leases: Map<string, DocumentFileLease> = new Map<string, DocumentFileLease>();
  ioEnded: boolean = false; cleanupUnknown: boolean = false; outputDiscardStarted: boolean = false;
  unknownFiles: fileIo.File[] = []; unknownPixels: image.PixelMap[] = [];
  unknownSources: image.ImageSource[] = []; unknownPackers: image.ImagePacker[] = [];
  unknownAlbums: photoAccessHelper.PhotoAccessHelper[] = [];
  resourceId: string = util.generateRandomUUID(false); output: string = ''; reserved: boolean = false;
  stage: string = '准备图片';
  albumAccess: boolean = false;
  terminal: boolean = false; timer: number = -1;
  cancelCode: string | undefined = undefined;
  capturePhysicalReceipt: boolean = false;
  resolve: (value: Object | null) => void; reject: (error: MizarImageError) => void;
  constructor(owner: MizarImageProcessor, args: ImageArgs, action: string, sourceId: string, source: string,
    resolve: (value: Object | null) => void, reject: (error: MizarImageError) => void) {
    this.owner = owner; this.args = args; this.action = action; this.sourceId = sourceId; this.source = source; this.resolve = resolve; this.reject = reject;
    if (sourceId) this.sources.set(sourceId, source);
    this.deadline = Date.now() + (args.timeout ?? (action === 'saveImageToPhotosAlbum' ? 120000 : 30000));
  }
  check(): void {
    if (this.terminal) throw new MizarImageError('CANCELLED', 'Image processing cancelled.');
    if (Date.now() >= this.deadline) throw new MizarImageError('TIMEOUT', 'Image processing timed out.');
  }
  cancel(code: string): void {
    if (this.terminal) return;
    this.terminal = true; if (this.timer !== -1) clearTimeout(this.timer); this.timer = -1;
    if (this.action === 'measureText' || this.capturePhysicalReceipt) { this.cancelCode = code; return; }
    this.reject(new MizarImageError(code, code === 'TIMEOUT' ? 'Image processing timed out.' : 'Image processing cancelled.'));
  }
}

/** One actual task across runtimes: native codec operations do not expose a force-abort API. */
export class MizarImageProcessor {
  private static active: ImageTask | undefined = undefined;
  private files: ImageFiles; private cacheDir: string; private disposed: boolean = false;
  private context: common.UIAbilityContext | undefined;
  constructor(files: ImageFiles, cacheDir: string, context?: common.UIAbilityContext) { this.files = files; this.cacheDir = cacheDir; this.context = context; }
  static handles(action: string): boolean { return ['getImageInfo', 'compressImage', 'cropImage', 'scanImage', 'saveImageToPhotosAlbum', 'composeImage', 'measureText', 'cancelImageProcess', 'getImageCompositionCapabilities'].includes(action); }
  private integer(value: number, minimum: number, maximum: number): number {
    if (!Number.isInteger(value) || value < minimum || value > maximum) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid image number.'); return value;
  }
  private id(value: string | undefined): string {
    if (typeof value !== 'string' || value.length < 1 || value.length > 256) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid owned id or requestId.'); return value;
  }
  invoke(action: string, args: ImageArgs): Promise<Object | null> { return this.invokeImage(action, args, false); }
  /** Scanner only: unlike the public logical-cancel Promise, this resolves
   * after run's real FD/source/pixel/packer finally and original lease cleanup.
   * Unacknowledged teardown is explicitly false and keeps the native task slot. */
  scanImageForCapture(args: ImageArgs): Promise<CaptureImageScanReceipt> {
    return this.invokeImage('scanImage', args, true) as Promise<CaptureImageScanReceipt>;
  }
  private invokeImage(action: string, args: ImageArgs, capturePhysicalReceipt: boolean): Promise<Object | null> {
    try {
      if (!args || typeof args !== 'object' || Array.isArray(args)) throw new MizarImageError('INVALID_ARGUMENT', 'Image arguments must be an object.');
      if (action === 'getImageCompositionCapabilities') {
        this.keys(args, []); if (this.disposed) throw new MizarImageError('CANCELLED', 'Runtime disposed.');
        const available = canIUse('SystemCapability.Graphics.Drawing');
        const capabilities: CompositionCapabilities = { version: 1, rect: available, image: available, path: available, text: available, pathCommands: available, transform: available, pathFill: available, multipleContours: available, evenOddFill: available, measureText: available, globalAlpha: available, strokeStyle: available, registeredFonts: false, coordinateSpace: 'image-pixels', maxLayers: 64, maxTextLength: 1024, maxPathCommands: 1024 };
        return Promise.resolve(capabilities);
      }
      const id = this.id(args.requestId);
      if (action === 'cancelImageProcess') {
        const active = MizarImageProcessor.active;
        if (active?.owner === this && active.args.requestId === id) active.cancel('CANCELLED');
        return Promise.resolve(null);
      }
      if (this.disposed) throw new MizarImageError('CANCELLED', 'Runtime disposed.');
      if (action === 'composeImage') return this.startComposition(this.compositionArgs(args));
      if (action === 'measureText') return this.startTextMeasurement(args);
      const scan = action === 'scanImage', save = action === 'saveImageToPhotosAlbum';
      if (scan || save) {
        const allowed = scan ? ['fileId', 'requestId', 'timeout', 'scanType'] : ['fileId', 'requestId', 'timeout'];
        if (Object.keys(args).some((key: string): boolean => !allowed.includes(key)) || (args.timeout !== undefined && typeof args.timeout !== 'number')) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid image action arguments.');
        if (scan && args.scanType !== undefined && (!Array.isArray(args.scanType) || !args.scanType.length || args.scanType.some((value: string): boolean => value !== 'qrCode' && value !== 'barCode'))) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid scanType.');
        if (scan && !canIUse('SystemCapability.Multimedia.Scan.ScanBarcode')) throw new MizarImageError('UNSUPPORTED', 'Image barcode detection is unavailable.');
        if (save && !this.context) throw new MizarImageError('UNSUPPORTED', 'Photo-library host is unavailable.');
      }
      const sourceId = this.id(args.fileId), timeout = this.integer(args.timeout ?? (save ? 120000 : 30000), 1, 600000);
      this.integer(args.quality ?? 80, 1, 100); this.integer(args.maxWidth ?? 8192, 1, 8192); this.integer(args.maxHeight ?? 8192, 1, 8192);
      if (args.format !== undefined && args.format !== 'jpeg' && args.format !== 'png') throw new MizarImageError('INVALID_ARGUMENT', 'Invalid output format.');
      if (action === 'cropImage') {
        if (!args.rect || typeof args.rect !== 'object' || Array.isArray(args.rect)) throw new MizarImageError('INVALID_ARGUMENT', 'Crop rectangle is required.');
        this.integer(args.rect.x, 0, 8192); this.integer(args.rect.y, 0, 8192); this.integer(args.rect.width, 1, 8192); this.integer(args.rect.height, 1, 8192);
      }
      this.retryCleanup();
      if (MizarImageProcessor.active) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Another native image task is still processing.');
      const lease = this.files.acquireDocumentFileLease(sourceId);
      if (!lease) throw new MizarImageError('INVALID_ARGUMENT', 'Image file is not owned or was released.');
      const source = lease.path;
      return new Promise<Object | null>((resolve: (value: Object | null) => void, reject: (error: MizarImageError) => void): void => {
        const task = new ImageTask(this, args, action, sourceId, source, resolve, reject);
        task.capturePhysicalReceipt = capturePhysicalReceipt;
        task.leases.set(sourceId, lease);
        task.output = `${this.cacheDir}/mizar-image-${task.resourceId}.${scan || args.format === 'png' ? 'png' : 'jpg'}`;
        MizarImageProcessor.active = task;
        task.timer = setTimeout((): void => task.cancel('TIMEOUT'), timeout);
        this.run(task);
      });
    } catch (error) { return Promise.reject(error as Error); }
  }
  dispose(): void { this.disposed = true; const active = MizarImageProcessor.active; if (active?.owner === this) active.cancel('CANCELLED'); this.retryCleanup(); }
  private closeFile(task: ImageTask, value: fileIo.File): boolean {
    try { fileIo.closeSync(value); return true; }
    catch (_) { task.cleanupUnknown = true; task.unknownFiles.push(value); return false; }
  }
  private async releasePixels(task: ImageTask, value: image.PixelMap): Promise<boolean> {
    try { await value.release(); return true; }
    catch (_) { task.cleanupUnknown = true; task.unknownPixels.push(value); return false; }
  }
  private async releaseSource(task: ImageTask, value: image.ImageSource): Promise<boolean> {
    try { await value.release(); return true; }
    catch (_) { task.cleanupUnknown = true; task.unknownSources.push(value); return false; }
  }
  private async releasePacker(task: ImageTask, value: image.ImagePacker): Promise<boolean> {
    try { await value.release(); return true; }
    catch (_) { task.cleanupUnknown = true; task.unknownPackers.push(value); return false; }
  }
  private async releaseAlbum(task: ImageTask, value: photoAccessHelper.PhotoAccessHelper): Promise<boolean> {
    try { await value.release(); return true; }
    catch (_) { task.cleanupUnknown = true; task.unknownAlbums.push(value); return false; }
  }
  /** Only exact lease tokens and owned-ledger cleanup may be retried. Unknown
   * FD/codec releases are retained, never retried by a potentially reused ID. */
  private releaseKnown(task: ImageTask): boolean {
    if (!task.ioEnded || task.cleanupUnknown) return false;
    for (const entry of Array.from(task.leases.entries())) {
      try { if (this.files.releaseDocumentFileLease(entry[1].token)) task.leases.delete(entry[0]); } catch (_) {}
    }
    return task.leases.size === 0;
  }
  private discardOutput(task: ImageTask): boolean {
    if (!task.reserved) return true;
    try {
      if (!task.outputDiscardStarted) { this.files.discardCaptureFile(task.resourceId, task.output); task.outputDiscardStarted = true; }
      if (!this.files.releaseCapturedFile(task.resourceId)) return false;
      task.reserved = false; return true;
    } catch (_) { return false; }
  }
  private retryCleanup(): void {
    const task = MizarImageProcessor.active;
    if (!task || task.owner !== this || !task.terminal || !this.releaseKnown(task)) return;
    if (this.discardOutput(task) && MizarImageProcessor.active === task) MizarImageProcessor.active = undefined;
  }
  private finish(task: ImageTask, result: Object | null, failed: MizarImageError | undefined): void {
    task.ioEnded = true;
    if (!task.terminal) { try { task.check(); } catch (error) { failed = error as MizarImageError; } }
    let released = this.releaseKnown(task);
    if (!released) failed = new MizarImageError('MEDIA_ERROR', 'Native image cleanup was not acknowledged; its physical slot is retained.');
    if (released && !failed && !task.terminal && !this.disposed && task.reserved && task.action !== 'scanImage') {
      let registered = false; try { registered = this.files.registerDownload(task.resourceId, task.output); } catch (_) {}
      if (registered) task.reserved = false;
      else failed = new MizarImageError('RESOURCE_EXHAUSTED', 'Output could not be registered.');
    }
    if (released && task.reserved && !this.discardOutput(task)) { released = false; failed = new MizarImageError('MEDIA_ERROR', 'Owned image output cleanup was not acknowledged.'); }
    if (released && MizarImageProcessor.active === task) MizarImageProcessor.active = undefined;
    if (task.timer !== -1) clearTimeout(task.timer); task.timer = -1;
    if (task.capturePhysicalReceipt) {
      const code: string | undefined = task.cancelCode ?? failed?.code ?? (this.disposed ? 'CANCELLED' : undefined);
      const receipt: CaptureImageScanReceipt = { physicalEnded: released };
      if (code) { receipt.errorCode = code; receipt.message = failed?.message; }
      if (!released && !code) receipt.errorCode = 'MEDIA_ERROR';
      if (released && !code) receipt.result = result as ImageScanResult;
      task.terminal = true; try { task.resolve(receipt); } catch (_) {} return;
    }
    if (task.action === 'measureText') {
      if (released) {
        const code: string | undefined = task.cancelCode ?? failed?.code ?? (this.disposed ? 'CANCELLED' : undefined);
        const receipt: TextMeasurementReceipt = code ? { physicalEnded: true, errorCode: code } : result as TextMeasurementReceipt;
        task.terminal = true; try { task.resolve(receipt); } catch (_) {} return;
      }
      // Unconfirmed physical teardown must not be labelled an ended worker.
      task.reject(failed ?? new MizarImageError('MEDIA_ERROR', 'Measurement completion is unknown.')); return;
    }
    if (!task.terminal) {
      task.terminal = true;
      try { if (failed) task.reject(failed); else if (this.disposed) task.reject(new MizarImageError('CANCELLED', 'Runtime disposed.')); else task.resolve(result); } catch (_) {}
    }
  }
  private keys(value: Object, allowed: string[]): void {
    if (!value || typeof value !== 'object' || Array.isArray(value) || Object.keys(value).some((key: string): boolean => !allowed.includes(key))) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid composition fields.');
  }
  private finite(value: number | undefined, minimum: number, maximum: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < minimum || value > maximum) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid composition coordinate.'); return value;
  }
  private color(value: string | undefined): string {
    if (typeof value !== 'string' || (value.length !== 7 && value.length !== 9) || !/^#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(value)) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid composition color.'); return value;
  }
  private compositionArgs(args: ImageArgs): ImageArgs {
    this.keys(args, ['width', 'height', 'background', 'format', 'quality', 'layers', 'timeout', 'requestId']);
    const width = this.integer(args.width!, 1, 4096), height = this.integer(args.height!, 1, 4096);
    if (width * height > 8000000) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Composition exceeds 8 MP.');
    const format = args.format === undefined ? 'png' : args.format;
    if (format !== 'png' && format !== 'jpeg') throw new MizarImageError('INVALID_ARGUMENT', 'Invalid output format.');
    const result: ImageArgs = { requestId: this.id(args.requestId), width: width, height: height, format: format,
      quality: this.integer(args.quality === undefined ? 80 : args.quality, 1, 100), timeout: this.integer(args.timeout === undefined ? 30000 : args.timeout, 1, 600000),
      background: this.color(args.background === undefined ? '#00000000' : args.background), layers: [] };
    if (!Array.isArray(args.layers) || args.layers.length < 1 || args.layers.length > 64) throw new MizarImageError('INVALID_ARGUMENT', 'Expected 1..64 composition layers.');
    let images = 0, points = 0, commandCount = 0;
    for (const layer of args.layers) {
      if (!layer || typeof layer !== 'object' || Array.isArray(layer)) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid composition layer.');
      let transform: number[] | undefined = undefined;
      if (layer.transform !== undefined) {
        if (!Array.isArray(layer.transform) || layer.transform.length !== 6) throw new MizarImageError('INVALID_ARGUMENT', 'Transform requires six coefficients.');
        const copied: number[] = []; for (let index = 0; index < 6; index++) { const minimum: number = index < 4 ? -16 : -8192, maximum: number = index < 4 ? 16 : 8192; const coefficient: number = this.finite(layer.transform[index], minimum, maximum); copied.push(coefficient); }
        transform = copied;
      }
      if (layer.type === 'path') {
        this.keys(layer, ['type', 'points', 'color', 'lineWidth', 'transform', 'opacity', 'strokeStyle']);
        if (!Array.isArray(layer.points) || layer.points.length < 1 || layer.points.length > 1024) throw new MizarImageError('INVALID_ARGUMENT', 'Expected 1..1024 path points.');
        points += layer.points.length; if (points > 4096) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Composition exceeds 4096 points.');
        const path: ComposeLayer = { type: 'path', color: this.color(layer.color), lineWidth: this.finite(layer.lineWidth, 0.5, 64), points: [] };
        for (const point of layer.points) { this.keys(point, ['x', 'y']); path.points!.push({ x: this.finite(point.x, 0, width), y: this.finite(point.y, 0, height) }); }
        result.layers!.push(path);
      } else if (layer.type === 'pathCommands') {
        this.keys(layer, ['type', 'commands', 'color', 'lineWidth', 'transform', 'fillRule', 'opacity', 'strokeStyle']);
        if (layer.fillRule !== undefined && layer.fillRule !== 'nonzero' && layer.fillRule !== 'evenodd') throw new MizarImageError('INVALID_ARGUMENT', 'Invalid contour fill rule.');
        if (!Array.isArray(layer.commands) || layer.commands.length < 1 || layer.commands.length > 256) throw new MizarImageError('INVALID_ARGUMENT', 'Expected 1..256 curve commands.');
        commandCount += layer.commands.length; if (commandCount > 1024) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Composition exceeds 1024 curve commands.');
        const curve: ComposeLayer = { type: 'pathCommands', color: this.color(layer.color), lineWidth: this.finite(layer.lineWidth, 0.5, 64), commands: [] };
        if (layer.fillRule !== undefined) curve.fillRule = layer.fillRule;
        let contours: number = 0, closed: boolean = false;
        for (let index = 0; index < layer.commands.length; index++) {
          const command = layer.commands[index]; this.keys(command, ['op', 'x', 'y', 'cpx', 'cpy', 'cp1x', 'cp1y', 'cp2x', 'cp2y']);
          if (index === 0 && command.op !== 'M' || closed && command.op !== 'M') throw new MizarImageError('INVALID_ARGUMENT', 'Closed contour requires a new M.');
          if (command.op === 'M') { contours++; if (contours > 16) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Composition exceeds 16 contours per layer.'); closed = false; }
          else if (command.op === 'Z') closed = true;
          let item: ComposeCommand;
          if (command.op === 'M' || command.op === 'L') { this.keys(command, ['op', 'x', 'y']); item = { op: command.op, x: this.finite(command.x, 0, width), y: this.finite(command.y, 0, height) }; points++; }
          else if (command.op === 'Q') { this.keys(command, ['op', 'cpx', 'cpy', 'x', 'y']); item = { op: 'Q', cpx: this.finite(command.cpx, 0, width), cpy: this.finite(command.cpy, 0, height), x: this.finite(command.x, 0, width), y: this.finite(command.y, 0, height) }; points += 2; }
          else if (command.op === 'C') { this.keys(command, ['op', 'cp1x', 'cp1y', 'cp2x', 'cp2y', 'x', 'y']); item = { op: 'C', cp1x: this.finite(command.cp1x, 0, width), cp1y: this.finite(command.cp1y, 0, height), cp2x: this.finite(command.cp2x, 0, width), cp2y: this.finite(command.cp2y, 0, height), x: this.finite(command.x, 0, width), y: this.finite(command.y, 0, height) }; points += 3; }
          else if (command.op === 'Z') { this.keys(command, ['op']); item = { op: 'Z' }; }
          else throw new MizarImageError('INVALID_ARGUMENT', 'Invalid curve command.');
          if (points > 4096) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Composition exceeds 4096 anchors and controls.'); curve.commands!.push(item);
        }
        result.layers!.push(curve);
      } else if (layer.type === 'qrMatrix') {
        this.keys(layer, ['type', 'cells', 'modules', 'x', 'y', 'size']);
        if (++images > 8) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Composition exceeds 8 image placements.');
        const modules = this.integer(layer.modules!, 1, 185);
        const size = this.integer(layer.size!, Math.max(16, modules), 1024);
        if (typeof layer.cells !== 'string' || layer.cells.length !== modules * modules || /[^01]/.test(layer.cells)) {
          throw new MizarImageError('INVALID_ARGUMENT', 'Invalid QR matrix.');
        }
        result.layers!.push({ type: 'qrMatrix', cells: layer.cells, modules: modules, size: size,
          x: this.integer(layer.x!, 0, width - size), y: this.integer(layer.y!, 0, height - size) });
      } else if (layer.type === 'rect' || layer.type === 'image' || layer.type === 'text') {
        this.keys(layer, layer.type === 'rect' ? ['type', 'x', 'y', 'width', 'height', 'color', 'transform', 'opacity'] : layer.type === 'text' ? ['type', 'text', 'x', 'y', 'width', 'height', 'fontSize', 'color', 'align', 'fontFamily', 'transform', 'opacity'] : ['type', 'x', 'y', 'width', 'height', 'fileId', 'fit', 'transform', 'opacity']);
        const x = this.finite(layer.x, 0, width), y = this.finite(layer.y, 0, height), w = this.finite(layer.width, 0, 4096), h = this.finite(layer.height, 0, 4096);
        const quarterTurn: boolean = layer.type === 'image' && layer.fit === 'stretch' && x === 0 && y === 0 && w === height && h === width && transform !== undefined &&
          ((transform[0] === 0 && transform[1] === 1 && transform[2] === -1 && transform[3] === 0 && transform[4] === h && transform[5] === 0) ||
           (transform[0] === 0 && transform[1] === -1 && transform[2] === 1 && transform[3] === 0 && transform[4] === 0 && transform[5] === w));
        if (w <= 0 || h <= 0 || (!quarterTurn && (x + w > width || y + h > height))) throw new MizarImageError('INVALID_ARGUMENT', 'Composition rectangle is outside the canvas.');
        const item: ComposeLayer = { type: layer.type, x: x, y: y, width: w, height: h };
        if (layer.type === 'rect') item.color = this.color(layer.color);
        else if (layer.type === 'text') {
          item.text = this.compositionText(layer.text); item.color = this.color(layer.color); item.fontSize = this.finite(layer.fontSize, 1, 256);
          item.align = layer.align === undefined ? 'left' : layer.align; item.fontFamily = layer.fontFamily === undefined ? 'system' : layer.fontFamily;
          if (!['left', 'center', 'right'].includes(item.align) || item.fontFamily !== 'system') throw new MizarImageError('INVALID_ARGUMENT', 'Only system-font text supported.');
        }
        else {
          if (++images > 8) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Composition exceeds 8 image placements.');
          item.fileId = this.id(layer.fileId); item.fit = layer.fit === undefined ? 'contain' : layer.fit;
          if (!['contain', 'cover', 'stretch'].includes(item.fit)) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid image fit.');
        }
        result.layers!.push(item);
      } else throw new MizarImageError('INVALID_ARGUMENT', 'Unknown composition layer.');
      if (transform !== undefined) result.layers![result.layers!.length - 1].transform = transform;
      if (layer.opacity !== undefined) result.layers![result.layers!.length - 1].opacity = this.finite(layer.opacity, 0, 1);
      if (layer.strokeStyle !== undefined) result.layers![result.layers!.length - 1].strokeStyle = this.compositionStroke(layer.strokeStyle);
    }
    return result;
  }
  private compositionStroke(raw: ComposeStroke): ComposeStroke {
    this.keys(raw, ['lineCap', 'lineJoin', 'miterLimit', 'lineDash', 'dashOffset']);
    const cap = raw.lineCap === undefined ? 'round' : raw.lineCap, join = raw.lineJoin === undefined ? 'round' : raw.lineJoin;
    if (!['butt', 'round', 'square'].includes(cap) || !['miter', 'round', 'bevel'].includes(join)) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid stroke cap or join.');
    const dash = raw.lineDash === undefined ? [] : raw.lineDash, copied: number[] = [];
    if (!Array.isArray(dash) || dash.length > 16) throw new MizarImageError('INVALID_ARGUMENT', 'Dash pattern exceeds 16 entries.');
    for (let index = 0; index < dash.length; index++) copied.push(this.finite(dash[index], 0, 1024));
    if (copied.length > 0 && !copied.some((value: number): boolean => value > 0)) throw new MizarImageError('INVALID_ARGUMENT', 'Dash pattern requires a positive interval.');
    return { lineCap: cap, lineJoin: join, miterLimit: this.finite(raw.miterLimit === undefined ? 10 : raw.miterLimit, 1, 64), lineDash: copied, dashOffset: this.finite(raw.dashOffset === undefined ? 0 : raw.dashOffset, -8192, 8192) };
  }
  private strokePen(layer: ComposeLayer): drawing.Pen {
    const style = layer.strokeStyle, pen = new drawing.Pen(); pen.setAntiAlias(true); pen.setColor(this.drawColor(layer.color!, layer.opacity)); pen.setStrokeWidth(layer.lineWidth!);
    pen.setCapStyle(style?.lineCap === 'butt' ? drawing.CapStyle.FLAT_CAP : style?.lineCap === 'square' ? drawing.CapStyle.SQUARE_CAP : drawing.CapStyle.ROUND_CAP);
    pen.setJoinStyle(style?.lineJoin === 'miter' ? drawing.JoinStyle.MITER_JOIN : style?.lineJoin === 'bevel' ? drawing.JoinStyle.BEVEL_JOIN : drawing.JoinStyle.ROUND_JOIN);
    if (style) { pen.setMiterLimit(style.miterLimit!); const dash = style.lineDash!; if (dash.length) pen.setPathEffect(drawing.PathEffect.createDashPathEffect(dash.length % 2 ? [...dash, ...dash] : dash, style.dashOffset!)); }
    return pen;
  }
  private compositionText(value: string | undefined): string {
    if (typeof value !== 'string' || value.length < 1 || value.length > 1024) throw new MizarImageError('INVALID_ARGUMENT', 'Invalid text length.');
    let bytes = 0;
    for (let index = 0; index < value.length; index++) {
      const unit = value.charCodeAt(index);
      if (unit < 32 || (unit >= 127 && unit <= 159) || unit === 0x2028 || unit === 0x2029) throw new MizarImageError('INVALID_ARGUMENT', 'Text must be one line.');
      if (unit >= 0xD800 && unit <= 0xDBFF) { const low = value.charCodeAt(++index); if (!(low >= 0xDC00 && low <= 0xDFFF)) throw new MizarImageError('INVALID_ARGUMENT', 'Unpaired surrogate.'); bytes += 4; }
      else if (unit >= 0xDC00 && unit <= 0xDFFF) throw new MizarImageError('INVALID_ARGUMENT', 'Unpaired surrogate.');
      else bytes += unit < 128 ? 1 : unit < 2048 ? 2 : 3;
    }
    if (bytes > 4096) throw new MizarImageError('INVALID_ARGUMENT', 'Text exceeds UTF-8 bound.'); return value;
  }
  private composeText(canvas: drawing.Canvas, layer: ComposeLayer): void {
    const style: text.ParagraphStyle = { align: text.TextAlign.LEFT, maxLines: 1 };
    const font: text.TextStyle = { fontSize: layer.fontSize!, color: this.drawColor(layer.color!, layer.opacity) };
    const builder = new text.ParagraphBuilder(style, text.FontCollection.getGlobalInstance()); builder.pushStyle(font); builder.addText(layer.text!);
    const paragraph = builder.build();
    // Use a bounded wide layout to avoid wrapping or implicit squeezing; clip the requested box.
    paragraph.layoutSync(Math.max(layer.width!, layer.fontSize! * layer.text!.length * 4));
    const advance = paragraph.getLongestLine(), offset = layer.align === 'center' ? (layer.width! - advance) / 2 : layer.align === 'right' ? layer.width! - advance : 0;
    canvas.clipRect({ left: layer.x!, top: layer.y!, right: layer.x! + layer.width!, bottom: layer.y! + layer.height! }, drawing.ClipOp.INTERSECT);
    paragraph.paint(canvas, layer.x! + offset, layer.y!);
  }
  private startTextMeasurement(input: ImageArgs): Promise<Object | null> {
    this.keys(input, ['requestId', 'text', 'fontSize', 'fontFamily', 'timeout']);
    const args: ImageArgs = { requestId: this.id(input.requestId), text: this.compositionText(input.text), fontSize: this.finite(input.fontSize, 1, 256), fontFamily: 'system', timeout: this.integer(input.timeout ?? 5000, 1, 120000) };
    if (input.fontFamily !== 'system') throw new MizarImageError('INVALID_ARGUMENT', 'Only system-font measurement supported.');
    if (!canIUse('SystemCapability.Graphics.Drawing')) throw new MizarImageError('UNSUPPORTED', 'Actual text layout is unavailable.');
    this.retryCleanup(); if (MizarImageProcessor.active) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Another native image task is still processing.');
    return new Promise<Object | null>((resolve: (value: Object | null) => void, reject: (error: MizarImageError) => void): void => {
      const task = new ImageTask(this, args, 'measureText', '', '', resolve, reject); MizarImageProcessor.active = task;
      // No source file, owned lease, output reservation, pixelmap or codec.
      task.timer = setTimeout((): void => task.cancel('TIMEOUT'), args.timeout!); this.run(task);
    });
  }
  private measureText(task: ImageTask): TextMeasurementReceipt {
    task.check(); const builder = new text.ParagraphBuilder({ align: text.TextAlign.LEFT, maxLines: 1 }, text.FontCollection.getGlobalInstance());
    builder.pushStyle({ fontSize: task.args.fontSize! }); builder.addText(task.args.text!); const paragraph = builder.build();
    // Constant bounded layout width is not a text-width estimate. All returned
    // metrics come from the actual shaped paragraph and its actual line.
    paragraph.layoutSync(1048576); const lines = paragraph.getLineMetrics();
    if (lines.length !== 1) throw new MizarImageError('MEDIA_ERROR', 'Actual single-line metrics are unavailable.');
    const width = this.measuredMetric(paragraph.getLongestLine()), ascent = this.measuredMetric(lines[0].ascent), descent = this.measuredMetric(lines[0].descent); task.check();
    return { physicalEnded: true, width: width, ascent: ascent, descent: descent, fontSize: task.args.fontSize!, fontFamily: 'system', coordinateSpace: 'image-pixels', source: 'harmony-paragraph' };
  }
  private measuredMetric(value: number): number {
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0 || value > 1048576) throw new MizarImageError('MEDIA_ERROR', 'Invalid actual text metric.'); return value;
  }
  private startComposition(args: ImageArgs): Promise<Object | null> {
    this.retryCleanup();
    if (MizarImageProcessor.active) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Another native image task is still processing.');
    // Acquire the complete de-duplicated set synchronously; no asynchronous gap may expose half a task.
    return new Promise<Object | null>((resolve: (value: Object | null) => void, reject: (error: MizarImageError) => void): void => {
      const task = new ImageTask(this, args, 'composeImage', '', '', resolve, reject);
      task.output = `${this.cacheDir}/mizar-image-${task.resourceId}.${args.format === 'png' ? 'png' : 'jpg'}`;
      MizarImageProcessor.active = task;
      try {
        for (const layer of args.layers!) if (layer.type === 'image' && !task.sources.has(layer.fileId!)) {
          const lease = this.files.acquireDocumentFileLease(layer.fileId!);
          if (!lease) throw new MizarImageError('INVALID_ARGUMENT', 'Image file is not owned or was released.');
          task.sources.set(layer.fileId!, lease.path); task.leases.set(layer.fileId!, lease);
        }
      } catch (error) { this.finish(task, null, error instanceof MizarImageError ? error : new MizarImageError('MEDIA_ERROR', 'Owned image input was unavailable.')); return; }
      task.timer = setTimeout((): void => task.cancel('TIMEOUT'), args.timeout!); this.run(task);
    });
  }
  private dimensions(width: number, height: number): void {
    if (!Number.isInteger(width) || !Number.isInteger(height) || width < 1 || height < 1) throw new MizarImageError('MEDIA_ERROR', 'Invalid image dimensions.');
    if (width > 8192 || height > 8192 || width * height > 24000000) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Images are limited to 8192 per edge and 24 MP.');
  }
  private async read(task: ImageTask, fd: number, offset: number, length: number): Promise<DataView> {
    task.check(); fileIo.lseek(fd, offset, fileIo.WhenceType.SEEK_SET);
    const buffer = new ArrayBuffer(length); let loaded = 0;
    while (loaded < length) {
      const part = new ArrayBuffer(length - loaded), count = await fileIo.read(fd, part);
      task.check(); if (count <= 0 || count > part.byteLength) throw new MizarImageError('MEDIA_ERROR', 'Truncated image container.');
      new Uint8Array(buffer).set(new Uint8Array(part, 0, count), loaded); loaded += count;
    }
    return new DataView(buffer);
  }
  private async container(task: ImageTask, fd: number, size: number): Promise<ImageContainer> {
    if (size < 8) throw new MizarImageError('UNSUPPORTED', 'Only static JPEG and PNG are supported.');
    const magic = await this.read(task, fd, 0, 8);
    if (magic.getUint32(0) === 0x89504e47 && magic.getUint32(4) === 0x0d0a1a0a) {
      let offset = 8, header = false, end = false, hasExif = false;
      while (offset + 12 <= size) {
        const chunk = await this.read(task, fd, offset, 8), count = chunk.getUint32(0), type = chunk.getUint32(4);
        if (count > size - offset - 12) throw new MizarImageError('MEDIA_ERROR', 'Malformed PNG chunk.');
        if (!header && (type !== 0x49484452 || count !== 13)) throw new MizarImageError('MEDIA_ERROR', 'Missing PNG header.');
        if (type === 0x6163544c) throw new MizarImageError('UNSUPPORTED', 'Animated images are unsupported.');
        if (type === 0x65584966) hasExif = true;
        if (!header) { const dimensions = await this.read(task, fd, offset + 8, 8); this.dimensions(dimensions.getUint32(0), dimensions.getUint32(4)); header = true; }
        offset += count + 12; if (type === 0x49454e44) { end = count === 0; break; }
      }
      if (!header || !end) throw new MizarImageError('MEDIA_ERROR', 'Incomplete PNG.'); return { mimeType: 'image/png', hasExif: hasExif };
    }
    if (magic.getUint16(0) !== 0xffd8) throw new MizarImageError('UNSUPPORTED', 'Only static JPEG and PNG are supported.');
    let offset = 2, hasExif = false;
    while (offset + 2 <= size) {
      let marker = await this.read(task, fd, offset, 2); if (marker.getUint8(0) !== 255) throw new MizarImageError('MEDIA_ERROR', 'Malformed JPEG marker.');
      while (marker.getUint8(1) === 255) { offset++; marker = await this.read(task, fd, offset, 2); }
      const type = marker.getUint8(1); offset += 2; if (type === 0xda || type === 0xd9) break;
      if (type === 1 || (type >= 0xd0 && type <= 0xd7)) continue;
      const field = await this.read(task, fd, offset, 2), count = field.getUint16(0);
      if (count < 2 || count > size - offset) throw new MizarImageError('MEDIA_ERROR', 'Malformed JPEG segment.');
      if (type === 0xe1 && count >= 8) { const signature = await this.read(task, fd, offset + 2, 6); if (signature.getUint32(0) === 0x45786966 && signature.getUint16(4) === 0) hasExif = true; }
      if (type === 0xe2 && count >= 6) { const signature = await this.read(task, fd, offset + 2, 4); if (signature.getUint32(0) === 0x4d504600) throw new MizarImageError('UNSUPPORTED', 'Multi-picture JPEG is unsupported.'); }
      offset += count;
    }
    return { mimeType: 'image/jpeg', hasExif: hasExif };
  }
  private async sourceOrientation(task: ImageTask, source: image.ImageSource, container: ImageContainer): Promise<number> {
    task.check();
    // 合成二维码等静态 PNG 本来就没有 EXIF，不让“没有元数据”变成图片处理失败。
    // 只在已校验容器确实不含 EXIF 时采用正常方向；存在 EXIF 的解析异常和非法方向仍向上抛出。
    if (!container.hasExif) return 1;
    task.stage = '读取图片方向';
    const value = await source.getImageProperty(image.PropertyKey.ORIENTATION, { defaultValue: 'Top-left' });
    task.check(); return this.orientation(value);
  }
  private orientation(value: string): number {
    const names: string[] = ['Top-left', 'Top-right', 'Bottom-right', 'Bottom-left', 'Left-top', 'Right-top', 'Right-bottom', 'Left-bottom'];
    const index = names.indexOf(value); if (index >= 0) return index + 1;
    if (/^[1-8]$/.test(value)) return Number(value);
    throw new MizarImageError('MEDIA_ERROR', 'Invalid EXIF orientation.');
  }
  /** Inverse EXIF mapping from the caller's normalized rectangle to encoded pixels. */
  private rawRegion(rect: ImageRect, orientation: number, width: number, height: number): image.Region {
    let x = rect.x, y = rect.y, w = rect.width, h = rect.height;
    switch (orientation) {
      case 2: x = width - rect.x - w; break;
      case 3: x = width - rect.x - w; y = height - rect.y - h; break;
      case 4: y = height - rect.y - h; break;
      case 5: x = rect.y; y = rect.x; w = rect.height; h = rect.width; break;
      case 6: x = rect.y; y = height - rect.x - rect.width; w = rect.height; h = rect.width; break;
      case 7: x = width - rect.y - rect.height; y = height - rect.x - rect.width; w = rect.height; h = rect.width; break;
      case 8: x = width - rect.y - rect.height; y = rect.x; w = rect.height; h = rect.width; break;
    }
    return { x: x, y: y, size: { width: w, height: h } };
  }
  private async run(task: ImageTask): Promise<void> {
    let fd: fileIo.File | undefined = undefined, destination: fileIo.File | undefined = undefined;
    let source: image.ImageSource | undefined = undefined, pixels: image.PixelMap | undefined = undefined, background: image.PixelMap | undefined = undefined, packer: image.ImagePacker | undefined = undefined;
    let result: Object | null = null, failed: MizarImageError | undefined = undefined;
    try {
      if (task.action === 'composeImage') result = await this.compose(task);
      else if (task.action === 'measureText') { task.stage = '测量图片文字'; await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 0); }); result = this.measureText(task); }
      else {
      task.check(); task.stage = '读取图片容器'; const size = fileIo.statSync(task.source).size;
      if (size > 52428800) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Input image exceeds 50 MiB.');
      fd = fileIo.openSync(task.source, fileIo.OpenMode.READ_ONLY);
      const container = await this.container(task, fd.fd, size), mime = container.mimeType; task.check(); fileIo.lseek(fd.fd, 0, fileIo.WhenceType.SEEK_SET);
      task.stage = '读取图片信息'; source = image.createImageSource(fd.fd); const metadata = await source.getImageInfo(); task.check();
      const encodedWidth = metadata.size.width, encodedHeight = metadata.size.height; this.dimensions(encodedWidth, encodedHeight);
      if (metadata.mimeType !== mime) throw new MizarImageError('MEDIA_ERROR', 'Image container does not match decoder.');
      if (await source.getFrameCount() !== 1) throw new MizarImageError('UNSUPPORTED', 'Animated or multi-image sources are unsupported.');
      const orientation = await this.sourceOrientation(task, source, container); task.check();
      const swapped = orientation >= 5, width = swapped ? encodedHeight : encodedWidth, height = swapped ? encodedWidth : encodedHeight;
      if (task.action === 'getImageInfo') {
        const info: ImageInfo = { width: width, height: height, encodedWidth: encodedWidth, encodedHeight: encodedHeight, orientation: orientation, mimeType: mime, size: size }; result = info;
      } else if (task.action === 'saveImageToPhotosAlbum') {
        task.stage = '保存图片到相册'; result = await this.save(task, fd.fd, size, mime);
      } else {
        const rect: ImageRect = task.action === 'cropImage' ? task.args.rect! : { x: 0, y: 0, width: width, height: height };
        if (rect.x + rect.width > width || rect.y + rect.height > height) throw new MizarImageError('INVALID_ARGUMENT', 'Crop rectangle is outside the oriented image.');
        const fit = Math.min(1, (task.args.maxWidth ?? 8192) / rect.width, (task.args.maxHeight ?? 8192) / rect.height);
        const outWidth = Math.max(1, Math.floor(rect.width * fit)), outHeight = Math.max(1, Math.floor(rect.height * fit)); this.dimensions(outWidth, outHeight);
        if (8 * Math.max(encodedWidth * encodedHeight, outWidth * outHeight) + 52428800 > 268435456) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Image requires too much working memory.');
        task.reserved = this.files.reserveDownload(task.resourceId, 52428800);
        if (!task.reserved) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Owned cache quota exhausted (256 MiB / 128 resources).');
        const format = task.action === 'scanImage' ? 'png' : task.args.format ?? 'jpeg';
        // MIZAR_IMAGE_DECODE_HOOK: only an enabled image processor can return a prepared PixelMap here.
        if (!pixels) {
          const options: image.DecodingOptions = { editable: true, desiredPixelFormat: image.PixelMapFormat.RGBA_8888,
            desiredDynamicRange: image.DecodingDynamicRange.SDR, desiredRegion: this.rawRegion(rect, orientation, encodedWidth, encodedHeight),
            desiredSize: { width: swapped ? outHeight : outWidth, height: swapped ? outWidth : outHeight }, cropAndScaleStrategy: image.CropAndScaleStrategy.CROP_FIRST };
          task.stage = '解码图片'; pixels = await source.createPixelMap(options); task.check();
          const decoded = await pixels.getImageInfo(); task.check();
          if (decoded.size.width !== options.desiredSize!.width || decoded.size.height !== options.desiredSize!.height) throw new MizarImageError('MEDIA_ERROR', 'Decoder did not honor the requested image geometry.');
          if ([2, 4, 5, 7].includes(orientation)) { await pixels.flip(true, false); task.check(); }
          const angle = orientation === 3 || orientation === 4 ? 180 : orientation === 5 || orientation === 8 ? 270 : orientation === 6 || orientation === 7 ? 90 : 0;
          if (angle) { await pixels.rotate(angle); task.check(); }
          if (format === 'jpeg') {
            background = image.createPixelMapSync({ size: { width: outWidth, height: outHeight }, pixelFormat: image.PixelMapFormat.RGBA_8888, alphaType: image.AlphaType.OPAQUE, editable: true });
            const canvas = new drawing.Canvas(background), brush = new drawing.Brush(); brush.setColor({ alpha: 255, red: 255, green: 255, blue: 255 }); canvas.drawBackground(brush); canvas.drawImage(pixels, 0, 0);
            const consumed = pixels; pixels = undefined;
            if (!await this.releasePixels(task, consumed)) throw new MizarImageError('MEDIA_ERROR', 'Decoded image release was not acknowledged.');
            pixels = background; background = undefined; task.check();
          }
        }
        task.stage = '编码图片'; packer = image.createImagePacker();
        const outputMime = format === 'png' ? 'image/png' : 'image/jpeg';
        const data = await packer.packToData(pixels, { format: outputMime, quality: task.args.quality ?? 80, bufferSize: 52428800, needsPackProperties: false, desiredDynamicRange: image.PackingDynamicRange.SDR });
        task.check(); if (data.byteLength < 1 || data.byteLength > 52428800) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Output exceeds 50 MiB.');
        task.stage = '写入图片文件'; destination = fileIo.openSync(task.output, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW);
        let offset = 0;
        while (offset < data.byteLength) {
          task.check(); const chunk = data.slice(offset, Math.min(offset + 65536, data.byteLength)); let written = 0;
          while (written < chunk.byteLength) { task.check(); const count = await fileIo.write(destination.fd, chunk.slice(written)); task.check(); if (count <= 0 || count > chunk.byteLength - written) throw new MizarImageError('MEDIA_ERROR', 'Output write failed.'); written += count; }
          offset += written;
        }
        const completedFile = destination; destination = undefined;
        if (!this.closeFile(task, completedFile)) throw new MizarImageError('MEDIA_ERROR', 'Output file close was not acknowledged.');
        const actual = fileIo.statSync(task.output).size; if (actual !== data.byteLength) throw new MizarImageError('MEDIA_ERROR', 'Output size mismatch.');
        if (task.action === 'scanImage') result = await this.scan(task);
        else { const file: ManagedImage = { id: task.resourceId, path: fileUri.getUriFromPath(task.output), size: actual, name: task.output.substring(task.output.lastIndexOf('/') + 1), mimeType: outputMime, type: 'image', width: outWidth, height: outHeight }; result = file; }
      }
      }
    } catch (error) {
      const code = (error as BusinessError)?.code;
      const nativeCode = typeof code === 'number' && Number.isFinite(code) ? `（原生错误码 ${code}）` : '';
      // 仅授权面板和相册目标写入的拒绝可引导设置，源文件错误不代表相册权限。
      const denied = (code === 201 || code === 13900012) && (task.action !== 'saveImageToPhotosAlbum' || task.albumAccess);
      failed = error instanceof MizarImageError ? error : new MizarImageError(denied ? 'PERMISSION_DENIED' : code === 801 ? 'UNSUPPORTED' : code === 62980106 || code === 7600301 ? 'RESOURCE_EXHAUSTED' : 'MEDIA_ERROR', `${task.stage}失败${nativeCode}`);
    } finally {
      // All native awaits have settled before releasing any object, file or lease.
      if (packer) { const owned = packer; packer = undefined; await this.releasePacker(task, owned); }
      if (pixels) { const owned = pixels; pixels = undefined; await this.releasePixels(task, owned); }
      if (background) { const owned = background; background = undefined; await this.releasePixels(task, owned); }
      if (source) { const owned = source; source = undefined; await this.releaseSource(task, owned); }
      if (destination) { const owned = destination; destination = undefined; this.closeFile(task, owned); }
      if (fd) { const owned = fd; fd = undefined; this.closeFile(task, owned); }
      this.finish(task, result, failed);
    }
  }
  private drawColor(value: string, opacity: number = 1): common2D.Color {
    return { red: parseInt(value.substring(1, 3), 16), green: parseInt(value.substring(3, 5), 16), blue: parseInt(value.substring(5, 7), 16), alpha: Math.round((value.length === 9 ? parseInt(value.substring(7, 9), 16) : 255) * opacity) };
  }
  private async compose(task: ImageTask): Promise<ManagedImage> {
    task.check(); const width = task.args.width!, height = task.args.height!;
    task.reserved = this.files.reserveDownload(task.resourceId, 52428800);
    if (!task.reserved) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Owned cache quota exhausted (256 MiB / 128 resources).');
    let output: image.PixelMap | undefined = undefined, packer: image.ImagePacker | undefined = undefined, destination: fileIo.File | undefined = undefined;
    try {
      task.stage = '创建合成画布'; output = image.createPixelMapSync({ size: { width: width, height: height }, pixelFormat: image.PixelMapFormat.RGBA_8888, alphaType: image.AlphaType.PREMUL, editable: true });
      const canvas = new drawing.Canvas(output);
      // Explicitly initialize the whole bitmap; transparent SRC_OVER cannot clear uninitialized pixels.
      canvas.drawColor(this.drawColor(task.args.format === 'jpeg' ? '#FFFFFFFF' : '#00000000'), drawing.BlendMode.SRC);
      canvas.drawColor(this.drawColor(task.args.background!));
      for (const layer of task.args.layers!) {
        task.check(); task.stage = '绘制合成图层'; canvas.detachPen(); canvas.detachBrush();
        canvas.save();
        try {
        if (layer.transform) { const m = layer.transform, matrix = new drawing.Matrix(); matrix.setMatrix([m[0], m[2], m[4], m[1], m[3], m[5], 0, 0, 1]); canvas.concatMatrix(matrix); }
        if (layer.type === 'image') await this.composeImageLayer(task, canvas, layer, output);
        else if (layer.type === 'qrMatrix') {
          // MIZAR_QR_MATRIX_HOOK
          throw new MizarImageError('UNSUPPORTED', 'QR rasterizer unavailable.');
        }
        else if (layer.type === 'rect') {
          const brush = new drawing.Brush(); brush.setAntiAlias(true); brush.setColor(this.drawColor(layer.color!, layer.opacity)); canvas.attachBrush(brush);
          canvas.drawRect({ left: layer.x!, top: layer.y!, right: layer.x! + layer.width!, bottom: layer.y! + layer.height! });
        } else if (layer.type === 'text') { task.stage = '绘制海报文字'; this.composeText(canvas, layer); }
        else if (layer.type === 'pathCommands') {
          if (layer.fillRule !== undefined) { const brush = new drawing.Brush(); brush.setAntiAlias(true); brush.setColor(this.drawColor(layer.color!, layer.opacity)); canvas.attachBrush(brush); }
          else canvas.attachPen(this.strokePen(layer));
          const path = new drawing.Path();
          if (layer.fillRule !== undefined) path.setFillType(layer.fillRule === 'evenodd' ? drawing.PathFillType.EVEN_ODD : drawing.PathFillType.WINDING);
          for (const command of layer.commands!) { task.check();
            if (command.op === 'M') path.moveTo(command.x!, command.y!);
            else if (command.op === 'L') path.lineTo(command.x!, command.y!);
            else if (command.op === 'Q') path.quadTo(command.cpx!, command.cpy!, command.x!, command.y!);
            else if (command.op === 'C') path.cubicTo(command.cp1x!, command.cp1y!, command.cp2x!, command.cp2y!, command.x!, command.y!);
            else path.close();
          }
          canvas.drawPath(path);
        } else {
          const points = layer.points!, first = points[0];
          if ((points.length === 1 || points.every((point: ComposePoint): boolean => point.x === first.x && point.y === first.y)) && layer.strokeStyle === undefined) {
            const brush = new drawing.Brush(); brush.setAntiAlias(true); brush.setColor(this.drawColor(layer.color!, layer.opacity)); canvas.attachBrush(brush); canvas.drawCircle(first.x, first.y, layer.lineWidth! / 2);
          } else {
            canvas.attachPen(this.strokePen(layer));
            const path = new drawing.Path(); path.moveTo(first.x, first.y);
            for (let index = 1; index < points.length; index++) { if (index % 128 === 0) task.check(); path.lineTo(points[index].x, points[index].y); }
            canvas.drawPath(path);
          }
        }
        } finally { canvas.restore(); }
        task.check();
        // Let queued owner disposal/cancellation run even for a composition containing only synchronous paths.
        await new Promise<void>((resolve: () => void): void => { setTimeout(resolve, 0); }); task.check();
      }
      canvas.detachPen(); canvas.detachBrush();
      task.stage = '编码合成图片'; packer = image.createImagePacker(); const mime = task.args.format === 'png' ? 'image/png' : 'image/jpeg';
      const data = await packer.packToData(output, { format: mime, quality: task.args.quality!, bufferSize: 52428800, needsPackProperties: false, desiredDynamicRange: image.PackingDynamicRange.SDR });
      task.check(); if (data.byteLength < 1 || data.byteLength > 52428800) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Output exceeds 50 MiB.');
      task.stage = '写入合成图片'; destination = fileIo.openSync(task.output, fileIo.OpenMode.CREATE | fileIo.OpenMode.WRITE_ONLY | fileIo.OpenMode.TRUNC | fileIo.OpenMode.NOFOLLOW);
      let offset = 0;
      while (offset < data.byteLength) {
        task.check(); const chunk = data.slice(offset, Math.min(offset + 65536, data.byteLength)); let written = 0;
        while (written < chunk.byteLength) { const count = await fileIo.write(destination.fd, chunk.slice(written)); task.check(); if (count <= 0 || count > chunk.byteLength - written) throw new MizarImageError('MEDIA_ERROR', 'Output write failed.'); written += count; }
        offset += written;
      }
      const completedFile = destination; destination = undefined;
      if (!this.closeFile(task, completedFile)) throw new MizarImageError('MEDIA_ERROR', 'Output file close was not acknowledged.');
      task.check();
      const size = fileIo.statSync(task.output).size; if (size !== data.byteLength) throw new MizarImageError('MEDIA_ERROR', 'Output size mismatch.');
      return { id: task.resourceId, path: fileUri.getUriFromPath(task.output), size: size, name: task.output.substring(task.output.lastIndexOf('/') + 1), mimeType: mime, type: 'image', width: width, height: height };
    } finally {
      if (destination) { const owned = destination; destination = undefined; this.closeFile(task, owned); }
      if (packer) { const owned = packer; packer = undefined; await this.releasePacker(task, owned); }
      if (output) { const owned = output; output = undefined; await this.releasePixels(task, owned); }
    }
  }
  private async composeImageLayer(task: ImageTask, canvas: drawing.Canvas, layer: ComposeLayer, output: image.PixelMap): Promise<void> {
    let fd: fileIo.File | undefined = undefined, source: image.ImageSource | undefined = undefined, pixels: image.PixelMap | undefined = undefined;
    try {
      task.check(); task.stage = '读取合成图片图层'; const path = task.sources.get(layer.fileId!)!, size = fileIo.statSync(path).size;
      if (size > 52428800) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Input image exceeds 50 MiB.');
      fd = fileIo.openSync(path, fileIo.OpenMode.READ_ONLY); const container = await this.container(task, fd.fd, size), mime = container.mimeType; task.check(); fileIo.lseek(fd.fd, 0, fileIo.WhenceType.SEEK_SET);
      task.stage = '读取合成图层信息'; source = image.createImageSource(fd.fd); const metadata = await source.getImageInfo(); task.check();
      const ew = metadata.size.width, eh = metadata.size.height; this.dimensions(ew, eh);
      if (metadata.mimeType !== mime) throw new MizarImageError('MEDIA_ERROR', 'Image container does not match decoder.');
      if (await source.getFrameCount() !== 1) throw new MizarImageError('UNSUPPORTED', 'Animated or multi-image sources are unsupported.');
      const orientation = await this.sourceOrientation(task, source, container); task.check();
      const sw = orientation >= 5 ? eh : ew, sh = orientation >= 5 ? ew : eh;
      // Allow for an EXIF transform copy, the persistent output canvas and the bounded encoder buffer.
      if (8 * ew * eh + 4 * task.args.width! * task.args.height! + 52428800 > 268435456) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Composition requires too much working memory.');
      task.stage = '解码合成图片图层'; pixels = await source.createPixelMap({ editable: true, desiredPixelFormat: image.PixelMapFormat.RGBA_8888, desiredDynamicRange: image.DecodingDynamicRange.SDR,
        desiredSize: { width: ew, height: eh }, desiredRegion: { x: 0, y: 0, size: { width: ew, height: eh } }, cropAndScaleStrategy: image.CropAndScaleStrategy.CROP_FIRST }); task.check();
      const decoded = await pixels.getImageInfo(); task.check();
      if (decoded.size.width !== ew || decoded.size.height !== eh) throw new MizarImageError('MEDIA_ERROR', 'Decoder returned unexpected image dimensions.');
      if ([2, 4, 5, 7].includes(orientation)) { await pixels.flip(true, false); task.check(); }
      const angle = orientation === 3 || orientation === 4 ? 180 : orientation === 5 || orientation === 8 ? 270 : orientation === 6 || orientation === 7 ? 90 : 0;
      if (angle) { await pixels.rotate(angle); task.check(); }
      // MIZAR_IMAGE_LAYER_HOOK: an enabled compositor may render this exact-size layer here.
      const scale = layer.fit === 'cover' ? Math.max(layer.width! / sw, layer.height! / sh) : Math.min(layer.width! / sw, layer.height! / sh);
      const dw = layer.fit === 'stretch' ? layer.width! : sw * scale, dh = layer.fit === 'stretch' ? layer.height! : sh * scale;
      const dx = layer.x! + (layer.width! - dw) / 2, dy = layer.y! + (layer.height! - dh) / 2;
      task.stage = '绘制合成图片图层'; canvas.save();
      try {
        canvas.clipRect({ left: layer.x!, top: layer.y!, right: layer.x! + layer.width!, bottom: layer.y! + layer.height! }, drawing.ClipOp.INTERSECT);
        if (layer.opacity !== undefined) { const brush = new drawing.Brush(); brush.setAlpha(Math.round(255 * layer.opacity)); canvas.attachBrush(brush); }
        canvas.drawImageRect(pixels, { left: dx, top: dy, right: dx + dw, bottom: dy + dh }, new drawing.SamplingOptions(drawing.FilterMode.FILTER_MODE_LINEAR));
      } finally { canvas.restore(); }
      task.check();
    } finally {
      if (pixels) { const owned = pixels; pixels = undefined; await this.releasePixels(task, owned); }
      if (source) { const owned = source; source = undefined; await this.releaseSource(task, owned); }
      if (fd) { const owned = fd; fd = undefined; this.closeFile(task, owned); }
      if (task.cleanupUnknown) throw new MizarImageError('MEDIA_ERROR', 'Image layer cleanup was not acknowledged.');
    }
  }
  private async scan(task: ImageTask): Promise<ImageScanResult> {
    task.check(); const requested = task.args.scanType ?? ['qrCode', 'barCode'];
    const types: scanCore.ScanType[] = [];
    if (requested.includes('qrCode')) types.push(scanCore.ScanType.QR_CODE);
    if (requested.includes('barCode')) types.push(scanCore.ScanType.CODE128_CODE, scanCore.ScanType.CODE39_CODE, scanCore.ScanType.CODE93_CODE, scanCore.ScanType.CODABAR_CODE, scanCore.ScanType.EAN13_CODE, scanCore.ScanType.EAN8_CODE, scanCore.ScanType.ITF14_CODE, scanCore.ScanType.UPC_A_CODE, scanCore.ScanType.UPC_E_CODE);
    const options: scanBarcode.ScanOptions = { scanTypes: types, enableMultiMode: true };
    // Only a normalized private PNG is given to ScanKit: never assume its URI
    // decoder handles EXIF mirrors/rotation in the same way as ImageKit.
    const results = await detectBarcode.decode({ uri: fileUri.getUriFromPath(task.output) }, options); task.check();
    for (const value of results) {
      const format = this.scanFormat(value.scanType), type = format === 'qr_code' ? 'qrCode' : 'barCode';
      if (!format || !requested.includes(type) || !value.originalValue) continue;
      if (value.originalValue.length > 65536) throw new MizarImageError('RESOURCE_EXHAUSTED', 'Code text exceeds 65536 characters.');
      const result: ImageScanResult = { result: value.originalValue, scanType: type, format: format }; return result;
    }
    throw new MizarImageError('MEDIA_ERROR', 'No requested code was detected in the image.');
  }
  private scanFormat(type: scanCore.ScanType): string {
    switch (type) {
      case scanCore.ScanType.QR_CODE: return 'qr_code';
      case scanCore.ScanType.CODE128_CODE: return 'code_128';
      case scanCore.ScanType.CODE39_CODE: return 'code_39';
      case scanCore.ScanType.CODE93_CODE: return 'code_93';
      case scanCore.ScanType.CODABAR_CODE: return 'codabar';
      case scanCore.ScanType.EAN13_CODE: return 'ean_13';
      case scanCore.ScanType.EAN8_CODE: return 'ean_8';
      case scanCore.ScanType.ITF14_CODE: return 'itf';
      case scanCore.ScanType.UPC_A_CODE: return 'upc_a';
      case scanCore.ScanType.UPC_E_CODE: return 'upc_e';
      default: return '';
    }
  }
  private async save(task: ImageTask, source: number, size: number, mime: string): Promise<ImageSaveResult> {
    task.check();
    const uri = fileUri.getUriFromPath(task.source);
    task.albumAccess = true;
    const helper = photoAccessHelper.getPhotoAccessHelper(this.context!);
    let destination: fileIo.File | undefined = undefined;
    try {
      const config: photoAccessHelper.PhotoCreationConfig = { fileNameExtension: mime === 'image/png' ? 'png' : 'jpg', photoType: photoAccessHelper.PhotoType.IMAGE };
      const targets = await helper.showAssetsCreationDialog([uri], [config]); task.check();
      if (targets.length === 0) throw new MizarImageError('CANCELLED', 'Photo-library save was cancelled.');
      if (targets.length !== 1 || !targets[0]) throw new MizarImageError('MEDIA_ERROR', 'Photo-library target is invalid.');
      destination = fileIo.openSync(targets[0], fileIo.OpenMode.WRITE_ONLY);
      task.albumAccess = false;
      fileIo.lseek(source, 0, fileIo.WhenceType.SEEK_SET); const buffer = new ArrayBuffer(65536); let total = 0;
      while (true) {
        task.check(); const count = await fileIo.read(source, buffer); task.check();
        task.albumAccess = true;
        if (count === 0) break;
        if (count > size - total) throw new MizarImageError('MEDIA_ERROR', 'Source image changed while saving.');
        let offset = 0;
        while (offset < count) { task.check(); const written = await fileIo.write(destination.fd, buffer.slice(offset, count)); task.check(); if (written <= 0 || written > count - offset) throw new MizarImageError('MEDIA_ERROR', 'Photo-library write failed.'); offset += written; }
        total += count;
        task.albumAccess = false;
      }
      if (total !== size) throw new MizarImageError('MEDIA_ERROR', 'Source image changed while saving.');
      await fileIo.fsync(destination.fd); const completedFile = destination; destination = undefined;
      if (!this.closeFile(task, completedFile)) throw new MizarImageError('MEDIA_ERROR', 'Photo-library file close was not acknowledged.');
      task.check();
      const result: ImageSaveResult = { saved: true }; return result;
    } finally {
      // Authorized media URIs are not owned cache entries. Do not unlink them:
      // timeout/cancellation cannot promise to undo an OS-visible partial save.
      if (destination) { const owned = destination; destination = undefined; this.closeFile(task, owned); }
      await this.releaseAlbum(task, helper);
    }
  }
}
