package org.mizar.playground;

import android.graphics.*;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.os.Build;
import android.os.Environment;
import android.content.ContentValues;
import android.content.Context;
import android.provider.MediaStore;
import android.media.MediaScannerConnection;
import com.google.zxing.*;
import androidx.exifinterface.media.ExifInterface;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Local, immutable owned-image processing. Native decode is cooperatively cancelled, never freed while in use. */
final class MizarImageProcessor {
    private static final long LIMIT = 50L * 1024 * 1024;
    private static final AtomicBoolean SLOT = new AtomicBoolean();
    private static final ExecutorService WORKER = Executors.newSingleThreadExecutor();
    private final MizarDeviceFragment files;
    private final File cache;
    private final Handler main = new Handler(Looper.getMainLooper());
    private Task pending;
    private boolean disposed;
    MizarImageProcessor(MizarDeviceFragment files, File cache) { this.files = files; this.cache = cache; }
    private static final class Failure extends Exception {
        final String code;
        Failure(String code, String message) { super(message); this.code = code; }
    }
    private static final class Task {
        final String id, sourceId, action, format, resourceId = UUID.randomUUID().toString();
        final int quality, maxWidth, maxHeight;
        final int[] rect;
        final File source, output;
        final LinkedHashMap<String, File> sources = new LinkedHashMap<>();
        ComposeSpec composition;
        TextMeasureSpec measurement;
        String cancelCode;
        long deadline = Long.MAX_VALUE;
        final BridgeResult.Once reply;
        volatile boolean terminal;
        boolean reserved, outputTooLarge;
        List<BarcodeFormat> scanFormats;
        Runnable expire;
        Task(String id, String sourceId, String action, String format, int quality, int maxWidth, int maxHeight, int[] rect, File source, File cache, BridgeResult.Once reply) {
            this.id = id; this.sourceId = sourceId; this.action = action; this.format = format; this.quality = quality;
            this.maxWidth = maxWidth; this.maxHeight = maxHeight; this.rect = rect; this.source = source; this.reply = reply;
            if (source != null) sources.put(sourceId, source);
            output = new File(cache, "mizar-image-" + resourceId + ("png".equals(format) ? ".png" : ".jpg"));
        }
        void check() throws Failure {
            if (terminal) throw new Failure("CANCELLED", "Image processing cancelled.");
            if (android.os.SystemClock.elapsedRealtime() >= deadline) throw new Failure("TIMEOUT", "Image processing timed out.");
        }
        void awaitCallback(CountDownLatch callback) throws Exception {
            // 系统权限或媒体扫描丢失回调时，超时/取消也必须让物理 worker 退出并退槽。
            check();
            while (!callback.await(100, java.util.concurrent.TimeUnit.MILLISECONDS)) check();
            check();
        }
    }
    private static String id(JSONObject args, String name) throws JSONException {
        Object value = args.opt(name);
        if (!(value instanceof String) || ((String)value).isEmpty() || ((String)value).length() > 256) throw new JSONException("Invalid " + name);
        return (String)value;
    }
    private static int integer(JSONObject args, String name, int fallback, int minimum, int maximum) throws JSONException {
        if (!args.has(name)) return fallback;
        Object value = args.get(name);
        if (!(value instanceof Number)) throw new JSONException("Invalid " + name);
        double number = ((Number)value).doubleValue();
        if (Double.isNaN(number) || Double.isInfinite(number) || number != Math.floor(number) || number < minimum || number > maximum) throw new JSONException("Invalid " + name);
        return (int)number;
    }
    void invoke(String action, JSONObject args, BridgeResult.Once reply) throws JSONException {
        if ("getImageCompositionCapabilities".equals(action)) {
            MizarSystemActions.keys(args, new String[]{});
            if (disposed) { reply.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
            Map<String, Object> caps = new LinkedHashMap<>(); caps.put("version", 1);
            for (String feature : new String[]{"rect", "image", "path", "text", "pathCommands", "transform", "pathFill", "multipleContours", "evenOddFill", "measureText", "globalAlpha", "strokeStyle"}) caps.put(feature, true);
            caps.put("registeredFonts", false); caps.put("coordinateSpace", "image-pixels"); caps.put("maxLayers", 64); caps.put("maxTextLength", 1024); caps.put("maxPathCommands", 1024);
            reply.complete(BridgeResult.success(caps)); return;
        }
        String requestId = id(args, "requestId");
        if ("cancelImageProcess".equals(action)) { if (pending != null && pending.id.equals(requestId)) cancel(pending, "CANCELLED"); reply.complete(BridgeResult.success(null)); return; }
        if ("composeImage".equals(action)) { invokeComposition(args, requestId, reply); return; }
        if ("measureText".equals(action)) { invokeTextMeasurement(args, requestId, reply); return; }
        String sourceId = id(args, "fileId");
        boolean scan = "scanImage".equals(action), save = "saveImageToPhotosAlbum".equals(action);
        if (scan || save) MizarSystemActions.keys(args, scan ? new String[]{"fileId", "requestId", "timeout", "scanType"} : new String[]{"fileId", "requestId", "timeout"});
        List<BarcodeFormat> scanFormats = new ArrayList<>();
        if (scan) {
            JSONArray types = args.has("scanType") ? args.getJSONArray("scanType") : new JSONArray(Arrays.asList("qrCode", "barCode"));
            if (types.length() == 0) throw new JSONException("scanType must not be empty");
            for (int i = 0; i < types.length(); i++) {
                if ("qrCode".equals(types.get(i))) scanFormats.add(BarcodeFormat.QR_CODE);
                else if ("barCode".equals(types.get(i))) scanFormats.addAll(Arrays.asList(BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.CODE_93, BarcodeFormat.CODABAR, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.ITF, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E));
                else throw new JSONException("Invalid scanType");
            }
        }
        int timeout = integer(args, "timeout", save ? 120000 : 30000, 1, 600000);
        int quality = integer(args, "quality", 80, 1, 100);
        int maxWidth = integer(args, "maxWidth", 8192, 1, 8192), maxHeight = integer(args, "maxHeight", 8192, 1, 8192);
        String format = args.has("format") ? args.getString("format") : "jpeg";
        if (!"jpeg".equals(format) && !"png".equals(format)) throw new JSONException("Invalid image format");
        int[] rect = null;
        if ("cropImage".equals(action)) {
            JSONObject area = args.getJSONObject("rect");
            for (String field : new String[]{"x", "y", "width", "height"}) if (!area.has(field)) throw new JSONException("Missing crop field");
            rect = new int[]{integer(area, "x", 0, 0, 8192), integer(area, "y", 0, 0, 8192), integer(area, "width", 0, 1, 8192), integer(area, "height", 0, 1, 8192)};
        }
        if (disposed) { reply.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
        if (!SLOT.compareAndSet(false, true)) { reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another native image task is still processing.")); return; }
        File source = files.acquireTransferFile(sourceId);
        if (source == null) { SLOT.set(false); reply.complete(BridgeResult.failure("INVALID_ARGUMENT", "Image file is not owned or was released.")); return; }
        Task task = new Task(requestId, sourceId, action, format, quality, maxWidth, maxHeight, rect, source, cache, reply);
        task.scanFormats = scanFormats;
        pending = task;
        if (!"getImageInfo".equals(action) && !scan && !save) {
            task.reserved = files.reserveDownload(task.resourceId, LIMIT);
            if (!task.reserved) { files.releaseTransferFile(sourceId); pending = null; SLOT.set(false); reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Owned cache quota exhausted (256 MiB / 128 resources).")); return; }
        }
        submit(task, timeout);
    }
    private void submit(Task task, int timeout) {
        task.deadline = android.os.SystemClock.elapsedRealtime() + timeout;
        task.expire = () -> cancel(task, "TIMEOUT"); main.postDelayed(task.expire, timeout);
        WORKER.execute(() -> {
            Map<String, Object> result = null; Failure failure = null;
            try { result = process(task); }
            catch (Failure error) { failure = error; }
            catch (OutOfMemoryError error) { failure = new Failure("RESOURCE_EXHAUSTED", "Image memory budget exhausted."); }
            catch (Exception error) { failure = new Failure(task.outputTooLarge ? "RESOURCE_EXHAUSTED" : "MEDIA_ERROR", "Image decode or encode failed."); }
            Map<String, Object> completed = result; Failure failed = failure;
            main.post(() -> finish(task, completed, failed));
        });
    }
    private void cancel(Task task, String code) {
        if (task.terminal) return;
        task.terminal = true; main.removeCallbacks(task.expire);
        if (task.measurement != null) { task.cancelCode = code; return; } // measured reply is a physical worker-end ACK
        try { task.reply.complete(BridgeResult.failure(code, "Image processing " + ("TIMEOUT".equals(code) ? "timed out." : "cancelled."))); } catch (RuntimeException ignored) {}
        // Keep source lease, output reservation and the process-wide slot until the worker exits.
    }
    private void finish(Task task, Map<String, Object> result, Failure error) {
        main.removeCallbacks(task.expire);
        if (!task.terminal) { try { task.check(); } catch (Failure expired) { error = expired; } }
        boolean success = !disposed && !task.terminal && error == null;
        if (success && task.reserved && !files.registerDownload(task.resourceId, task.output)) { success = false; error = new Failure("RESOURCE_EXHAUSTED", "Output could not be registered."); }
        if (!success && task.reserved) files.discardOwnedPartial(task.resourceId, task.output);
        for (String sourceId : task.sources.keySet()) files.releaseTransferFile(sourceId);
        if (pending == task) pending = null; SLOT.set(false);
        if (task.measurement != null) {
            String code = task.cancelCode != null ? task.cancelCode : error != null ? error.code : "CANCELLED";
            try { task.reply.complete(BridgeResult.success(success ? result : MizarDeviceFragment.map("physicalEnded", true, "errorCode", code))); } catch (RuntimeException ignored) {}
            task.terminal = true; return;
        }
        if (task.terminal) return;
        task.terminal = true;
        try { task.reply.complete(success ? BridgeResult.success(result) : BridgeResult.failure(error == null ? "CANCELLED" : error.code, error == null ? "Runtime disposed." : error.getMessage())); } catch (RuntimeException ignored) {}
    }
    void dispose() { disposed = true; if (pending != null) cancel(pending, "CANCELLED"); }
    private static void dimensions(int width, int height) throws Failure {
        if (width <= 0 || height <= 0) throw new Failure("MEDIA_ERROR", "Invalid image dimensions.");
        if (width > 8192 || height > 8192 || (long)width * height > 24000000) throw new Failure("RESOURCE_EXHAUSTED", "Images are limited to 8192 per edge and 24 MP.");
    }
    /** Container validation before any pixel allocation; APNG and multi-picture JPEG are not flattened silently. */
    private static String container(Task task) throws IOException, Failure {
        return container(task, task.source);
    }
    private static String container(Task task, File source) throws IOException, Failure {
        try (RandomAccessFile input = new RandomAccessFile(source, "r")) {
            long size = input.length(); if (size <= 0) throw new Failure("MEDIA_ERROR", "Empty image.");
            if (size > LIMIT) throw new Failure("RESOURCE_EXHAUSTED", "Input image exceeds 50 MiB.");
            if (size >= 8 && input.readLong() == 0x89504e470d0a1a0aL) {
                boolean header = false, end = false;
                while (input.getFilePointer() + 12 <= size) {
                    task.check(); long count = input.readInt() & 0xffffffffL; int type = input.readInt();
                    if (count > size - input.getFilePointer() - 4) throw new Failure("MEDIA_ERROR", "Malformed PNG chunk.");
                    if (!header && (type != 0x49484452 || count != 13)) throw new Failure("MEDIA_ERROR", "Missing PNG header.");
                    if (type == 0x6163544c) throw new Failure("UNSUPPORTED", "Animated images are unsupported.");
                    if (!header) { int width = input.readInt(), height = input.readInt(); dimensions(width, height); input.seek(input.getFilePointer() + count - 8 + 4); header = true; }
                    else input.seek(input.getFilePointer() + count + 4);
                    if (type == 0x49454e44) { end = count == 0; break; }
                }
                if (!header || !end) throw new Failure("MEDIA_ERROR", "Incomplete PNG."); return "image/png";
            }
            input.seek(0);
            if (size < 4 || input.readUnsignedShort() != 0xffd8) throw new Failure("UNSUPPORTED", "Only static JPEG and PNG are supported.");
            while (input.getFilePointer() < size) {
                task.check(); if (input.readUnsignedByte() != 0xff) throw new Failure("MEDIA_ERROR", "Malformed JPEG marker.");
                int marker; do { marker = input.readUnsignedByte(); } while (marker == 0xff);
                if (marker == 0xda || marker == 0xd9) break;
                if (marker == 0x01 || marker >= 0xd0 && marker <= 0xd7) continue;
                int length = input.readUnsignedShort(); if (length < 2 || length - 2 > size - input.getFilePointer()) throw new Failure("MEDIA_ERROR", "Malformed JPEG segment.");
                long next = input.getFilePointer() + length - 2;
                if (marker == 0xe2 && length >= 6 && input.readInt() == 0x4d504600) throw new Failure("UNSUPPORTED", "Multi-picture JPEG is unsupported.");
                input.seek(next);
            }
            return "image/jpeg";
        }
    }
    interface Resizer {
        int qr(Bitmap output, String cells, int modules, int x, int y, int size);
        boolean resize(Bitmap source, Bitmap output);
        int blit(Bitmap source, Bitmap output, double x, double y, double width, double height,
                 double opacity, double[] transform, boolean crop, boolean opaque);
    }

    // Resolve only for the first eligible image on the worker, never on app launch.
    // Gradle omits both this implementation and its library in ordinary builds.
    private static final class OptionalResize {
        static final Resizer BACKEND = load();
        private static Resizer load() {
            try {
                return Class.forName("org.mizar.playground.MizarRustImage")
                        .asSubclass(Resizer.class).getDeclaredConstructor().newInstance();
            } catch (ReflectiveOperationException | LinkageError | SecurityException unavailable) {
                return null;
            }
        }
    }

    private static boolean plainJpeg(Task task, String mime, int orientation, Bitmap source) {
        if (!"compressImage".equals(task.action) || task.rect != null || !"image/jpeg".equals(mime) ||
                !"jpeg".equals(task.format) || orientation != ExifInterface.ORIENTATION_NORMAL ||
                source.hasAlpha() || source.getConfig() != Bitmap.Config.ARGB_8888) return false;
        // Keep Canvas responsible for color conversion and HDR tone mapping.
        if (Build.VERSION.SDK_INT >= 34 && source.hasGainmap()) return false;
        return Build.VERSION.SDK_INT < 26 || (source.getColorSpace() != null && source.getColorSpace().isSrgb());
    }

    private static boolean directEncode(Task task, String mime, int orientation, Bitmap source,
                                        int width, int height, int outWidth, int outHeight) {
        // The JPEG decoder can already reach the requested size via inSampleSize.
        return source.getWidth() == outWidth && source.getHeight() == outHeight &&
                (long)width * outHeight == (long)height * outWidth && plainJpeg(task, mime, orientation, source);
    }

    private static boolean tryResize(Task task, String mime, int orientation, Bitmap source, Bitmap output) {
        if (!android.os.Process.is64Bit() || Build.SUPPORTED_64_BIT_ABIS.length == 0 ||
                !"arm64-v8a".equals(Build.SUPPORTED_64_BIT_ABIS[0])) return false;
        if (output.getWidth() > source.getWidth() || output.getHeight() > source.getHeight() ||
                (output.getWidth() == source.getWidth() && output.getHeight() == source.getHeight()) ||
                !plainJpeg(task, mime, orientation, source)) return false;
        Resizer backend = OptionalResize.BACKEND;
        if (backend == null) return false;
        try { return backend.resize(source, output); }
        catch (LinkageError | RuntimeException unavailable) { return false; }
    }

    private static boolean tryBlit(Bitmap source, Bitmap output, int orientation, int[] crop,
                                   ComposeLayer layer, String format) throws Failure {
        if (orientation != 1 || source.getConfig() != Bitmap.Config.ARGB_8888 ||
                (source.hasAlpha() && (!source.isPremultiplied() || (crop != null && "jpeg".equals(format)))) ||
                (Build.VERSION.SDK_INT >= 34 && source.hasGainmap()) ||
                (Build.VERSION.SDK_INT >= 26 && (source.getColorSpace() == null || !source.getColorSpace().isSrgb()))) return false;
        if (crop != null && (crop[2] != output.getWidth() || crop[3] != output.getHeight())) return false;
        if (layer != null && (layer.width != source.getWidth() || layer.height != source.getHeight())) return false;
        Resizer backend = OptionalResize.BACKEND;
        if (backend == null) return false;
        int status;
        try {
            status = crop != null
                    ? backend.blit(source, output, crop[0], crop[1], crop[2], crop[3], 1, null, true, !source.hasAlpha())
                    : backend.blit(source, output, layer.x, layer.y, layer.width, layer.height, layer.opacity,
                            layer.transform, false, !source.hasAlpha());
        } catch (LinkageError unavailable) { return false; }
        // Never replay a partially committed transparent layer on an unlock failure.
        if (status < 0) throw new Failure("MEDIA_ERROR", "Image bitmap unlock was not acknowledged.");
        return status == 0;
    }

    private Map<String, Object> process(Task task) throws Exception {
        if (task.measurement != null) return measureText(task);
        if (task.composition != null) return compose(task);
        task.check(); String mime = container(task);
        BitmapFactory.Options options = new BitmapFactory.Options(); options.inJustDecodeBounds = true; options.inScaled = false;
        BitmapFactory.decodeFile(task.source.getAbsolutePath(), options);
        int encodedWidth = options.outWidth, encodedHeight = options.outHeight; dimensions(encodedWidth, encodedHeight);
        if (!mime.equals(options.outMimeType)) throw new Failure("MEDIA_ERROR", "Image container does not match decoder.");
        ExifInterface exif = new ExifInterface(task.source.getAbsolutePath());
        int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
        if (orientation == ExifInterface.ORIENTATION_UNDEFINED) orientation = ExifInterface.ORIENTATION_NORMAL;
        if (orientation < 1 || orientation > 8) throw new Failure("MEDIA_ERROR", "Invalid EXIF orientation.");
        boolean swapped = orientation >= 5;
        int width = swapped ? encodedHeight : encodedWidth, height = swapped ? encodedWidth : encodedHeight;
        task.check();
        if ("getImageInfo".equals(task.action)) return MizarDeviceFragment.map("width", width, "height", height, "encodedWidth", encodedWidth, "encodedHeight", encodedHeight, "orientation", orientation, "mimeType", mime, "size", task.source.length());
        if ("saveImageToPhotosAlbum".equals(task.action)) return save(task, mime);
        int[] rect = task.rect == null ? new int[]{0, 0, width, height} : task.rect;
        if (rect[0] + rect[2] > width || rect[1] + rect[3] > height) throw new Failure("INVALID_ARGUMENT", "Crop rectangle is outside the oriented image.");
        double fit = Math.min(1, Math.min((double)task.maxWidth / rect[2], (double)task.maxHeight / rect[3]));
        int outWidth = Math.max(1, (int)Math.floor(rect[2] * fit)), outHeight = Math.max(1, (int)Math.floor(rect[3] * fit)); dimensions(outWidth, outHeight);
        options.inJustDecodeBounds = false; options.inPreferredConfig = Bitmap.Config.ARGB_8888; options.inSampleSize = 1;
        // Compression can decode near the target size; crop stays in the exact original-pixel coordinate plane.
        if (task.rect == null) while (width / (options.inSampleSize * 2) >= outWidth && height / (options.inSampleSize * 2) >= outHeight) options.inSampleSize *= 2;
        long estimated = 4L * ((encodedWidth + options.inSampleSize - 1) / options.inSampleSize) * ((encodedHeight + options.inSampleSize - 1) / options.inSampleSize) + 4L * outWidth * outHeight + 8L * 1024 * 1024;
        if ("scanImage".equals(task.action)) estimated += 6L * outWidth * outHeight;
        if (estimated > Math.min(200L * 1024 * 1024, Runtime.getRuntime().maxMemory() / 2)) throw new Failure("RESOURCE_EXHAUSTED", "Image requires too much working memory.");
        Bitmap decoded = null, output = null;
        try {
            task.check(); decoded = BitmapFactory.decodeFile(task.source.getAbsolutePath(), options);
            if (decoded == null) throw new Failure("MEDIA_ERROR", "Image could not decode.");
            dimensions(decoded.getWidth(), decoded.getHeight());
            if ((long)decoded.getAllocationByteCount() + 4L * outWidth * outHeight + 8L * 1024 * 1024 > Math.min(200L * 1024 * 1024, Runtime.getRuntime().maxMemory() / 2)) throw new Failure("RESOURCE_EXHAUSTED", "Decoded image exceeds the working memory budget.");
            task.check();
            if (directEncode(task, mime, orientation, decoded, width, height, outWidth, outHeight))
                return encode(task, decoded, outWidth, outHeight);
            output = Bitmap.createBitmap(outWidth, outHeight, Bitmap.Config.ARGB_8888);
            if (!(task.rect != null && tryBlit(decoded, output, orientation, task.rect, null, task.format))
                    && !tryResize(task, mime, orientation, decoded, output)) {
                task.check();
                Canvas canvas = new Canvas(output); canvas.drawColor("jpeg".equals(task.format) ? Color.WHITE : Color.TRANSPARENT);
                float[] values = orientationMatrix(orientation, encodedWidth, encodedHeight);
                float sx = (float)outWidth / rect[2], sy = (float)outHeight / rect[3];
                float rawX = (float)encodedWidth / decoded.getWidth(), rawY = (float)encodedHeight / decoded.getHeight();
                values[0] *= rawX * sx; values[1] *= rawY * sx; values[2] = (values[2] - rect[0]) * sx;
                values[3] *= rawX * sy; values[4] *= rawY * sy; values[5] = (values[5] - rect[1]) * sy;
                Matrix matrix = new Matrix(); matrix.setValues(values); canvas.drawBitmap(decoded, matrix, new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG));
            }
            decoded.recycle(); decoded = null; task.check();
            if ("scanImage".equals(task.action)) {
                int[] colors = new int[outWidth * outHeight]; output.getPixels(colors, 0, outWidth, 0, 0, outWidth, outHeight);
                Result result;
                try { result = MizarBarcodeDecoder.decode(outWidth, outHeight, colors, task.scanFormats); }
                catch (NotFoundException error) { throw new Failure("MEDIA_ERROR", "No requested code was detected in the image."); }
                task.check(); String value = result.getText();
                if (!task.scanFormats.contains(result.getBarcodeFormat())) throw new Failure("MEDIA_ERROR", "Decoder returned an unrequested code type.");
                if (value == null || value.isEmpty()) throw new Failure("MEDIA_ERROR", "Code has no text.");
                if (value.length() > 65536) throw new Failure("RESOURCE_EXHAUSTED", "Code text exceeds 65536 characters.");
                String barcode = result.getBarcodeFormat().name().toLowerCase(Locale.ROOT);
                return MizarDeviceFragment.map("result", value, "scanType", result.getBarcodeFormat() == BarcodeFormat.QR_CODE ? "qrCode" : "barCode", "format", barcode);
            }
            return encode(task, output, outWidth, outHeight);
        } finally { if (decoded != null) decoded.recycle(); if (output != null) output.recycle(); }
    }
    private Map<String, Object> encode(Task task, Bitmap output, int outWidth, int outHeight) throws Exception {
            task.check();
            try (OutputStream stream = new FilterOutputStream(new FileOutputStream(task.output)) {
                long size;
                @Override public void write(byte[] data, int offset, int count) throws IOException {
                    if (count > LIMIT - size) { task.outputTooLarge = true; throw new IOException("Output exceeds 50 MiB"); }
                    if (task.terminal || android.os.SystemClock.elapsedRealtime() >= task.deadline) throw new IOException("Output cancelled or timed out");
                    out.write(data, offset, count); size += count;
                }
                @Override public void write(int value) throws IOException {
                    if (size >= LIMIT) { task.outputTooLarge = true; throw new IOException("Output exceeds 50 MiB"); }
                    if (task.terminal || android.os.SystemClock.elapsedRealtime() >= task.deadline) throw new IOException("Output cancelled or timed out"); out.write(value); size++;
                }
            }) {
                if (!output.compress("png".equals(task.format) ? Bitmap.CompressFormat.PNG : Bitmap.CompressFormat.JPEG, task.quality, stream)) throw new Failure(task.outputTooLarge ? "RESOURCE_EXHAUSTED" : "MEDIA_ERROR", "Image encoder failed or exceeded 50 MiB.");
            }
            task.check(); if (task.output.length() <= 0 || task.output.length() > LIMIT) throw new Failure("RESOURCE_EXHAUSTED", "Invalid output size.");
            return MizarDeviceFragment.map("id", task.resourceId, "path", Uri.fromFile(task.output).toString(), "size", task.output.length(), "name", task.output.getName(), "mimeType", "png".equals(task.format) ? "image/png" : "image/jpeg", "type", "image", "width", outWidth, "height", outHeight);
    }
    private static final class ComposeLayer {
        String cells;
        int modules;
        String type, fileId, fit;
        double x, y, width, height, lineWidth, opacity = 1;
        int color;
        double[][] points;
        String text, align, fillRule; double fontSize; double[] transform; List<ComposeCommand> commands;
        ComposeStroke strokeStyle;
    }
    private static final class ComposeStroke { String cap, join; double miter, offset; float[] dash; }
    private static final class ComposeCommand { String op; double[] coordinates; }
    private static final class ComposeSpec {
        int width, height, background, quality, timeout;
        String format;
        final List<ComposeLayer> layers = new ArrayList<>();
    }
    private static double coordinate(JSONObject args, String key, double maximum) throws JSONException {
        Object value = args.opt(key);
        if (!(value instanceof Number)) throw new JSONException("Invalid composition coordinate");
        double number = ((Number)value).doubleValue();
        if (Double.isNaN(number) || Double.isInfinite(number) || number < 0 || number > maximum) throw new JSONException("Invalid composition coordinate");
        return number;
    }
    private static int composeColor(Object value) throws JSONException {
        if (!(value instanceof String)) throw new JSONException("Invalid composition color");
        String color = (String)value;
        if ((color.length() != 7 && color.length() != 9) || !color.matches("#[0-9a-fA-F]{6}([0-9a-fA-F]{2})?")) throw new JSONException("Invalid composition color");
        long rgba = Long.parseLong(color.substring(1), 16);
        return color.length() == 7 ? (int)(0xff000000L | rgba) : (int)((rgba >>> 8) | ((rgba & 255) << 24));
    }
    private static double boundedStyle(JSONObject args, String key, double fallback, double minimum, double maximum) throws JSONException {
        if (!args.has(key)) return fallback; Object value = args.get(key);
        if (!(value instanceof Number)) throw new JSONException("Invalid composition style"); double n = ((Number)value).doubleValue();
        if (Double.isNaN(n) || Double.isInfinite(n) || n < minimum || n > maximum) throw new JSONException("Invalid composition style"); return n;
    }
    private static ComposeStroke compositionStroke(JSONObject raw) throws JSONException {
        MizarSystemActions.keys(raw, new String[]{"lineCap", "lineJoin", "miterLimit", "lineDash", "dashOffset"}); ComposeStroke result = new ComposeStroke();
        Object cap = raw.has("lineCap") ? raw.get("lineCap") : "round", join = raw.has("lineJoin") ? raw.get("lineJoin") : "round";
        if (!Arrays.asList("butt", "round", "square").contains(cap) || !Arrays.asList("miter", "round", "bevel").contains(join)) throw new JSONException("Invalid composition stroke");
        result.cap = (String)cap; result.join = (String)join; result.miter = boundedStyle(raw, "miterLimit", 10, 1, 64); result.offset = boundedStyle(raw, "dashOffset", 0, -8192, 8192);
        JSONArray values = raw.has("lineDash") ? raw.getJSONArray("lineDash") : new JSONArray(); if (values.length() > 16) throw new JSONException("Dash pattern exceeds 16 entries");
        int size = values.length(); result.dash = new float[size % 2 == 0 ? size : size * 2]; boolean nonzero = false;
        for (int i = 0; i < size; i++) { Object value = values.get(i); if (!(value instanceof Number)) throw new JSONException("Invalid dash entry"); double n = ((Number)value).doubleValue(); if (Double.isNaN(n) || Double.isInfinite(n) || n < 0 || n > 1024) throw new JSONException("Invalid dash entry"); result.dash[i] = (float)n; nonzero |= n > 0; if (size % 2 != 0) result.dash[i + size] = (float)n; }
        if (size > 0 && !nonzero) throw new JSONException("Dash pattern must contain a positive interval"); return result;
    }
    private static void applyStroke(Paint paint, ComposeLayer layer) {
        paint.setStyle(Paint.Style.STROKE); paint.setStrokeWidth((float)layer.lineWidth); ComposeStroke style = layer.strokeStyle;
        paint.setStrokeCap(style == null || "round".equals(style.cap) ? Paint.Cap.ROUND : "butt".equals(style.cap) ? Paint.Cap.BUTT : Paint.Cap.SQUARE);
        paint.setStrokeJoin(style == null || "round".equals(style.join) ? Paint.Join.ROUND : "miter".equals(style.join) ? Paint.Join.MITER : Paint.Join.BEVEL);
        if (style != null) { paint.setStrokeMiter((float)style.miter); if (style.dash.length > 0) paint.setPathEffect(new DashPathEffect(style.dash, (float)style.offset)); }
    }
    private static ComposeSpec composition(JSONObject args) throws JSONException, Failure {
        MizarSystemActions.keys(args, new String[]{"width", "height", "background", "format", "quality", "layers", "timeout", "requestId"});
        if (!args.has("width") || !args.has("height")) throw new JSONException("Composition dimensions required");
        ComposeSpec spec = new ComposeSpec(); spec.width = integer(args, "width", 0, 1, 4096); spec.height = integer(args, "height", 0, 1, 4096);
        if ((long)spec.width * spec.height > 8000000) throw new Failure("RESOURCE_EXHAUSTED", "Composition exceeds 8 MP.");
        Object format = args.has("format") ? args.get("format") : "png";
        if (!"png".equals(format) && !"jpeg".equals(format)) throw new JSONException("Invalid output format");
        spec.format = (String)format; spec.quality = integer(args, "quality", 80, 1, 100); spec.timeout = integer(args, "timeout", 30000, 1, 600000);
        spec.background = composeColor(args.has("background") ? args.get("background") : "#00000000");
        JSONArray layers = args.getJSONArray("layers"); if (layers.length() < 1 || layers.length() > 64) throw new JSONException("Expected 1..64 layers");
        int imageCount = 0, pointCount = 0, commandCount = 0;
        for (int index = 0; index < layers.length(); index++) {
            JSONObject raw = layers.getJSONObject(index); ComposeLayer layer = new ComposeLayer(); Object type = raw.opt("type");
            layer.opacity = boundedStyle(raw, "opacity", 1, 0, 1);
            if (raw.has("transform")) {
                JSONArray matrix = raw.getJSONArray("transform"); if (matrix.length() != 6) throw new JSONException("Transform requires six coefficients");
                layer.transform = new double[6];
                for (int c = 0; c < 6; c++) { Object value = matrix.get(c); if (!(value instanceof Number)) throw new JSONException("Invalid transform"); double n = ((Number)value).doubleValue(); if (Double.isNaN(n) || Double.isInfinite(n) || Math.abs(n) > (c < 4 ? 16 : 8192)) throw new JSONException("Invalid transform"); layer.transform[c] = n; }
            }
            if ("qrMatrix".equals(type)) {
                MizarSystemActions.keys(raw, new String[]{"type", "cells", "modules", "x", "y", "size"});
                if (++imageCount > 8) throw new Failure("RESOURCE_EXHAUSTED", "Too many image layers.");
                layer.type = "qrMatrix";
                layer.modules = integer(raw, "modules", 0, 1, 185);
                layer.width = integer(raw, "size", 0, Math.max(16, layer.modules), 1024);
                layer.x = integer(raw, "x", -1, 0, spec.width - (int)layer.width);
                layer.y = integer(raw, "y", -1, 0, spec.height - (int)layer.width);
                if (!(raw.opt("cells") instanceof String) || layer.modules < 1 || layer.width < 16 ||
                        layer.x < 0 || layer.y < 0) throw new JSONException("Incomplete QR layer");
                layer.cells = raw.getString("cells");
                if (layer.cells.length() != layer.modules * layer.modules || !layer.cells.matches("[01]+"))
                    throw new JSONException("Invalid QR matrix");
            } else if ("path".equals(type)) {
                MizarSystemActions.keys(raw, new String[]{"type", "points", "color", "lineWidth", "transform", "opacity", "strokeStyle"}); layer.type = "path";
                if (raw.has("strokeStyle")) layer.strokeStyle = compositionStroke(raw.getJSONObject("strokeStyle"));
                layer.color = composeColor(raw.opt("color")); layer.lineWidth = coordinate(raw, "lineWidth", 64);
                if (layer.lineWidth < 0.5) throw new JSONException("Invalid line width");
                JSONArray points = raw.getJSONArray("points"); if (points.length() < 1 || points.length() > 1024) throw new JSONException("Expected 1..1024 points");
                pointCount += points.length(); if (pointCount > 4096) throw new Failure("RESOURCE_EXHAUSTED", "Composition exceeds 4096 points.");
                layer.points = new double[points.length()][2];
                for (int p = 0; p < points.length(); p++) { JSONObject point = points.getJSONObject(p); MizarSystemActions.keys(point, new String[]{"x", "y"}); layer.points[p][0] = coordinate(point, "x", spec.width); layer.points[p][1] = coordinate(point, "y", spec.height); }
            } else if ("pathCommands".equals(type)) {
                MizarSystemActions.keys(raw, new String[]{"type", "commands", "color", "lineWidth", "transform", "fillRule", "opacity", "strokeStyle"}); layer.type = "pathCommands";
                if (raw.has("strokeStyle")) layer.strokeStyle = compositionStroke(raw.getJSONObject("strokeStyle"));
                if (raw.has("fillRule")) { if (!"nonzero".equals(raw.opt("fillRule")) && !"evenodd".equals(raw.opt("fillRule"))) throw new JSONException("Invalid contour fill rule"); layer.fillRule = raw.getString("fillRule"); }
                layer.color = composeColor(raw.opt("color")); layer.lineWidth = coordinate(raw, "lineWidth", 64);
                if (layer.lineWidth < 0.5) throw new JSONException("Invalid line width");
                JSONArray commands = raw.getJSONArray("commands"); if (commands.length() < 1 || commands.length() > 256) throw new JSONException("Expected 1..256 curve commands");
                commandCount += commands.length(); if (commandCount > 1024) throw new Failure("RESOURCE_EXHAUSTED", "Composition exceeds 1024 curve commands.");
                layer.commands = new ArrayList<>(); int contourCount = 0; boolean closed = false;
                for (int p = 0; p < commands.length(); p++) {
                    JSONObject command = commands.getJSONObject(p); Object op = command.opt("op"); String[] coordinates;
                    if ("M".equals(op) || "L".equals(op)) coordinates = new String[]{"x", "y"};
                    else if ("Q".equals(op)) coordinates = new String[]{"cpx", "cpy", "x", "y"};
                    else if ("C".equals(op)) coordinates = new String[]{"cp1x", "cp1y", "cp2x", "cp2y", "x", "y"};
                    else if ("Z".equals(op)) coordinates = new String[]{};
                    else throw new JSONException("Invalid curve command");
                    if (p == 0 && !"M".equals(op) || closed && !"M".equals(op)) throw new JSONException("Closed contour requires a new M");
                    if ("M".equals(op)) { if (++contourCount > 16) throw new Failure("RESOURCE_EXHAUSTED", "Composition exceeds 16 contours per layer."); closed = false; }
                    else if ("Z".equals(op)) closed = true;
                    String[] allowed = new String[coordinates.length + 1]; allowed[0] = "op"; System.arraycopy(coordinates, 0, allowed, 1, coordinates.length); MizarSystemActions.keys(command, allowed);
                    ComposeCommand copied = new ComposeCommand(); copied.op = (String)op; copied.coordinates = new double[coordinates.length];
                    for (int c = 0; c < coordinates.length; c++) copied.coordinates[c] = coordinate(command, coordinates[c], c % 2 == 0 ? spec.width : spec.height);
                    pointCount += coordinates.length / 2; if (pointCount > 4096) throw new Failure("RESOURCE_EXHAUSTED", "Composition exceeds 4096 anchors and controls.");
                    layer.commands.add(copied);
                }
            } else if ("rect".equals(type) || "image".equals(type) || "text".equals(type)) {
                layer.type = (String)type;
                MizarSystemActions.keys(raw, "rect".equals(type) ? new String[]{"type", "x", "y", "width", "height", "color", "transform", "opacity"} : "text".equals(type) ? new String[]{"type", "text", "x", "y", "width", "height", "fontSize", "color", "align", "fontFamily", "transform", "opacity"} : new String[]{"type", "x", "y", "width", "height", "fileId", "fit", "transform", "opacity"});
                layer.x = coordinate(raw, "x", spec.width); layer.y = coordinate(raw, "y", spec.height); layer.width = coordinate(raw, "width", 4096); layer.height = coordinate(raw, "height", 4096);
                double[] turn = layer.transform;
                boolean quarterTurn = "image".equals(type) && "stretch".equals(raw.opt("fit")) && layer.x == 0 && layer.y == 0 && layer.width == spec.height && layer.height == spec.width && turn != null &&
                    ((turn[0] == 0 && turn[1] == 1 && turn[2] == -1 && turn[3] == 0 && turn[4] == layer.height && turn[5] == 0) ||
                     (turn[0] == 0 && turn[1] == -1 && turn[2] == 1 && turn[3] == 0 && turn[4] == 0 && turn[5] == layer.width));
                if (layer.width <= 0 || layer.height <= 0 || (!quarterTurn && (layer.x + layer.width > spec.width || layer.y + layer.height > spec.height))) throw new JSONException("Composition rectangle outside canvas");
                if ("rect".equals(type)) layer.color = composeColor(raw.opt("color"));
                else if ("text".equals(type)) {
                    layer.text = composeText(raw.opt("text")); layer.fontSize = coordinate(raw, "fontSize", 256); if (layer.fontSize < 1) throw new JSONException("Invalid font size");
                    Object family = raw.has("fontFamily") ? raw.get("fontFamily") : "system", align = raw.has("align") ? raw.get("align") : "left";
                    if (!"system".equals(family) || (!"left".equals(align) && !"center".equals(align) && !"right".equals(align))) throw new JSONException("Only system-font text supported");
                    layer.align = (String)align; layer.color = composeColor(raw.opt("color"));
                }
                else {
                    if (++imageCount > 8) throw new Failure("RESOURCE_EXHAUSTED", "Composition exceeds 8 image placements.");
                    layer.fileId = id(raw, "fileId"); Object fit = raw.has("fit") ? raw.get("fit") : "contain";
                    if (!"contain".equals(fit) && !"cover".equals(fit) && !"stretch".equals(fit)) throw new JSONException("Invalid image fit"); layer.fit = (String)fit;
                }
            } else throw new JSONException("Unknown composition layer");
            spec.layers.add(layer);
        }
        return spec;
    }
    private static String composeText(Object value) throws JSONException {
        if (!(value instanceof String)) throw new JSONException("Invalid text"); String text = (String)value;
        if (text.length() < 1 || text.length() > 1024) throw new JSONException("Invalid text length");
        for (int index = 0; index < text.length(); index++) {
            char unit = text.charAt(index);
            if (unit < 32 || (unit >= 127 && unit <= 159) || unit == 0x2028 || unit == 0x2029) throw new JSONException("Text must be one line");
            if (Character.isHighSurrogate(unit)) { if (++index >= text.length() || !Character.isLowSurrogate(text.charAt(index))) throw new JSONException("Unpaired surrogate"); }
            else if (Character.isLowSurrogate(unit)) throw new JSONException("Unpaired surrogate");
        }
        if (text.getBytes(java.nio.charset.StandardCharsets.UTF_8).length > 4096) throw new JSONException("Text exceeds UTF-8 bound"); return text;
    }
    private static final class TextMeasureSpec { String text; double fontSize; }
    private void invokeTextMeasurement(JSONObject args, String requestId, BridgeResult.Once reply) throws JSONException {
        MizarSystemActions.keys(args, new String[]{"requestId", "text", "fontSize", "fontFamily", "timeout"});
        TextMeasureSpec spec = new TextMeasureSpec(); spec.text = composeText(args.opt("text")); spec.fontSize = coordinate(args, "fontSize", 256);
        if (spec.fontSize < 1 || !"system".equals(args.opt("fontFamily"))) throw new JSONException("Only bounded system-font measurement supported");
        int timeout = integer(args, "timeout", 5000, 1, 120000);
        if (disposed) { reply.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
        if (!SLOT.compareAndSet(false, true)) { reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another native image task is still processing.")); return; }
        Task task = new Task(requestId, "", "measureText", "png", 80, 0, 0, null, null, cache, reply); task.measurement = spec;
        // No source acquisition, output reservation, bitmap, file IO or encoder.
        pending = task; submit(task, timeout);
    }
    private Map<String, Object> measureText(Task task) throws Failure {
        task.check(); TextMeasureSpec spec = task.measurement;
        Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG); paint.setTypeface(Typeface.DEFAULT); paint.setTextSize((float)spec.fontSize);
        double width = paint.measureText(spec.text); Paint.FontMetrics metrics = paint.getFontMetrics(); double ascent = -metrics.ascent, descent = metrics.descent;
        for (double value : new double[]{width, ascent, descent}) if (Double.isNaN(value) || Double.isInfinite(value) || value < 0 || value > 1048576) throw new Failure("MEDIA_ERROR", "Invalid real text metrics.");
        task.check(); return MizarDeviceFragment.map("physicalEnded", true, "width", width, "ascent", ascent, "descent", descent, "fontSize", spec.fontSize, "fontFamily", "system", "coordinateSpace", "image-pixels", "source", "android-paint");
    }
    private void invokeComposition(JSONObject args, String requestId, BridgeResult.Once reply) throws JSONException {
        ComposeSpec spec;
        try { spec = composition(args); } catch (Failure error) { reply.complete(BridgeResult.failure(error.code, error.getMessage())); return; }
        if (disposed) { reply.complete(BridgeResult.failure("CANCELLED", "Runtime disposed.")); return; }
        if (!SLOT.compareAndSet(false, true)) { reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another native image task is still processing.")); return; }
        Task task = new Task(requestId, "", "composeImage", spec.format, spec.quality, spec.width, spec.height, null, null, cache, reply); task.composition = spec;
        try {
            for (ComposeLayer layer : spec.layers) if ("image".equals(layer.type) && !task.sources.containsKey(layer.fileId)) {
                File source = files.acquireTransferFile(layer.fileId);
                if (source == null) throw new Failure("INVALID_ARGUMENT", "Image file is not owned or was released."); task.sources.put(layer.fileId, source);
            }
            task.reserved = files.reserveDownload(task.resourceId, LIMIT);
            if (!task.reserved) throw new Failure("RESOURCE_EXHAUSTED", "Owned cache quota exhausted (256 MiB / 128 resources).");
        } catch (Exception error) {
            for (String sourceId : task.sources.keySet()) files.releaseTransferFile(sourceId);
            if (task.reserved) files.discardOwnedPartial(task.resourceId, task.output); SLOT.set(false);
            reply.complete(BridgeResult.failure(error instanceof Failure ? ((Failure)error).code : "MEDIA_ERROR", error.getMessage())); return;
        }
        pending = task; submit(task, spec.timeout);
    }
    private Map<String, Object> compose(Task task) throws Exception {
        task.check(); ComposeSpec spec = task.composition;
        long budget = Math.min(200L * 1024 * 1024, Runtime.getRuntime().maxMemory() / 2);
        if (4L * spec.width * spec.height + 8L * 1024 * 1024 > budget) throw new Failure("RESOURCE_EXHAUSTED", "Composition requires too much working memory.");
        Bitmap output = Bitmap.createBitmap(spec.width, spec.height, Bitmap.Config.ARGB_8888);
        try {
            Canvas canvas = new Canvas(output); canvas.drawColor("jpeg".equals(spec.format) ? Color.WHITE : Color.TRANSPARENT, PorterDuff.Mode.SRC); canvas.drawColor(spec.background);
            for (ComposeLayer layer : spec.layers) {
                task.check();
                canvas.save();
                try {
                if (layer.transform != null) { double[] m = layer.transform; Matrix affine = new Matrix(); affine.setValues(new float[]{(float)m[0], (float)m[2], (float)m[4], (float)m[1], (float)m[3], (float)m[5], 0, 0, 1}); canvas.concat(affine); }
                if ("image".equals(layer.type)) { composeImageLayer(task, canvas, output, layer, budget); continue; }
                if ("qrMatrix".equals(layer.type)) {
                    Resizer backend = OptionalResize.BACKEND;
                    if (backend == null) throw new Failure("UNSUPPORTED", "QR rasterizer unavailable.");
                    int status = backend.qr(output, layer.cells, layer.modules, (int)layer.x, (int)layer.y, (int)layer.width);
                    if (status != 0) throw new Failure(status < 0 ? "MEDIA_ERROR" : "UNSUPPORTED", "QR composition failed.");
                    continue;
                }
                Paint paint = new Paint(Paint.ANTI_ALIAS_FLAG); paint.setColor(layer.color); paint.setAlpha((int)Math.round(Color.alpha(layer.color) * layer.opacity));
                if ("rect".equals(layer.type)) canvas.drawRect((float)layer.x, (float)layer.y, (float)(layer.x + layer.width), (float)(layer.y + layer.height), paint);
                else if ("text".equals(layer.type)) {
                    canvas.clipRect((float)layer.x, (float)layer.y, (float)(layer.x + layer.width), (float)(layer.y + layer.height));
                    paint.setTypeface(Typeface.DEFAULT); paint.setTextSize((float)layer.fontSize);
                    double advance = paint.measureText(layer.text), x = layer.x + ("center".equals(layer.align) ? (layer.width - advance) / 2 : "right".equals(layer.align) ? layer.width - advance : 0);
                    canvas.drawText(layer.text, (float)x, (float)(layer.y - paint.getFontMetrics().ascent), paint);
                } else if ("pathCommands".equals(layer.type)) {
                    Path path = new Path();
                    for (ComposeCommand command : layer.commands) { task.check(); double[] c = command.coordinates;
                        if ("M".equals(command.op)) path.moveTo((float)c[0], (float)c[1]);
                        else if ("L".equals(command.op)) path.lineTo((float)c[0], (float)c[1]);
                        else if ("Q".equals(command.op)) path.quadTo((float)c[0], (float)c[1], (float)c[2], (float)c[3]);
                        else if ("C".equals(command.op)) path.cubicTo((float)c[0], (float)c[1], (float)c[2], (float)c[3], (float)c[4], (float)c[5]);
                        else path.close();
                    }
                    if (layer.fillRule != null) { path.setFillType("evenodd".equals(layer.fillRule) ? Path.FillType.EVEN_ODD : Path.FillType.WINDING); paint.setStyle(Paint.Style.FILL); }
                    else applyStroke(paint, layer);
                    canvas.drawPath(path, paint);
                }
                else {
                    double[] first = layer.points[0]; boolean dot = true;
                    Path path = new Path(); path.moveTo((float)first[0], (float)first[1]);
                    for (int index = 1; index < layer.points.length; index++) { if (index % 128 == 0) task.check(); double[] point = layer.points[index]; if (point[0] != first[0] || point[1] != first[1]) dot = false; path.lineTo((float)point[0], (float)point[1]); }
                    if (dot && layer.strokeStyle == null) canvas.drawCircle((float)first[0], (float)first[1], (float)layer.lineWidth / 2, paint);
                    else { applyStroke(paint, layer); canvas.drawPath(path, paint); }
                }
                } finally { canvas.restore(); }
            }
            return encode(task, output, spec.width, spec.height);
        } finally { output.recycle(); }
    }
    private void composeImageLayer(Task task, Canvas canvas, Bitmap output, ComposeLayer layer, long budget) throws Exception {
        File source = task.sources.get(layer.fileId); String mime = container(task, source);
        BitmapFactory.Options options = new BitmapFactory.Options(); options.inJustDecodeBounds = true; options.inScaled = false; BitmapFactory.decodeFile(source.getAbsolutePath(), options);
        int ew = options.outWidth, eh = options.outHeight; dimensions(ew, eh);
        if (!mime.equals(options.outMimeType)) throw new Failure("MEDIA_ERROR", "Image container does not match decoder.");
        int orientation = new ExifInterface(source.getAbsolutePath()).getAttributeInt(ExifInterface.TAG_ORIENTATION, 1);
        if (orientation == ExifInterface.ORIENTATION_UNDEFINED) orientation = ExifInterface.ORIENTATION_NORMAL;
        if (orientation < 1 || orientation > 8) throw new Failure("MEDIA_ERROR", "Invalid EXIF orientation.");
        int sw = orientation >= 5 ? eh : ew, sh = orientation >= 5 ? ew : eh;
        long base = 4L * task.composition.width * task.composition.height + 8L * 1024 * 1024;
        if (base + 4L * ew * eh > budget) throw new Failure("RESOURCE_EXHAUSTED", "Composition requires too much working memory.");
        options.inJustDecodeBounds = false; options.inPreferredConfig = Bitmap.Config.ARGB_8888;
        task.check(); Bitmap decoded = BitmapFactory.decodeFile(source.getAbsolutePath(), options);
        if (decoded == null) throw new Failure("MEDIA_ERROR", "Image could not decode.");
        try {
            task.check(); if (decoded.getWidth() != ew || decoded.getHeight() != eh) throw new Failure("MEDIA_ERROR", "Decoder returned unexpected image dimensions.");
            if (base + decoded.getAllocationByteCount() > budget) throw new Failure("RESOURCE_EXHAUSTED", "Decoded image exceeds the working memory budget.");
            if (tryBlit(decoded, output, orientation, null, layer, task.format)) { task.check(); return; }
            double scale = "cover".equals(layer.fit) ? Math.max(layer.width / sw, layer.height / sh) : Math.min(layer.width / sw, layer.height / sh);
            double dw = "stretch".equals(layer.fit) ? layer.width : sw * scale, dh = "stretch".equals(layer.fit) ? layer.height : sh * scale;
            double dx = layer.x + (layer.width - dw) / 2, dy = layer.y + (layer.height - dh) / 2;
            float[] values = orientationMatrix(orientation, ew, eh); float sx = (float)(dw / sw), sy = (float)(dh / sh);
            values[0] *= sx; values[1] *= sx; values[2] = values[2] * sx + (float)dx; values[3] *= sy; values[4] *= sy; values[5] = values[5] * sy + (float)dy;
            Matrix matrix = new Matrix(); matrix.setValues(values); canvas.save();
            try { canvas.clipRect((float)layer.x, (float)layer.y, (float)(layer.x + layer.width), (float)(layer.y + layer.height)); Paint imagePaint = new Paint(Paint.ANTI_ALIAS_FLAG | Paint.FILTER_BITMAP_FLAG); imagePaint.setAlpha((int)Math.round(255 * layer.opacity)); canvas.drawBitmap(decoded, matrix, imagePaint); }
            finally { canvas.restore(); }
            task.check();
        } finally { decoded.recycle(); }
    }
    private Map<String, Object> save(Task task, String mime) throws Exception {
        Context context = files.imageContext();
        if (context == null) throw new Failure("CANCELLED", "Image owner is unavailable.");
        if (Build.VERSION.SDK_INT < 29) {
            CountDownLatch authorization = new CountDownLatch(1); String[] denial = {null};
            if (!main.post(() -> {
                if (task.terminal) { authorization.countDown(); return; }
                files.requestImageSavePermission(value -> { denial[0] = value; authorization.countDown(); }, () -> !task.terminal);
            })) { denial[0] = "CANCELLED"; authorization.countDown(); }
            task.awaitCallback(authorization);
            if (denial[0] != null) throw new Failure(denial[0], "Photo-library write authorization did not complete.");
        }
        task.check(); Uri target = null; File legacy = null; boolean submitted = false;
        try {
            if (Build.VERSION.SDK_INT >= 29) {
                ContentValues values = new ContentValues(); values.put(MediaStore.Images.Media.DISPLAY_NAME, "mizar-" + UUID.randomUUID() + ("image/png".equals(mime) ? ".png" : ".jpg"));
                values.put(MediaStore.Images.Media.MIME_TYPE, mime); values.put(MediaStore.Images.Media.RELATIVE_PATH, Environment.DIRECTORY_PICTURES + "/Mizar"); values.put(MediaStore.Images.Media.IS_PENDING, 1);
                target = context.getContentResolver().insert(MediaStore.Images.Media.EXTERNAL_CONTENT_URI, values);
                if (target == null) throw new Failure("MEDIA_ERROR", "Photo-library target could not be created.");
            } else {
                File directory = new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_PICTURES), "Mizar");
                if (!directory.isDirectory() && !directory.mkdirs()) throw new IOException("Photo directory unavailable");
                legacy = File.createTempFile("mizar-", "image/png".equals(mime) ? ".png" : ".jpg", directory);
            }
            try (InputStream input = new FileInputStream(task.source); OutputStream output = target != null ? context.getContentResolver().openOutputStream(target, "w") : new FileOutputStream(legacy)) {
                if (output == null) throw new IOException("Photo target unavailable");
                byte[] buffer = new byte[65536]; long total = 0; int count;
                while ((count = input.read(buffer)) != -1) { task.check(); if (count > LIMIT - total) throw new Failure("RESOURCE_EXHAUSTED", "Input image exceeds 50 MiB."); output.write(buffer, 0, count); total += count; }
            }
            task.check();
            // Once publication starts its outcome may be irreversible, including
            // a late cancellation or an exception with an unknown OS outcome.
            submitted = true;
            if (target != null) {
                ContentValues publish = new ContentValues(); publish.put(MediaStore.Images.Media.IS_PENDING, 0);
                if (context.getContentResolver().update(target, publish, null, null) != 1) throw new Failure("MEDIA_ERROR", "Photo publication was not confirmed.");
            } else {
                CountDownLatch scanned = new CountDownLatch(1); boolean[] saved = {false};
                MediaScannerConnection.scanFile(context, new String[]{legacy.getAbsolutePath()}, new String[]{mime}, (path, uri) -> { saved[0] = uri != null; scanned.countDown(); });
                task.awaitCallback(scanned); if (!saved[0]) throw new Failure("MEDIA_ERROR", "Photo publication was not confirmed.");
            }
            task.check(); return MizarDeviceFragment.map("saved", true);
        } catch (SecurityException error) { throw new Failure("PERMISSION_DENIED", "Photo-library access was denied."); }
        finally {
            if (!submitted) { if (target != null) { try { context.getContentResolver().delete(target, null, null); } catch (RuntimeException ignored) {} } else if (legacy != null) legacy.delete(); }
        }
    }
    private static float[] orientationMatrix(int value, int width, int height) {
        switch (value) {
            case 2: return new float[]{-1, 0, width, 0, 1, 0, 0, 0, 1};
            case 3: return new float[]{-1, 0, width, 0, -1, height, 0, 0, 1};
            case 4: return new float[]{1, 0, 0, 0, -1, height, 0, 0, 1};
            case 5: return new float[]{0, 1, 0, 1, 0, 0, 0, 0, 1};
            case 6: return new float[]{0, -1, height, 1, 0, 0, 0, 0, 1};
            case 7: return new float[]{0, -1, height, -1, 0, width, 0, 0, 1};
            case 8: return new float[]{0, 1, 0, -1, 0, width, 0, 0, 1};
            default: return new float[]{1, 0, 0, 0, 1, 0, 0, 0, 1};
        }
    }
}
