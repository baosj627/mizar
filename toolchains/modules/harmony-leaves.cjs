'use strict';
const ts = require('typescript');
const fail = message => { throw new Error('Harmony module projection: ' + message); };
function edit(source, visit) {
  const tree = ts.createSourceFile('framework.ets', source, ts.ScriptTarget.Latest, true, ts.ScriptKind.TS), changes = [];
  const text = node => node.getText(tree);
  function walk(node) {
    const replacement = visit(node, text, tree);
    if (replacement !== undefined) { changes.push([node.getStart(tree), node.end, replacement]); return; }
    ts.forEachChild(node, walk);
  }
  walk(tree);
  for (const [start, end, replacement] of changes.sort((a, b) => b[0] - a[0])) source = source.slice(0, start) + replacement + source.slice(end);
  return source;
}
function memberNames(source, names) {
  return edit(source, (node, text) => (ts.isMethodDeclaration(node) || ts.isPropertyDeclaration(node)) && names.includes(text(node.name)) ? '' : undefined);
}
function imports(source, modules) {
  return edit(source, node => ts.isImportDeclaration(node) && modules.includes(node.moduleSpecifier.text) ? '' : undefined);
}
function named(source, names) {
  return edit(source, (node, text) => node.name && (ts.isInterfaceDeclaration(node) || ts.isClassDeclaration(node) || ts.isFunctionDeclaration(node)) && names.includes(text(node.name)) ? '' : undefined);
}
function once(source, before, after) {
  if (source.split(before).length !== 2) fail('framework source changed; update the explicit leaf transform: ' + before.slice(0, 80));
  return source.replace(before, after);
}
function strings(source, names) {
  return edit(source, (node, text) => {
    if (!ts.isArrayLiteralExpression(node) || !node.elements.some(item => ts.isStringLiteral(item) && names.includes(item.text))) return undefined;
    return '[' + node.elements.filter(item => !ts.isStringLiteral(item) || !names.includes(item.text)).map(text).join(', ') + ']';
  });
}
function ifs(source, predicate) {
  return edit(source, (node, text) => ts.isIfStatement(node) && predicate(text(node.expression)) ? '' : undefined);
}
function body(source, className, method, replacement) {
  let count = 0;
  source = edit(source, (node, text) => {
    if (ts.isMethodDeclaration(node) && node.parent.name && text(node.parent.name) === className && text(node.name) === method) {
      count++; return text(node).slice(0, node.body.getStart() - node.getStart()) + '{' + replacement + '}';
    }
  });
  if (count !== 1) fail('missing exact leaf method ' + className + '.' + method);
  return source;
}
function detach(source, klass, property) {
  source = imports(source, ['./' + klass]);
  source = edit(source, (node, text) => {
    if (ts.isPropertyDeclaration(node) && text(node.name) === property) return '';
    if (ts.isIfStatement(node) && text(node.expression).includes(klass)) return '';
    if (ts.isExpressionStatement(node) && new RegExp('\\.' + property + '\\b').test(text(node.expression))) return '';
  });
  return source;
}
const cameraOperations = ['capturePhoto','captureVideo','startCameraPreview','stopCameraPreview','takeCameraPhoto','getCameraControls','switchCameraPreview','setCameraZoom','setCameraFlash','focusCamera','startCameraRecording','stopCameraRecording','sampleCameraFrame'];
const processingOperations = ['compressImage','cropImage','composeImage','getImageCompositionCapabilities','getImagePixelCapabilities','readImagePixels','writeImagePixels','cancelImagePixels'];
const taskShared = ['module/MizarNativeTasks.ets','module/MizarTaskPolicy.ets','module/MizarTaskContext.ets','workers/MizarTasksWorker.ets'];
const excluded = {
  camera: ['module/MizarCameraPreview.ets','module/MizarCameraRecording.ets','module/MizarCameraRegistry.ets','component/MizarCameraView.ets','component/MizarCameraGeometry.ts'],
  scan: ['pages/Scanner.ets','pages/MizarScannerLayout.ts'],
  audio: ['module/MizarAudio.ets','module/MizarAudioRouting.ets'],
  videoPlayer: ['module/MizarVideoPlayer.ets','module/MizarVideoSurface.ets','component/MizarVideoView.ets','component/MizarVideoFullscreen.ets','pages/VideoPreview.ets'],
  videoProcessing: ['module/MizarVideoProcessing.ets'],
  imageProcessing: ['module/MizarImagePixels.ets'],
  database: ['module/MizarTaskDatabase.ets'],
  nativeTasks: ['module/MizarTaskDigest.ets'],
};
function skipped(relative, plan) {
  const file = relative.replace(/^src\/main\/ets\//, '');
  if (!plan.enabled.database && !plan.enabled.nativeTasks && taskShared.includes(file)) return true;
  return Object.entries(excluded).some(([name, files]) => !plan.enabled[name] && files.includes(file));
}
function projectRuntime(source, plan) {
  if (!plan.enabled.audio) {
    source = detach(source, 'MizarAudio', 'audio');
    source = ifs(source, text => /recordAudio|audioInterruptionEvents/.test(text));
    // These capability branches have generic AVPlayer predicates.
    source = edit(source, (node, text) => ts.isIfStatement(node) && /MizarAudio\.operations|recordAudio|audioInterruptionEvents/.test(text(node.thenStatement)) ? '' : undefined);
  }
  if (!plan.enabled.videoPlayer) {
    source = detach(source, 'MizarVideoPlayer', 'videoPlayer');
    source = strings(source, ['embeddedVideoPlayer','videoEmbeddedFullscreen']);
    source = edit(source, (node, text) => ts.isIfStatement(node) && /concat\(MizarVideoPlayer\.operations(?:,|\))/.test(text(node.thenStatement)) ? '' : undefined);
  }
  if (!plan.enabled.videoProcessing) {
    source = detach(source, 'MizarVideoProcessing', 'videoProcessing');
    source = edit(source, (node, text) => ts.isIfStatement(node) && /concat\(MizarVideoProcessing\.operations/.test(text(node.thenStatement)) ? '' : undefined);
  }
  if (!plan.enabled.imageProcessing) source = strings(source, processingOperations);
  return source;
}
function projectSystem(source, plan) {
  if (!plan.enabled.camera) {
    source = detach(source, 'MizarCameraPreview', 'cameraPreview');
    source = strings(source, cameraOperations);
    source = once(source, ' && (!MizarCameraPreview.handles(value) || MizarCameraPreview.available())', '');
  }
  if (!plan.enabled.scan) source = strings(source, ['scanCode','scanImage']);
  if (!plan.enabled.imageProcessing) {
    source = detach(source, 'MizarImagePixels', 'imagePixels');
    source = strings(source, processingOperations);
  }
  return source;
}
function projectIndex(source, plan) {
  if (!plan.enabled.videoPlayer) {
    source = imports(source, ['../module/MizarVideoPlayer']);
    source = once(source, '    if (MizarVideoSession.consumeFullscreenBack()) return true;', '');
  }
  for (const [flag, klass, tag] of [['camera','MizarCameraView','mizar-camera'],['videoPlayer','MizarVideoView','mizar-video']]) {
    if (plan.enabled[flag]) continue;
    source = imports(source, ['../component/' + klass]);
    source = edit(source, (node, text) => {
      if (!ts.isArrayLiteralExpression(node) || !node.elements.some(item => ts.isArrayLiteralExpression(item) && ts.isStringLiteral(item.elements[0]) && item.elements[0].text === tag)) return undefined;
      return '[' + node.elements.filter(item => !ts.isArrayLiteralExpression(item) || !ts.isStringLiteral(item.elements[0]) || item.elements[0].text !== tag).map(text).join(',\n') + ']';
    });
  }
  return source;
}
function projectCapture(source, plan) {
  if (!plan.enabled.scan) {
    source = imports(source, ['@kit.ScanKit','@kit.ArkUI','./MizarImageProcessor']);
    // ImageFiles is only a contract; retain its original declaration in the
    // basic image module, which remains for metadata, measurement and saving.
    source = "import { ImageFiles } from './MizarImageProcessor';\n" + source;
    source = memberNames(source, ['albumImages','chooseScannerAlbum','openScanner']);
    source = named(source, ['ScannerControls','ScannerRoute','ScanResult']);
    source = body(source, 'MizarCapture', 'scannerAvailable', 'return false;');
    source = once(source, "action === 'scanCode' || ", '');
    source = once(source, "    const scan = action === 'scanCode';", "    if (action === 'scanCode') return Promise.reject(new MizarCaptureError('UNSUPPORTED', 'Scanning is not enabled.'));\n    const scan = false;");
    source = edit(source, (node, text) => {
      if (ts.isIfStatement(node) && text(node.expression) === 'document' && node.elseStatement && ts.isIfStatement(node.elseStatement) && text(node.elseStatement.expression) === 'scan') {
        return 'if (document) ' + text(node.thenStatement) + ' else ' + text(node.elseStatement.elseStatement);
      }
    });
    source = once(source, "      if (scan && args.onlyFromCamera !== true) session.openAlbum = (): Promise<void> => this.chooseScannerAlbum(session);", '');
    source = once(source, '      if (scan) this.openScanner(session); else if (document) this.chooseDocuments(session); else this.choose(session);', '      if (document) this.chooseDocuments(session); else this.choose(session);');
    source = once(source, ' this.albumImages?.dispose();', '');
    // No ScanKit or scanner camera lifecycle survives the common owner lease.
    source = edit(source, (node, text) => {
      if (!ts.isClassDeclaration(node) || !node.name || text(node.name) !== 'MizarCaptureSession') return undefined;
      return `export class MizarCaptureSession {
  static current: MizarCaptureSession | undefined = undefined;
  static quarantined: boolean = false;
  owner: CaptureOwner; id: string; token: string = util.generateRandomUUID(false);
  scan: boolean; document: boolean = false; args: CaptureArgs;
  terminal: boolean = false; timer: number = -1; routePending: boolean = false;
  pickerPending: boolean = false; mounted: boolean = false; stopping: boolean = false;
  albumVisible: boolean = false;
  resolve: (value: Object) => void; reject: (error: MizarCaptureError) => void;
  constructor(owner: CaptureOwner, id: string, scan: boolean, args: CaptureArgs, resolve: (value: Object) => void, reject: (error: MizarCaptureError) => void, context?: common.UIAbilityContext) {
    this.owner = owner; this.id = id; this.scan = scan; this.args = args; this.resolve = resolve; this.reject = reject;
  }
  active(): boolean { return !this.terminal && !this.owner.disposed && MizarCaptureSession.current === this; }
  fail(code: string, message: string): void { if (!this.terminal) { this.terminal = true; if (this.timer !== -1) clearTimeout(this.timer); this.timer = -1; this.cleanup(); this.reject(new MizarCaptureError(code, message)); } }
  finish(result: Object): void { if (this.active()) { this.terminal = true; if (this.timer !== -1) clearTimeout(this.timer); this.timer = -1; this.cleanup(); this.resolve(result); } }
  cleanup(): void { if (this.terminal && !this.routePending && !this.pickerPending && !this.mounted && !this.stopping && MizarCaptureSession.current === this) MizarCaptureSession.current = undefined; }
}`;
    });
  }
  if (!plan.enabled.camera) {
    // The scanner still uses CameraKit for its torch, but never CameraPicker.
    source = once(source, "import { camera, cameraPicker } from '@kit.CameraKit';", plan.enabled.scan ? "import { camera } from '@kit.CameraKit';" : '');
    source = imports(source, ['@kit.MediaKit']);
    source = memberNames(source, ['inspectVideo','positiveVideoNumber']);
    source = body(source, 'MizarCapture', 'cameraAvailable', 'return false;');
    source = body(source, 'MizarCapture', 'videoAvailable', 'return false;');
    source = once(source, " || action === 'capturePhoto' || action === 'captureVideo'", '');
    source = once(source, "      const cameraOnly = sources.length === 1 && sources[0] === 'camera';", "      if (sources.includes('camera')) return Promise.reject(new MizarCaptureError('UNSUPPORTED', 'Camera capture is not enabled.'));\n      const cameraOnly = false;");
    source = edit(source, (node, text) => ts.isIfStatement(node) && text(node.expression) === 'cameraOnly' && node.elseStatement ? text(node.elseStatement) : undefined);
    source = once(source, "    const cameraOnly = session.args.sourceType?.includes('camera') === true;", '');
    source = once(source, '    let cameraId: string | undefined = undefined;\n    let cameraPath: string | undefined = undefined;\n    let cameraRegistered: boolean = false;', '');
    source = ifs(source, text => text === 'cameraId');
  }
  return source;
}
function projectImages(source, plan) {
  if (!plan.enabled.scan) {
    source = imports(source, ['@kit.ScanKit']);
    source = memberNames(source, ['scanImageForCapture','scan','scanFormat']);
    source = strings(source, ['scanImage']);
    source = once(source, "const scan = action === 'scanImage', save = action === 'saveImageToPhotosAlbum';", "const scan = false, save = action === 'saveImageToPhotosAlbum';");
    source = once(source, "        if (task.action === 'scanImage') result = await this.scan(task);\n        else {", '        {');
  }
  if (!plan.enabled.imageProcessing) {
    source = memberNames(source, ['compositionArgs','compositionStroke','strokePen','composeText','startComposition','drawColor','compose','composeImageLayer','color']);
    source = strings(source, processingOperations);
    source = once(source, "      if (action === 'composeImage') return this.startComposition(this.compositionArgs(args));", '');
    source = once(source, "        const available = canIUse('SystemCapability.Graphics.Drawing');", '        const available = false;');
    source = once(source, "      if (task.action === 'composeImage') result = await this.compose(task);\n      else if (task.action === 'measureText')", "      if (task.action === 'measureText')");
    source = ifs(source, text => text === "action === 'cropImage'");
    // Normalization remains solely for scanImage, preserving its EXIF contract.
    source = once(source, "      } else {\n        const rect: ImageRect = task.action === 'cropImage' ? task.args.rect! : { x: 0, y: 0, width: width, height: height };", "      } else {\n        if (task.action !== 'scanImage') throw new MizarImageError('UNSUPPORTED', 'Image processing is not enabled.');\n        const rect: ImageRect = { x: 0, y: 0, width: width, height: height };");
    if (!plan.enabled.scan) {
      // No decoder/encoder mutation path is needed when neither leaf is present.
      source = edit(source, (node, text) => {
        if (!ts.isIfStatement(node) || text(node.expression) !== "task.action === 'getImageInfo'" || !node.elseStatement || !ts.isIfStatement(node.elseStatement)) return undefined;
        const save = node.elseStatement;
        if (text(save.expression) !== "task.action === 'saveImageToPhotosAlbum'") return undefined;
        return "if (task.action === 'getImageInfo') " + text(node.thenStatement) + " else if (task.action === 'saveImageToPhotosAlbum') " + text(save.thenStatement) + " else { throw new MizarImageError('UNSUPPORTED', 'Image processing is not enabled.'); }";
      });
      source = memberNames(source, ['rawRegion']);
    }
  }
  return source;
}
function projectTasks(source, relative, plan) {
  if (relative.endsWith('/MizarNativeTasks.ets')) {
    source = strings(source, [...(!plan.enabled.database ? ['executeDatabase','getDatabaseVersion','migrateDatabase'] : []), ...(!plan.enabled.nativeTasks ? ['runNativeTask'] : [])]);
  } else if (relative.endsWith('/MizarTasksWorker.ets')) {
    if (!plan.enabled.database) {
      source = imports(source, ['../module/MizarTaskDatabase']);
      source = once(source, "  const work = command.action === 'runNativeTask' ? executeNativeDigestTask(command.action, command.json, task) : executeWorkerTask(command.action, command.json, command.context, task);", '  const work = executeNativeDigestTask(command.action, command.json, task);');
    } else if (!plan.enabled.nativeTasks) {
      source = imports(source, ['../module/MizarTaskDigest']);
      source = once(source, "  const work = command.action === 'runNativeTask' ? executeNativeDigestTask(command.action, command.json, task) : executeWorkerTask(command.action, command.json, command.context, task);", '  const work = executeWorkerTask(command.action, command.json, command.context, task);');
    }
  }
  return source;
}
function projectFile(source, relative, plan) {
  if (relative === 'src/main/ets/module/MizarRuntime.ets') return projectRuntime(source, plan);
  if (relative === 'src/main/ets/module/MizarSystem.ets') return projectSystem(source, plan);
  if (relative === 'src/main/ets/pages/Index.ets') return projectIndex(source, plan);
  if (relative === 'src/main/ets/module/MizarCapture.ets') return projectCapture(source, plan);
  if (relative === 'src/main/ets/module/MizarImageProcessor.ets') return projectImages(source, plan);
  if (relative === 'src/main/ets/module/MizarPixelFormat.ets' && !plan.enabled.imageProcessing) return memberNames(source, ['dimensions','container','index','rgba']);
  return projectTasks(source, relative, plan);
}
module.exports = { excluded, taskShared, skipped, projectFile, projectRuntime, projectSystem, projectIndex, projectCapture, projectImages, projectTasks };
