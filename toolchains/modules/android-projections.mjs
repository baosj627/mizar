import fs from 'node:fs';
import path from 'node:path';

// This is a fixed compiler projection of framework-owned sources, not a user
// preprocessor. Every edit requires an exact source boundary and fails closed.
export const androidProjectionFiles = Object.freeze([
  'MizarCaptureActivity.java', 'MizarCaptureService.java', 'MizarImageProcessor.java',
]);
export function readAndroidProjectionSources(root) {
  return Object.fromEntries(androidProjectionFiles.map(name => {
    const file=path.join(root, 'hosts/android/app/src/main/java/org/mizar/playground', name), stat=fs.lstatSync(file);
    if (!stat.isFile() || stat.isSymbolicLink() || stat.nlink!==1 || stat.size>262144) throw new Error('Unsafe fixed Android projection input: '+file);
    return [name,fs.readFileSync(file,'utf8')];
  }));
}
function exact(source, old, value = '') {
  const at = source.indexOf(old);
  if (at < 0 || source.indexOf(old, at + old.length) >= 0) throw new Error('Android projection boundary changed: ' + old.slice(0, 90));
  return source.slice(0, at) + value + source.slice(at + old.length);
}
function endBrace(source, open) {
  let depth = 0, state = 'code';
  for (let i = open; i < source.length; i++) {
    const c = source[i], n = source[i + 1];
    if (state === 'line') { if (c === '\n') state = 'code'; continue; }
    if (state === 'comment') { if (c === '*' && n === '/') { state = 'code'; i++; } continue; }
    if (state === 'string' || state === 'char') { if (c === '\\') i++; else if (c === (state === 'string' ? '"' : "'")) state = 'code'; continue; }
    if (c === '/' && n === '/') { state = 'line'; i++; continue; }
    if (c === '/' && n === '*') { state = 'comment'; i++; continue; }
    if (c === '"' || c === "'") { state = c === '"' ? 'string' : 'char'; continue; }
    if (c === '{') depth++;
    else if (c === '}' && --depth === 0) return i + 1;
  }
  throw new Error('Unclosed Android projection block');
}
function block(source, start, replacement = '') {
  const at = source.indexOf(start);
  if (at < 0 || source.indexOf(start, at + start.length) >= 0) throw new Error('Android projection block changed: ' + start);
  const open = source.indexOf('{', at), end = endBrace(source, open);
  return source.slice(0, at) + replacement + source.slice(end);
}
function between(source, start, end, replacement = '') {
  const a = source.indexOf(start), b = source.indexOf(end, a + start.length);
  if (a < 0 || b < 0 || source.indexOf(start, a + start.length) >= 0) throw new Error('Android projection span changed: ' + start);
  return source.slice(0, a) + replacement + source.slice(b);
}
function lines(source, regexp) { return source.replace(regexp, ''); }

function captureActivity(source, enabled) {
  if (!enabled.camera) {
    source = lines(source, /^import androidx\.camera\.video\..*;\n/gm);
    source = exact(source, '    private ImageCapture capture;\n');
    source = exact(source, '    private VideoCapture<Recorder> videoCapture;\n');
    source = exact(source, '    private Recording recording;\n');
    source = exact(source, 'v -> { if (session.video) toggleVideo(v); else takePhoto(v); },', 'v -> {},');
    const at = source.indexOf('                if (session.scan) {'), open = source.indexOf('{', at), end = endBrace(source, open);
    const onlyScan = source.slice(open + 1, end - 1);
    source = between(source, '                if (session.scan) {', '                captureUi.cameraReady();', onlyScan + '\n');
    source = block(source, '    private void takePhoto(View button)');
    source = block(source, '    private void toggleVideo(View button)');
    source = block(source, '    private void bindCaptureCamera(boolean front)');
    source = block(source, '    private void unbindCaptureUseCases()');
    source = block(source, '    private void switchCaptureCamera()', '    private void switchCaptureCamera() {}');
    source = block(source, '    private void refreshCameraFlip()', '    private void refreshCameraFlip() {}');
    source = exact(source, '            if (!session.scan && !session.ioPending && !session.videoState.pending()) { this.captureUi.cameraReady(); refreshCameraFlip(); }', '            this.captureUi.cameraReady();');
    source = lines(source, /^        if \(recording != null\).*\n|^            if \((capture|videoCapture) != null\).*\n|^        if \((capture|videoCapture) != null\).*\n/gm);
  }
  if (!enabled.scan) {
    source = lines(source, /^import com\.google\.zxing.*;\n/gm);
    source = lines(source, /^    private static final int SCAN_ALBUM_REQUEST.*\n|^    private final ExecutorService analyzer.*\n|^    private ImageAnalysis analysis;\n|^    private MultiFormatReader scanReader;\n|^    private List<BarcodeFormat> scanFormats;\n|^    private int torchGeneration;\n/gm);
    source = block(source, '    private final androidx.lifecycle.Observer<Integer> torchState');
    source = exact(source, '                boundCamera.getCameraInfo().getTorchState().removeObserver(this.torchState);\n');
    source = exact(source, 'v -> chooseScanAlbum(), v -> toggleScanTorch(), v -> switchCaptureCamera());', 'v -> {}, v -> {}, v -> switchCaptureCamera());');
    const at = source.indexOf('                if (session.scan) {'), end = endBrace(source, source.indexOf('{', at));
    source = source.slice(0, at) + '                if' + source.slice(end + ' else if'.length);
    source = block(source, '        if (session.scan) {');
    for (const name of ['toggleScanTorch', 'setScanTorch', 'pauseScanAnalysis', 'resumeScanAnalysis', 'scanMessage', 'chooseScanAlbum', 'readScanAlbum', 'decodeScanAlbum', 'decode']) {
      const re = new RegExp('    private (?:void|byte\\[\\]) ' + name + '\\(');
      const match = source.match(re); if (!match) throw new Error('Missing scanner method ' + name);
      source = block(source, match[0]);
    }
    source = block(source, '    @Override protected void onActivityResult');
    source = lines(source, /^        setScanTorch\(false, false\);\n|^        if \(analysis != null\).*\n|^            if \(analysis != null\).*\n/gm);
    source = exact(source, 'if (stopping) { if (session == null || !session.scanState.pickerPending()) finish(); return; }', 'if (stopping) { finish(); return; }');
    source = exact(source, 'if (session == null || !session.scanState.pickerPending()) finish();', 'finish();');
    source = exact(source, 'super.onStop(); setScanTorch(false, false);', 'super.onStop();');
    source = exact(source, 'session != null && !stopping && !session.scanState.pickerPending()', 'session != null && !stopping');
    source = exact(source, 'closeCapture(); analyzer.shutdown();', 'closeCapture();');
  }
  return source;
}

function captureService(source, enabled) {
  if (!enabled.camera) {
    source = exact(source, 'import android.media.MediaMetadataRetriever;\n');
    source = between(source, '    private static final ExecutorService VIDEO_IO', '    private static Session active;');
    source = exact(source, '        int maxDuration = CaptureVideoPolicy.DEFAULT_DURATION;', '        int maxDuration = 0;');
    source = between(source, '        if (video) try {', '        boolean qr =');
    source = exact(source, '        String id = requestId(args); long timeout = timeout(args);', '        if (!scan || video) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Camera capture was excluded from this build.")); return; }\n        String id = requestId(args); long timeout = timeout(args);');
    source = exact(source, '            if (session.video) requestPermission(session, "microphone", () -> launch(session));\n            else launch(session);', '            launch(session);');
    source = exact(source, '        final CaptureVideoState videoState = new CaptureVideoState();\n');
    for (const prefix of ['        OutputStream beginPhoto()', '        void photoFinished(', '        boolean beginVideo()', '        void videoStartFailed()', '        void videoFinalized(', '        private void completeVideo(']) source = block(source, prefix);
    source = exact(source, 'terminal = true; videoState.cancel();', 'terminal = true;');
    source = exact(source, ' || videoState.pending()', '');
  }
  if (!enabled.scan) {
    source = between(source, '        if (scan) {', '        if (disposed || host.isFinishing()', '        if (scan) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Scanning was excluded from this build.")); return; }\n');
    source = exact(source, 'value.terminal && !value.scanState.pickerPending()', 'value.terminal');
    source = exact(source, '        final CaptureScanState scanState = new CaptureScanState();\n');
    source = block(source, '        void scanned(');
    source = exact(source, '            scanState.cancel();\n');
    source = exact(source, ' || scanState.pending()', '');
  }
  return source;
}

function imageProcessor(source, enabled) {
  if (!enabled.scan) {
    source = exact(source, 'import com.google.zxing.*;\n');
    source = exact(source, '        List<BarcodeFormat> scanFormats;\n');
    source = between(source, '        List<BarcodeFormat> scanFormats =', '        int timeout =');
    source = exact(source, '        task.scanFormats = scanFormats;\n');
    source = exact(source, '        if ("scanImage".equals(task.action)) estimated += 6L * outWidth * outHeight;\n');
    source = block(source, '            if ("scanImage".equals(task.action)) {');
    source = exact(source, 'boolean scan = "scanImage".equals(action), save =', 'boolean scan = false, save =');
    source = exact(source, '    void invoke(String action, JSONObject args, BridgeResult.Once reply) throws JSONException {', '    void invoke(String action, JSONObject args, BridgeResult.Once reply) throws JSONException {\n        if ("scanImage".equals(action)) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Image scanning was excluded.")); return; }');
  }
  if (!enabled.imageProcessing) {
    source = block(source, '        if ("getImageCompositionCapabilities".equals(action)) {', '        if ("getImageCompositionCapabilities".equals(action)) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Image composition was excluded from this build.")); return; }');
    source = exact(source, '        if ("composeImage".equals(action)) { invokeComposition(args, requestId, reply); return; }\n');
    source = exact(source, '        ComposeSpec composition;\n');
    source = exact(source, '        if (task.composition != null) return compose(task);\n');
    source = block(source, '        if ("cropImage".equals(action)) {');
    // Crop/composition share a Rust helper typed with ComposeLayer. Metadata,
    // scanning and clipboard normalization still need the original Canvas path.
    source = block(source, '    private static boolean tryBlit(');
    source = exact(source, '            if (!(task.rect != null && tryBlit(decoded, output, orientation, task.rect, null, task.format))\n                    && !tryResize(task, mime, orientation, decoded, output)) {',
      '            if (!tryResize(task, mime, orientation, decoded, output)) {');
    source = exact(source, 'int maxWidth = integer(args, "maxWidth", 8192, 1, 8192), maxHeight = integer(args, "maxHeight", 8192, 1, 8192);', 'int maxWidth = 8192, maxHeight = 8192;');
    source = exact(source, '        int quality = integer(args, "quality", 80, 1, 100);', '        int quality = 100;');
    source = exact(source, '        String format = args.has("format") ? args.getString("format") : "jpeg";', '        String format = "png";');
    source = exact(source, '        double fit = Math.min(1, Math.min((double)task.maxWidth / rect[2], (double)task.maxHeight / rect[3]));', '        double fit = 1;');
    source = between(source, '    private static final class ComposeLayer', '    private static String composeText', '    private static double coordinate(JSONObject args, String key, double maximum) throws JSONException { Object value=args.opt(key); if (!(value instanceof Number)) throw new JSONException("Invalid coordinate"); double number=((Number)value).doubleValue(); if (Double.isNaN(number)||Double.isInfinite(number)||number<0||number>maximum) throw new JSONException("Invalid coordinate"); return number; }\n');
    for (const prefix of ['    private void invokeComposition(', '    private Map<String, Object> compose(', '    private void composeImageLayer(']) source = block(source, prefix);
    source = exact(source, '        String requestId = id(args, "requestId");', '        if (!Arrays.asList("getImageInfo", "saveImageToPhotosAlbum", "measureText", "cancelImageProcess", "__normalizeClipboardImage"'+(enabled.scan ? ', "scanImage"' : '')+').contains(action)) { reply.complete(BridgeResult.failure("UNSUPPORTED", "Image processing was excluded from this build.")); return; }\n        String requestId = id(args, "requestId");');
  }
  return source;
}

export function projectAndroidJava(name, source, enabled) {
  if (typeof source !== 'string') throw new Error('Missing original Android projection source ' + name);
  if (name === 'MizarCaptureActivity.java') return captureActivity(source, enabled);
  if (name === 'MizarCaptureService.java') return captureService(source, enabled);
  if (name === 'MizarImageProcessor.java') return imageProcessor(source, enabled);
  throw new Error('Unknown fixed Android source projection');
}
