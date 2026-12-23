package org.mizar.playground;

import android.app.Activity;
import android.content.Intent;
import android.net.Uri;
import android.media.MediaMetadataRetriever;
import android.os.Handler;
import android.os.Looper;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/** Request-owned capture; the process-wide slot prevents separate Lynx owners stealing a camera. */
final class MizarCaptureService {
    static final long PHOTO_LIMIT = 50L * 1024 * 1024;
    private static final ExecutorService VIDEO_IO = new ThreadPoolExecutor(1, 1, 0L, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(2), new ThreadPoolExecutor.AbortPolicy());
    private static Session active; // Accessed on the main thread only.
    private static MizarDeviceFragment albumOwner;
    private final Activity host;
    private final MizarDeviceFragment files;
    private final Handler main = new Handler(Looper.getMainLooper());
    private boolean disposed;
    MizarCaptureService(Activity host, MizarDeviceFragment files) { this.host = host; this.files = files; }
    static boolean acquireAlbum(MizarDeviceFragment owner) {
        if (!CameraResourceGate.PROCESS.acquire(owner)) return false;
        albumOwner = owner; return true;
    }
    static void releaseAlbum(MizarDeviceFragment owner) { if (albumOwner == owner) { albumOwner = null; CameraResourceGate.PROCESS.release(owner); } }

    static Session attach(String token, MizarCaptureActivity view) {
        Session value = active;
        // A recreated receiving Activity must still accept the genuine OS
        // picker return after logical cancellation; it never restarts capture.
        if (value == null || value.terminal && !value.scanState.pickerPending() || !value.token.equals(token)) return null;
        value.view = view; return value;
    }
    static String requestId(JSONObject args) throws JSONException {
        if (!args.has("requestId")) return UUID.randomUUID().toString(); // Older album-only clients.
        Object value = args.get("requestId");
        if (!(value instanceof String) || ((String)value).isEmpty() || ((String)value).length() > 256) throw new JSONException("Invalid requestId");
        return (String)value;
    }
    static long timeout(JSONObject args) throws JSONException {
        Object value = args.opt("timeout");
        if (value == null) return 120000;
        if (!(value instanceof Number) || Double.isNaN(((Number)value).doubleValue()) || Double.isInfinite(((Number)value).doubleValue()) || ((Number)value).doubleValue() != ((Number)value).longValue() || ((Number)value).longValue() < 1 || ((Number)value).longValue() > 600000) throw new JSONException("Invalid timeout");
        return ((Number)value).longValue();
    }
    void start(JSONObject args, boolean scan, BridgeResult.Once reply) throws JSONException {
        start(args, scan, false, reply);
    }
    void start(JSONObject args, boolean scan, boolean video, BridgeResult.Once reply) throws JSONException {
        String id = requestId(args); long timeout = timeout(args);
        int maxDuration = CaptureVideoPolicy.DEFAULT_DURATION; long maxVideoBytes = CaptureVideoPolicy.FILE_LIMIT;
        if (video) try { maxDuration = CaptureVideoPolicy.duration(args.opt("maxDuration"), args.has("maxDuration")); if (args.has("maxVideoBytes")) maxVideoBytes = CaptureVideoPolicy.budget(args.opt("maxVideoBytes")); }
        catch (CaptureVideoPolicy.Failure invalid) { reply.complete(BridgeResult.failure(invalid.code, invalid.getMessage())); return; }
        boolean qr = true, barcode = true, allowAlbum = false;
        if (scan) {
            Object camera = args.opt("onlyFromCamera");
            if (camera != null && !(camera instanceof Boolean)) throw new JSONException("Invalid onlyFromCamera");
            allowAlbum = !Boolean.TRUE.equals(camera);
            if (args.has("scanType")) {
                JSONArray types = args.getJSONArray("scanType"); qr = false; barcode = false;
                if (types.length() == 0) throw new JSONException("Empty scanType");
                for (int i = 0; i < types.length(); i++) {
                    String type = types.getString(i);
                    if ("qrCode".equals(type)) qr = true;
                    else if ("barCode".equals(type)) barcode = true;
                    else throw new JSONException("Unknown scan type");
                }
            }
        }
        if (disposed || host.isFinishing() || host.isDestroyed()) { reply.complete(BridgeResult.failure("CANCELLED", "Capture owner is unavailable.")); return; }
        Session session = new Session(this, id, scan, video, qr, barcode, allowAlbum, maxDuration, maxVideoBytes, reply);
        if (!CameraResourceGate.PROCESS.acquire(session)) { reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another capture or media picker is active.")); return; }
        if (!scan && !files.reserveDownload(session.resourceId, video ? maxVideoBytes : PHOTO_LIMIT)) { CameraResourceGate.PROCESS.release(session); reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Owned cache quota exhausted (256 MiB / 128 resources).")); return; }
        active = session;
        main.postDelayed(session.expire, timeout);
        requestPermission(session, "camera", () -> {
            if (session.video) requestPermission(session, "microphone", () -> launch(session));
            else launch(session);
        });
    }
    private void requestPermission(Session session, String name, Runnable granted) {
        CapturePermissionLease.Request request = session.permissions.begin(new BridgeResult.Once(result -> {
            if (!session.live()) return;
            Object error = result.get("error");
            if (error instanceof Map) { session.fail(String.valueOf(((Map<?, ?>)error).get("code")), "Capture permission request could not complete."); return; }
            Object data = result.get("data");
            if (!(data instanceof Map) || !"granted".equals(((Map<?, ?>)data).get("status"))) { session.fail("PERMISSION_DENIED", "Required capture permission was denied."); return; }
            if (host.isFinishing() || host.isDestroyed() || (host instanceof MainActivity && !((MainActivity)host).isLocationForeground())) { session.fail("CANCELLED", "Capture owner is unavailable."); return; }
            try { granted.run(); }
            catch (RuntimeException permissionError) { session.fail("SYSTEM_ERROR", "Capture permission could not complete."); }
        }), session::cleanup);
        files.requestCapturePermission(name, request, session::live);
    }
    private void launch(Session session) {
        if (!session.live()) return;
        try { host.startActivity(new Intent(host, MizarCaptureActivity.class).putExtra("mizar.capture", session.token)); }
        catch (RuntimeException launchError) { session.fail("SYSTEM_ERROR", "Camera could not open."); }
    }
    void cancel(String id) { Session value = active; if (value != null && value.owner == this && value.requestId.equals(id)) { value.fail("CANCELLED", "Capture cancelled."); value.cleanup(); } }
    void dispose() { disposed = true; Session value = active; if (value != null && value.owner == this) value.fail("CANCELLED", "Runtime disposed."); }

    static final class Session {
        final MizarCaptureService owner;
        final String requestId, token = UUID.randomUUID().toString(), resourceId = UUID.randomUUID().toString();
        final boolean scan, video, qr, barcode, allowAlbum;
        final int maxDuration; final long maxVideoBytes;
        final CaptureVideoState videoState = new CaptureVideoState();
        final CaptureScanState scanState = new CaptureScanState();
        final CapturePermissionLease permissions = new CapturePermissionLease();
        final BridgeResult.Once reply;
        final File file;
        final Runnable expire;
        volatile boolean terminal;
        boolean ioPending, registered, providerPending, cameraPending;
        MizarCaptureActivity view;
        OutputStream output;
        Session(MizarCaptureService owner, String requestId, boolean scan, boolean video, boolean qr, boolean barcode, boolean allowAlbum, int maxDuration, long maxVideoBytes, BridgeResult.Once reply) {
            this.owner = owner; this.requestId = requestId; this.scan = scan; this.video = video; this.qr = qr; this.barcode = barcode; this.allowAlbum = allowAlbum; this.maxDuration = maxDuration; this.maxVideoBytes = maxVideoBytes; this.reply = reply;
            file = scan ? null : new File(owner.files.ownedDirectory(), "mizar-camera-" + resourceId + (video ? ".mp4" : ".jpg"));
            expire = () -> fail("TIMEOUT", "Capture timed out.");
        }
        boolean live() { return !terminal && !owner.disposed && active == this; }
        OutputStream beginPhoto() throws IOException {
            if (!live() || ioPending) throw new IOException("Capture is inactive");
            ioPending = true;
            try {
                output = new FilterOutputStream(new FileOutputStream(file)) {
                    long size;
                    @Override public synchronized void write(byte[] data, int offset, int count) throws IOException {
                        if (terminal || count > PHOTO_LIMIT - size) throw new IOException("Photo cancelled or exceeds 50 MiB");
                        out.write(data, offset, count); size += count;
                    }
                    @Override public synchronized void write(int value) throws IOException {
                        if (terminal || size >= PHOTO_LIMIT) throw new IOException("Photo cancelled or exceeds 50 MiB");
                        out.write(value); size++;
                    }
                    @Override public synchronized void close() throws IOException { out.close(); }
                };
                return output;
            } catch (IOException error) { ioPending = false; throw error; }
        }
        void photoFinished(boolean success) {
            if (output != null) try { output.close(); } catch (IOException ignored) {} output = null;
            ioPending = false;
            if (!live()) { cleanup(); return; }
            if (!success || !file.isFile() || file.length() == 0 || file.length() > PHOTO_LIMIT || !owner.files.registerDownload(resourceId, file)) { fail("MEDIA_ERROR", "Photo capture failed (50 MiB limit)."); return; }
            registered = true;
            finish(BridgeResult.success(MizarDeviceFragment.map("files", Collections.singletonList(MizarDeviceFragment.map("id", resourceId, "path", Uri.fromFile(file).toString(), "type", "image", "size", file.length(), "name", file.getName(), "mimeType", "image/jpeg")))));
        }
        boolean beginVideo() { return video && live() && videoState.begin(); }
        void videoStartFailed() {
            videoState.startFailed();
            if (live()) fail("MEDIA_ERROR", "Video recording could not start.");
            cleanup();
        }
        void videoFinalized(boolean successful, boolean capacityFailure) {
            if (!videoState.beginFinalize()) return; // Ignore duplicate or stale finalization.
            if (!live() || !successful) {
                videoState.finishMetadata();
                if (live()) fail(capacityFailure ? "RESOURCE_EXHAUSTED" : "MEDIA_ERROR",
                        capacityFailure ? "Video capture exceeded its storage budget." : "Video recording failed.");
                cleanup(); return;
            }
            try {
                VIDEO_IO.execute(() -> {
                    CaptureVideoPolicy.Metadata metadata = null; String failure = null;
                    try {
                        if (!file.isFile()) throw new CaptureVideoPolicy.Failure("MEDIA_ERROR", "Recorded video is unavailable.");
                        MediaMetadataRetriever retriever = new MediaMetadataRetriever();
                        try {
                            retriever.setDataSource(file.getAbsolutePath());
                            metadata = CaptureVideoPolicy.metadata(file.length(), maxVideoBytes, maxDuration,
                                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE),
                                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION),
                                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH),
                                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT),
                                    retriever.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO));
                        } finally { retriever.release(); }
                    } catch (CaptureVideoPolicy.Failure invalid) { failure = invalid.code; }
                    catch (OutOfMemoryError allocation) { failure = "RESOURCE_EXHAUSTED"; }
                    catch (Exception invalid) { failure = "MEDIA_ERROR"; }
                    final CaptureVideoPolicy.Metadata result = metadata; final String error = failure;
                    owner.main.post(() -> completeVideo(result, error));
                });
            } catch (RuntimeException unavailable) {
                videoState.finishMetadata(); fail("RESOURCE_EXHAUSTED", "Video metadata worker is unavailable."); cleanup();
            }
        }
        private void completeVideo(CaptureVideoPolicy.Metadata metadata, String error) {
            boolean valid = live() && videoState.canRegister() && error == null && metadata != null;
            if (valid) valid = owner.files.registerDownload(resourceId, file);
            videoState.finishMetadata();
            if (!live()) { cleanup(); return; }
            if (!valid) { fail(error == null ? "RESOURCE_EXHAUSTED" : error, "Video metadata or owned storage validation failed."); return; }
            registered = true;
            finish(BridgeResult.success(MizarDeviceFragment.map("files", Collections.singletonList(MizarDeviceFragment.map(
                    "id", resourceId, "path", Uri.fromFile(file).toString(), "type", "video", "size", file.length(),
                    "name", file.getName(), "mimeType", metadata.mimeType, "width", metadata.width, "height", metadata.height,
                    "duration", metadata.durationMs / 1000d)))));
        }
        void scanned(String text, String format) {
            if (!live() || text == null || text.isEmpty()) return;
            if (text.length() > 65536) { fail("RESOURCE_EXHAUSTED", "Scanned text exceeds 65536 characters."); return; }
            finish(BridgeResult.success(MizarDeviceFragment.map("result", text, "format", format, "scanType", "qr_code".equals(format) ? "qrCode" : "barCode")));
        }
        void fail(String code, String message) { if (!terminal) finish(BridgeResult.failure(code, message)); }
        void finish(Map<String, Object> result) {
            terminal = true; videoState.cancel(); owner.main.removeCallbacks(expire);
            scanState.cancel();
            if (output != null) try { output.close(); } catch (IOException ignored) {}
            // CameraX may already be tearing down its lifecycle; close failures must not strand the reply.
            try { if (view != null) view.closeCapture(); } catch (RuntimeException ignored) {}
            try { reply.complete(result); } catch (RuntimeException ignored) {} finally { cleanup(); }
        }
        void detached(MizarCaptureActivity value) { if (view == value) view = null; if (!terminal) fail("CANCELLED", "Camera page closed."); cleanup(); }
        void cleanup() {
            // CameraX can still be finishing I/O after the page closes; never reuse its slot or reservation early.
            if (!terminal || permissions.pending() || ioPending || videoState.pending() || scanState.pending() || view != null || providerPending || cameraPending) return;
            if (!registered && !owner.files.discardOwnedPartialSettled(resourceId, file)) return;
            if (active == this) active = null;
            CameraResourceGate.PROCESS.release(this);
        }
    }
}
