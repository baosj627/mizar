package org.mizar.playground;

import android.content.ActivityNotFoundException;
import android.content.Intent;
import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.net.Uri;
import android.os.Bundle;
import android.os.Build;
import android.provider.MediaStore;
import android.util.Size;
import android.view.View;
import android.view.WindowManager;
import android.widget.Toast;
import androidx.appcompat.app.AppCompatActivity;
import androidx.camera.core.*;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.camera.video.FallbackStrategy;
import androidx.camera.video.FileOutputOptions;
import androidx.camera.video.Quality;
import androidx.camera.video.QualitySelector;
import androidx.camera.video.Recorder;
import androidx.camera.video.Recording;
import androidx.camera.video.VideoCapture;
import androidx.camera.video.VideoRecordEvent;
import androidx.core.content.ContextCompat;
import androidx.core.view.WindowCompat;
import androidx.core.view.WindowInsetsControllerCompat;
import com.google.common.util.concurrent.ListenableFuture;
import com.google.zxing.*;
import com.google.zxing.common.HybridBinarizer;
import java.nio.ByteBuffer;
import java.io.ByteArrayOutputStream;
import java.io.InputStream;
import java.io.IOException;
import java.util.*;
import java.util.concurrent.*;

/** Native single-shot camera UI. Uses CameraX and ZXing core, never a third-party scanner app. */
public final class MizarCaptureActivity extends AppCompatActivity {
    private static final int SCAN_ALBUM_REQUEST = 1704;
    private final ExecutorService analyzer = Executors.newSingleThreadExecutor();
    private MizarCaptureService.Session session;
    private ProcessCameraProvider provider;
    private Preview preview;
    private ImageAnalysis analysis;
    private ImageCapture capture;
    private Camera boundCamera;
    private boolean cameraReady, frontCamera;
    private Runnable afterCameraClosed;
    private final androidx.lifecycle.Observer<CameraState> cameraState = state -> {
        if (this.stopping && state != null && state.getType() == CameraState.Type.CLOSED && session != null) {
            session.cameraPending = false;
            if (boundCamera != null) {
                boundCamera.getCameraInfo().getCameraState().removeObserver(this.cameraState);
                boundCamera.getCameraInfo().getTorchState().removeObserver(this.torchState);
            }
            session.cleanup();
        } else if (state != null && state.getType() == CameraState.Type.CLOSED && afterCameraClosed != null) {
            // Retire only this page's graph, and wait for its real CLOSED before
            // opening the other lens. Cancellation never starts the queued bind.
            boundCamera.getCameraInfo().getCameraState().removeObserver(this.cameraState);
            boundCamera = null; session.cameraPending = false;
            Runnable next = afterCameraClosed; afterCameraClosed = null;
            if (!this.stopping && session.live()) next.run();
            session.cleanup();
        } else if (state != null && state.getType() == CameraState.Type.OPEN && !this.stopping && session.live()) {
            cameraReady = true;
            if (!session.scan && !session.ioPending && !session.videoState.pending()) { this.captureUi.cameraReady(); refreshCameraFlip(); }
        }
    };
    private final androidx.lifecycle.Observer<Integer> torchState = value -> {
        if (this.captureUi != null && value != null) this.captureUi.torchState(value == TorchState.ON);
    };
    private MultiFormatReader scanReader;
    private List<BarcodeFormat> scanFormats;
    private int torchGeneration;
    private VideoCapture<Recorder> videoCapture;
    private Recording recording;
    private PreviewView previewView;
    private MizarCaptureUi captureUi;
    private boolean stopping;

    @Override protected void onCreate(Bundle state) {
        super.onCreate(state);
        session = MizarCaptureService.attach(getIntent().getStringExtra("mizar.capture"), this);
        if (session == null) { finish(); return; }
        if (!session.live()) {
            // Cleanup-only receiver after recreation while an external picker
            // owns the screen. Await its real callback, never reopen the camera.
            stopping = true; View receiver = new View(this); receiver.setBackgroundColor(MizarCaptureUi.BACKGROUND);
            setContentView(receiver); return;
        }
        WindowCompat.setDecorFitsSystemWindows(getWindow(), false);
        getWindow().setStatusBarColor(MizarCaptureUi.BACKGROUND);
        getWindow().setNavigationBarColor(MizarCaptureUi.BACKGROUND);
        if (Build.VERSION.SDK_INT >= 28) {
            WindowManager.LayoutParams attributes = getWindow().getAttributes();
            attributes.layoutInDisplayCutoutMode = WindowManager.LayoutParams.LAYOUT_IN_DISPLAY_CUTOUT_MODE_SHORT_EDGES;
            getWindow().setAttributes(attributes);
        }
        WindowInsetsControllerCompat bars = new WindowInsetsControllerCompat(getWindow(), getWindow().getDecorView());
        bars.setAppearanceLightStatusBars(false); bars.setAppearanceLightNavigationBars(false);
        if (Build.VERSION.SDK_INT >= 29) getWindow().setNavigationBarContrastEnforced(false);
        previewView = new PreviewView(this); previewView.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        captureUi = new MizarCaptureUi(this, previewView, session.scan, session.video, session.maxDuration, session.allowAlbum,
                v -> session.fail("CANCELLED", "Capture cancelled."),
                v -> { if (session.video) toggleVideo(v); else takePhoto(v); },
                v -> chooseScanAlbum(), v -> toggleScanTorch(), v -> switchCaptureCamera());
        setContentView(captureUi);
        session.providerPending = true;
        final ListenableFuture<ProcessCameraProvider> future;
        try { future = ProcessCameraProvider.getInstance(this); }
        catch (RuntimeException error) { session.providerPending = false; session.fail("SYSTEM_ERROR", "Camera provider is unavailable."); return; }
        future.addListener(() -> {
            try {
                if (stopping || !session.live()) return;
                provider = future.get();
                if (!provider.hasCamera(CameraSelector.DEFAULT_BACK_CAMERA)) { session.fail("UNSUPPORTED", "No rear camera is available."); return; }
                preview = new Preview.Builder().build(); preview.setSurfaceProvider(previewView.getSurfaceProvider());
                if (session.scan) {
                    analysis = new ImageAnalysis.Builder().setTargetResolution(new Size(1280, 720)).setBackpressureStrategy(ImageAnalysis.STRATEGY_KEEP_ONLY_LATEST).build();
                    MultiFormatReader reader = new MultiFormatReader(); scanReader = reader;
                    EnumMap<DecodeHintType, Object> hints = new EnumMap<>(DecodeHintType.class);
                    List<BarcodeFormat> formats = new ArrayList<>();
                    if (session.qr) formats.add(BarcodeFormat.QR_CODE);
                    if (session.barcode) formats.addAll(Arrays.asList(BarcodeFormat.CODE_128, BarcodeFormat.CODE_39, BarcodeFormat.CODE_93, BarcodeFormat.CODABAR, BarcodeFormat.EAN_13, BarcodeFormat.EAN_8, BarcodeFormat.ITF, BarcodeFormat.UPC_A, BarcodeFormat.UPC_E));
                    scanFormats = Collections.unmodifiableList(new ArrayList<>(formats));
                    hints.put(DecodeHintType.POSSIBLE_FORMATS, formats); hints.put(DecodeHintType.TRY_HARDER, Boolean.TRUE); reader.setHints(hints);
                    analysis.setAnalyzer(analyzer, image -> decode(reader, image));
                    trackCamera(provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, analysis));
                } else if (session.video) {
                    // Migrated from the original MizarCameraView.bindRecordingSession/startRecordInternal.
                    // Keep Preview + VideoCapture only; unsupported triple-use-case combinations are not needed.
                    Recorder recorder = new Recorder.Builder().setQualitySelector(QualitySelector.fromOrderedList(
                            Arrays.asList(Quality.HD, Quality.SD), FallbackStrategy.lowerQualityOrHigherThan(Quality.SD))).build();
                    videoCapture = VideoCapture.withOutput(recorder);
                    videoCapture.setTargetRotation(getWindowManager().getDefaultDisplay().getRotation());
                    trackCamera(provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, videoCapture));
                } else {
                    capture = new ImageCapture.Builder().setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY).build();
                    trackCamera(provider.bindToLifecycle(this, CameraSelector.DEFAULT_BACK_CAMERA, preview, capture));
                }
                captureUi.cameraReady();
                refreshCameraFlip();
            } catch (Exception error) { session.fail("SYSTEM_ERROR", "Camera initialization failed."); }
            finally { session.providerPending = false; session.cleanup(); }
        }, ContextCompat.getMainExecutor(this));
    }
    private void trackCamera(Camera value) {
        boundCamera = value; cameraReady = false; session.cameraPending = true;
        value.getCameraInfo().getCameraState().observeForever(cameraState);
        if (session.scan) {
            captureUi.torchCapability(value.getCameraInfo().hasFlashUnit());
            value.getCameraInfo().getTorchState().observeForever(torchState);
        }
    }
    private void refreshCameraFlip() {
        if (session.scan) return;
        boolean available = false;
        try { available = provider != null && provider.hasCamera(frontCamera
                ? CameraSelector.DEFAULT_BACK_CAMERA : CameraSelector.DEFAULT_FRONT_CAMERA); }
        catch (Exception ignored) { /* No alternate hardware is not a capture failure. */ }
        captureUi.flipCapability(available, frontCamera, cameraReady && afterCameraClosed == null);
    }
    private void bindCaptureCamera(boolean front) {
        CameraSelector selector = front ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA;
        Camera camera = session.video ? provider.bindToLifecycle(this, selector, preview, videoCapture)
                : provider.bindToLifecycle(this, selector, preview, capture);
        frontCamera = front; trackCamera(camera); refreshCameraFlip();
    }
    private void switchCaptureCamera() {
        if (!CaptureUiLayout.canFlip(session.scan, cameraReady, stopping || !session.live(),
                afterCameraClosed != null, session.ioPending, recording != null || session.videoState.pending())
                || provider == null || boundCamera == null) return;
        final boolean previous = frontCamera, next = !previous;
        try {
            if (!provider.hasCamera(next ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA)) {
                refreshCameraFlip(); return;
            }
            cameraReady = false; captureUi.switchingCamera();
            afterCameraClosed = () -> {
                try { bindCaptureCamera(next); }
                catch (RuntimeException switchFailed) {
                    // Restore the original usable lens if the new graph is not
                    // supported (e.g. front video quality), without losing the request.
                    try {
                        unbindCaptureUseCases(); bindCaptureCamera(previous);
                        Toast.makeText(this, "暂时无法切换摄像头", Toast.LENGTH_SHORT).show();
                    } catch (RuntimeException restoreFailed) { session.fail("MEDIA_ERROR", "Camera could not switch or restore."); }
                }
            };
            unbindCaptureUseCases();
            CameraState actual = boundCamera == null ? null : boundCamera.getCameraInfo().getCameraState().getValue();
            if (actual != null && actual.getType() == CameraState.Type.CLOSED) cameraState.onChanged(actual);
        } catch (Exception failure) { session.fail("MEDIA_ERROR", "Camera could not switch."); }
    }
    private void unbindCaptureUseCases() {
        provider.unbind(preview);
        if (capture != null) provider.unbind(capture);
        if (videoCapture != null) provider.unbind(videoCapture);
    }
    private void toggleScanTorch() {
        if (stopping || session == null || !session.live() || !session.scan || session.scanState.paused()
                || boundCamera == null || !boundCamera.getCameraInfo().hasFlashUnit()) return;
        boolean enabled = Integer.valueOf(TorchState.ON).equals(boundCamera.getCameraInfo().getTorchState().getValue());
        setScanTorch(!enabled, true);
    }
    private void setScanTorch(boolean enabled, boolean notifyFailure) {
        if (session == null || !session.scan || boundCamera == null || !boundCamera.getCameraInfo().hasFlashUnit()) return;
        int version = ++torchGeneration;
        captureUi.torchPending(true);
        try {
            ListenableFuture<Void> change = boundCamera.getCameraControl().enableTorch(enabled);
            change.addListener(() -> {
                if (version != torchGeneration) return;
                try { change.get(); captureUi.torchState(enabled); }
                catch (Exception failure) { if (notifyFailure) scanMessage("手电筒暂时无法使用"); }
                finally { captureUi.torchPending(false); }
            }, ContextCompat.getMainExecutor(this));
        } catch (RuntimeException failure) {
            captureUi.torchPending(false); if (notifyFailure) scanMessage("手电筒暂时无法使用");
        }
    }
    private void pauseScanAnalysis() {
        if (analysis != null) try { analysis.clearAnalyzer(); } catch (RuntimeException ignored) {}
    }
    private void resumeScanAnalysis() {
        if (stopping || session == null || !session.live() || session.scanState.paused()) return;
        captureUi.scanBusy(false, null);
        if (analysis != null && scanReader != null) analysis.setAnalyzer(analyzer, image -> decode(scanReader, image));
    }
    private void scanMessage(String message) {
        if (!stopping && session != null && session.live()) Toast.makeText(this, message, Toast.LENGTH_SHORT).show();
    }
    private void chooseScanAlbum() {
        if (stopping || session == null || !session.live() || !session.scan || !session.allowAlbum
                || analysis == null || !session.scanState.beginPicker()) return;
        pauseScanAnalysis(); captureUi.scanBusy(true, "选择一张图片识别"); setScanTorch(false, false);
        Intent picker = Build.VERSION.SDK_INT >= 33 ? new Intent(MediaStore.ACTION_PICK_IMAGES)
                : new Intent(Intent.ACTION_OPEN_DOCUMENT).addCategory(Intent.CATEGORY_OPENABLE);
        picker.setType("image/*").addFlags(Intent.FLAG_GRANT_READ_URI_PERMISSION);
        // Only the user-selected image. No broad media permission or persistable access.
        try { startActivityForResult(picker, SCAN_ALBUM_REQUEST); }
        catch (ActivityNotFoundException unavailable) {
            session.scanState.pickerReturned(); resumeScanAnalysis(); scanMessage("暂时无法打开相册");
        } catch (RuntimeException unavailable) {
            session.scanState.pickerReturned(); resumeScanAnalysis(); scanMessage("暂时无法打开相册");
        }
    }
    @Override protected void onActivityResult(int requestCode, int resultCode, Intent data) {
        super.onActivityResult(requestCode, resultCode, data);
        if (requestCode != SCAN_ALBUM_REQUEST || session == null || !session.scanState.pickerReturned()) return;
        if (stopping || !session.live()) { finish(); session.cleanup(); return; }
        if (resultCode != RESULT_OK || data == null || data.getData() == null) {
            resumeScanAnalysis(); scanMessage("未选择图片"); return;
        }
        Uri image = data.getData();
        if (!"content".equals(image.getScheme()) || image.getAuthority() == null
                || data.getClipData() != null && data.getClipData().getItemCount() > 1) {
            resumeScanAnalysis(); scanMessage("无法读取这张图片"); return;
        }
        if (!session.scanState.beginDecode()) { session.cleanup(); return; }
        captureUi.scanBusy(true, "正在识别图片…");
        try { analyzer.execute(() -> decodeScanAlbum(image)); }
        catch (RuntimeException unavailable) {
            session.scanState.decoderFinished(); resumeScanAnalysis(); scanMessage("图片识别暂时不可用"); session.cleanup();
        }
    }
    private byte[] readScanAlbum(Uri image) throws IOException {
        try (InputStream input = getContentResolver().openInputStream(image);
                ByteArrayOutputStream output = new ByteArrayOutputStream()) {
            if (input == null) throw new IOException("Selected image is unavailable.");
            byte[] bytes = new byte[65536]; int count, size = 0;
            while ((count = input.read(bytes)) != -1) {
                if (!session.live()) throw new IOException("Capture cancelled.");
                if (count > CaptureScanAlbumPolicy.ENCODED_LIMIT - size) throw new IllegalArgumentException("Selected image exceeds 16 MiB.");
                output.write(bytes, 0, count); size += count;
            }
            if (size == 0) throw new IOException("Selected image is empty.");
            return output.toByteArray();
        }
    }
    private void decodeScanAlbum(Uri image) {
        Result code = null; String message = "未识别到二维码或条码"; Bitmap bitmap = null;
        try {
            if (!session.live()) return;
            byte[] encoded = readScanAlbum(image);
            BitmapFactory.Options bounds = new BitmapFactory.Options(); bounds.inJustDecodeBounds = true; bounds.inScaled = false;
            BitmapFactory.decodeByteArray(encoded, 0, encoded.length, bounds);
            BitmapFactory.Options options = new BitmapFactory.Options(); options.inScaled = false;
            options.inPreferredConfig = Bitmap.Config.ARGB_8888; options.inSampleSize = CaptureScanAlbumPolicy.sample(bounds.outWidth, bounds.outHeight);
            int width = (bounds.outWidth + options.inSampleSize - 1) / options.inSampleSize;
            int height = (bounds.outHeight + options.inSampleSize - 1) / options.inSampleSize;
            CaptureScanAlbumPolicy.pixels(width, height, width * height * 4, encoded.length, Runtime.getRuntime().maxMemory());
            if (!session.live()) return;
            bitmap = BitmapFactory.decodeByteArray(encoded, 0, encoded.length, options);
            if (bitmap == null) throw new IOException("Selected image could not decode.");
            width = bitmap.getWidth(); height = bitmap.getHeight();
            CaptureScanAlbumPolicy.pixels(width, height, bitmap.getAllocationByteCount(), encoded.length, Runtime.getRuntime().maxMemory());
            int[] pixels = new int[width * height]; bitmap.getPixels(pixels, 0, width, 0, 0, width, height);
            bitmap.recycle(); bitmap = null;
            if (!session.live()) return;
            try { code = MizarBarcodeDecoder.decode(width, height, pixels, scanFormats); }
            catch (NotFoundException missing) {
                // Also handles portrait one-dimensional codes / EXIF quarter turns.
                int[] rotated = CaptureScanAlbumPolicy.rotate90(width, height, pixels);
                if (!session.live()) return;
                code = MizarBarcodeDecoder.decode(height, width, rotated, scanFormats);
            }
            if (!scanFormats.contains(code.getBarcodeFormat()) || code.getText() == null || code.getText().isEmpty() || code.getText().length() > 65536) code = null;
        } catch (NotFoundException missing) { /* No valid code leaves the camera scanner open. */ }
        catch (OutOfMemoryError | IllegalArgumentException budget) { message = "图片过大，请选择较小的图片"; }
        catch (Exception unreadable) { message = "无法读取这张图片"; }
        finally {
            if (bitmap != null) bitmap.recycle();
            final Result result = code; final String hint = message;
            runOnUiThread(() -> {
                // Actual stream / bitmap / decoding work has ended, even after timeout/dispose.
                session.scanState.decoderFinished();
                if (session.live() && !stopping) {
                    if (result != null) session.scanned(result.getText(), result.getBarcodeFormat().name().toLowerCase(Locale.ROOT));
                    else { resumeScanAnalysis(); scanMessage(hint); }
                }
                session.cleanup();
            });
        }
    }
    private void takePhoto(View button) {
        if (capture == null || stopping || !session.live() || session.ioPending || !cameraReady || afterCameraClosed != null) return;
        button.setEnabled(false);
        captureUi.processing();
        try {
            capture.setTargetRotation(previewView.getDisplay().getRotation());
            ImageCapture.OutputFileOptions options = new ImageCapture.OutputFileOptions.Builder(session.beginPhoto()).build();
            capture.takePicture(options, ContextCompat.getMainExecutor(this), new ImageCapture.OnImageSavedCallback() {
                @Override public void onImageSaved(ImageCapture.OutputFileResults result) { session.photoFinished(true); }
                @Override public void onError(ImageCaptureException error) { session.photoFinished(false); }
            });
        } catch (Exception error) { session.photoFinished(false); }
    }
    private void toggleVideo(View button) {
        if (videoCapture == null || stopping || !session.live() || !cameraReady || afterCameraClosed != null) return;
        if (recording != null) {
            button.setEnabled(false); captureUi.processing();
            try { recording.stop(); }
            catch (RuntimeException error) { session.fail("MEDIA_ERROR", "Video recording could not stop."); }
            return;
        }
        if (!session.beginVideo()) return;
        captureUi.preparing();
        try {
            videoCapture.setTargetRotation(getWindowManager().getDefaultDisplay().getRotation());
            FileOutputOptions output = new FileOutputOptions.Builder(session.file)
                    .setFileSizeLimit(session.maxVideoBytes).setDurationLimitMillis(session.maxDuration * 1000L).build();
            recording = videoCapture.getOutput().prepareRecording(this, output).withAudioEnabled()
                    .start(ContextCompat.getMainExecutor(this), event -> {
                        if (event instanceof VideoRecordEvent.Start && !stopping && session.live()) captureUi.recordingStarted();
                        if (event instanceof VideoRecordEvent.Status && !stopping && session.live()) captureUi.updateRecordingTime(event.getRecordingStats().getRecordedDurationNanos());
                        if (!(event instanceof VideoRecordEvent.Finalize)) return;
                        recording = null; button.setEnabled(false); captureUi.processing();
                        VideoRecordEvent.Finalize finalized = (VideoRecordEvent.Finalize)event;
                        // A duration limit is normal bounded completion. Size/disk limits never yield partial success.
                        boolean capacity = finalized.getError() == VideoRecordEvent.Finalize.ERROR_FILE_SIZE_LIMIT_REACHED
                                || finalized.getError() == VideoRecordEvent.Finalize.ERROR_INSUFFICIENT_STORAGE;
                        session.videoFinalized(!finalized.hasError()
                                || finalized.getError() == VideoRecordEvent.Finalize.ERROR_DURATION_LIMIT_REACHED, capacity);
                    });
        } catch (RuntimeException error) { session.videoStartFailed(); }
    }
    private void decode(MultiFormatReader reader, ImageProxy image) {
        int generation = session.scanState.generation();
        try {
            if (!session.live() || !session.scanState.acceptsFrame(generation)) return;
            int width = image.getWidth(), height = image.getHeight();
            if (width <= 0 || height <= 0 || (long)width * height > 4000000) return;
            ImageProxy.PlaneProxy plane = image.getPlanes()[0]; ByteBuffer source = plane.getBuffer();
            int base = source.position(), row = plane.getRowStride(), pixel = plane.getPixelStride();
            byte[] data = new byte[width * height];
            for (int y = 0; y < height; y++) for (int x = 0; x < width; x++) data[y * width + x] = source.get(base + y * row + x * pixel);
            int rotation = image.getImageInfo().getRotationDegrees();
            if (rotation == 90 || rotation == 270) {
                byte[] rotated = new byte[data.length];
                for (int y = 0; y < height; y++) for (int x = 0; x < width; x++) {
                    int index = rotation == 90 ? x * height + height - 1 - y : (width - 1 - x) * height + y;
                    rotated[index] = data[y * width + x];
                }
                data = rotated; int old = width; width = height; height = old;
            } else if (rotation == 180) {
                for (int left = 0, right = data.length - 1; left < right; left++, right--) { byte value = data[left]; data[left] = data[right]; data[right] = value; }
            }
            Result result = reader.decodeWithState(new BinaryBitmap(new HybridBinarizer(new PlanarYUVLuminanceSource(data, width, height, 0, 0, width, height, false))));
            String format = result.getBarcodeFormat().name().toLowerCase(Locale.ROOT);
            runOnUiThread(() -> { if (!stopping && session.scanState.acceptsFrame(generation)) session.scanned(result.getText(), format); });
        } catch (NotFoundException ignored) { /* A frame without a code is not an error. */ }
        catch (RuntimeException ignored) { /* Invalid/in-flight frames never complete the request. */ }
        finally { reader.reset(); image.close(); }
    }
    void closeCapture() {
        if (stopping) { if (session == null || !session.scanState.pickerPending()) finish(); return; } stopping = true;
        cameraReady = false; afterCameraClosed = null;
        setScanTorch(false, false);
        // Request stop, but Session retains its slot/reservation until actual Finalize and metadata cleanup.
        if (recording != null) try { recording.stop(); } catch (RuntimeException ignored) {}
        if (analysis != null) try { analysis.clearAnalyzer(); } catch (RuntimeException ignored) {}
        if (provider != null) {
            if (preview != null) try { provider.unbind(preview); } catch (RuntimeException ignored) {}
            if (analysis != null) try { provider.unbind(analysis); } catch (RuntimeException ignored) {}
            if (capture != null) try { provider.unbind(capture); } catch (RuntimeException ignored) {}
            if (videoCapture != null) try { provider.unbind(videoCapture); } catch (RuntimeException ignored) {}
        }
        if (boundCamera != null && boundCamera.getCameraInfo().getCameraState().getValue() != null)
            cameraState.onChanged(boundCamera.getCameraInfo().getCameraState().getValue());
        // An external system picker cannot be force-closed. Keep this receiving
        // activity and process lease until its genuine result, then finish.
        if (session == null || !session.scanState.pickerPending()) finish();
    }
    @Override public void onBackPressed() { if (session != null) session.fail("CANCELLED", "Capture cancelled."); else super.onBackPressed(); }
    @Override public void onConfigurationChanged(android.content.res.Configuration configuration) {
        super.onConfigurationChanged(configuration);
        int rotation = getWindowManager().getDefaultDisplay().getRotation();
        if (preview != null) preview.setTargetRotation(rotation);
        if (analysis != null) analysis.setTargetRotation(rotation);
        if (capture != null) capture.setTargetRotation(rotation);
        if (videoCapture != null) videoCapture.setTargetRotation(rotation);
    }
    @Override protected void onStop() {
        super.onStop(); setScanTorch(false, false);
        if (session != null && !stopping && !session.scanState.pickerPending()) session.fail("CANCELLED", "Camera page left the foreground.");
    }
    @Override protected void onDestroy() {
        closeCapture(); analyzer.shutdown(); if (session != null) session.detached(this); super.onDestroy();
    }
}
