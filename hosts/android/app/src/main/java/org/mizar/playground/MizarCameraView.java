package org.mizar.playground;

import android.app.Activity;
import android.content.Context;
import android.graphics.BitmapFactory;
import android.graphics.Bitmap;
import android.media.MediaMetadataRetriever;
import android.net.Uri;
import android.os.Handler;
import android.os.Looper;
import android.util.Size;
import android.widget.FrameLayout;
import androidx.camera.core.*;
import androidx.camera.lifecycle.ProcessCameraProvider;
import androidx.camera.view.PreviewView;
import androidx.camera.video.*;
import androidx.core.content.ContextCompat;
import androidx.exifinterface.media.ExifInterface;
import androidx.lifecycle.Lifecycle;
import androidx.lifecycle.LifecycleOwner;
import androidx.lifecycle.LifecycleRegistry;
import androidx.lifecycle.Observer;
import com.google.common.util.concurrent.ListenableFuture;
import com.lynx.tasm.behavior.LynxContext;
import com.lynx.tasm.utils.ContextUtils;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

/**
 * Embedded Preview + still ImageCapture. CameraX COMPATIBLE preview and mirror metadata
 * are adapted from Mizar's MizarCameraView; request, file and lifecycle ownership
 * are Mizar's. Never auto-start, unbindAll, emit base64, or interrupt unfinished photo I/O.
 */
final class MizarCameraView extends FrameLayout {
    private static final ExecutorService PHOTO_IO = new ThreadPoolExecutor(1, 1, 0L, TimeUnit.MILLISECONDS,
            new ArrayBlockingQueue<>(2), new ThreadPoolExecutor.AbortPolicy());
    private final Handler main = new Handler(Looper.getMainLooper());
    private final PreviewView previewView;
    private final Set<String> usedSessions = new HashSet<>();
    private LynxContext scope;
    private Consumer<Map<String, Object>> events;
    private String token;
    private boolean destroyed, attached;
    private Session session;

    MizarCameraView(Context context) {
        super(context);
        previewView = new PreviewView(context);
        previewView.setImplementationMode(PreviewView.ImplementationMode.COMPATIBLE);
        previewView.setScaleType(PreviewView.ScaleType.FIT_CENTER);
        addView(previewView, new FrameLayout.LayoutParams(-1, -1));
    }
    void setScope(LynxContext value, Consumer<Map<String, Object>> sink) { scope = value; events = sink; }
    Activity host() { return ContextUtils.getActivity(getContext()); }
    void setToken(String value) {
        if (Objects.equals(token, value)) return;
        if (session != null) { invalidToken(); return; }
        if (token != null) MizarCameraRegistry.remove(scope, token, this);
        token = null;
        try {
            if (destroyed || value == null || scope == null) return;
            CameraPreviewPolicy.identifier(value);
            if (!MizarCameraRegistry.register(scope, value, this)) { invalidToken(); return; }
            token = value;
        } catch (CameraPreviewPolicy.Failure invalid) { invalidToken(); }
    }
    void invalidToken() { emit("error", null, "INVALID_ARGUMENT", "Camera token is invalid, duplicated or changed during a session."); }
    private void emit(String state, String sessionId, String code, String message) {
        Map<String, Object> detail = MizarDeviceFragment.map("state", state);
        if (sessionId != null) detail.put("sessionId", sessionId);
        if (code != null) detail.put("error", MizarDeviceFragment.map("code", code, "message", message));
        if (events != null) try { events.accept(detail); } catch (RuntimeException ignored) { /* Consumers do not own cleanup. */ }
    }
    private boolean foreground() {
        Activity activity = host();
        return attached && isShown() && !destroyed && activity instanceof MainActivity && ((MainActivity)activity).isLocationForeground();
    }
    void start(CameraPreviewPolicy.Arguments args, MizarDeviceFragment files, BridgeResult.Once done) {
        if (!foreground()) { done.complete(BridgeResult.failure("CANCELLED", "Camera view is not in the foreground.")); return; }
        if (session != null) { done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "This camera session is still active or stopping.")); return; }
        if (usedSessions.size() >= 1024 || usedSessions.contains(args.sessionId)) {
            done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Camera session identity cannot be reused.")); return;
        }
        Session next = new Session(args, files, done);
        if (!CameraResourceGate.PROCESS.acquire(next)) { done.complete(BridgeResult.failure("RESOURCE_EXHAUSTED", "Another camera or media picker is active.")); return; }
        usedSessions.add(args.sessionId); session = next;
        emit("starting", args.sessionId, null, null); main.postDelayed(next.startTimeout, args.timeout);
        CapturePermissionLease.Request request = next.permissions.begin(new BridgeResult.Once(result -> {
            if (!next.live()) return;
            Object error = result.get("error"), data = result.get("data");
            if (error instanceof Map) { next.abort(String.valueOf(((Map<?, ?>)error).get("code")), "Camera permission could not complete."); return; }
            if (!(data instanceof Map) || !"granted".equals(((Map<?, ?>)data).get("status"))) { next.abort("PERMISSION_DENIED", "Camera permission was denied."); return; }
            if (!foreground()) { next.abort("CANCELLED", "Camera view left the foreground."); return; }
            next.initialize();
        }), next::cleanup);
        files.requestCapturePermission("camera", request);
    }
    void stop(String id, BridgeResult.Once done) {
        Session value = session;
        if (!CameraPreviewPolicy.canStop(value == null ? null : value.state.sessionId, id)) {
            done.complete(BridgeResult.failure("INVALID_ARGUMENT", "Camera session identity does not match.")); return;
        }
        if (value == null) {
            done.complete(BridgeResult.success(MizarDeviceFragment.map("stopped", true))); return;
        }
        value.stopReplies.add(done); value.stop("CANCELLED", "Camera preview stopped.");
    }
    void takePhoto(CameraPreviewPolicy.Arguments args, BridgeResult.Once done) {
        Session value = session;
        if (value == null || !value.state.matches(args.sessionId)) { done.complete(BridgeResult.failure("NOT_INITIALIZED", "Camera session identity does not match.")); return; }
        value.takePhoto(args, done);
    }
    void control(MizarCameraEngine.Arguments args,MizarDeviceFragment files,BridgeResult.Once done) {
        Session value=session;
        if("getCameraControls".equals(args.action)) {
            if(args.sessionId!=null&&(value==null||!value.state.matches(args.sessionId))){reply(done,BridgeResult.failure("NOT_INITIALIZED","Camera session identity does not match."));return;}
            reply(done,BridgeResult.success(value==null?MizarDeviceFragment.map("devicePosition",null,"zoom",null,"flashModes",Collections.emptyList(),"focus",false,"recording",true,"frames",true,"faceDetection",MizarFaceDetector.available(getContext())):value.controls()));return;
        }
        if(value==null||!value.state.matches(args.sessionId)){reply(done,BridgeResult.failure("NOT_INITIALIZED","Camera session identity does not match."));return;}
        value.control(args,done);
    }
    void background() { if (session != null) session.abort("CANCELLED", "Camera view left the foreground."); }
    void destroyCamera() {
        destroyed = true;
        if (session != null) session.abort("CANCELLED", "Camera view was destroyed.");
        else if (token != null) { MizarCameraRegistry.remove(scope, token, this); token = null; }
    }
    @Override protected void onAttachedToWindow() { super.onAttachedToWindow(); attached = true; }
    @Override protected void onDetachedFromWindow() { attached = false; background(); super.onDetachedFromWindow(); }
    @Override protected void onVisibilityChanged(android.view.View changed, int visibility) {
        super.onVisibilityChanged(changed, visibility);
        if (visibility != android.view.View.VISIBLE && session != null) background();
    }

    private final class Session implements LifecycleOwner {
        final CameraPreviewState state;
        final CapturePermissionLease permissions = new CapturePermissionLease();
        final LifecycleRegistry lifecycle = new LifecycleRegistry(this);
        final CameraPreviewPolicy.Arguments args;
        final MizarDeviceFragment files;
        final BridgeResult.Once startReply;
        final List<BridgeResult.Once> stopReplies = new ArrayList<>();
        final Runnable startTimeout = () -> abort("TIMEOUT", "Camera preview timed out.");
        final CameraRequestHistory requests = new CameraRequestHistory();
        final Map<String,File> pendingPartials=new LinkedHashMap<>();
        final Observer<PreviewView.StreamState> streamObserver = this::streamChanged;
        final Observer<CameraState> cameraObserver = this::cameraChanged;
        private void streamChanged(PreviewView.StreamState value) {
            if (value == PreviewView.StreamState.STREAMING && live() && foreground() && state.previewReady()) {
                main.removeCallbacks(startTimeout); emit("previewing", state.sessionId, null, null);
                reply(startReply, BridgeResult.success(MizarDeviceFragment.map("started", true)));
                Runnable ready=previewReadyTask;previewReadyTask=null;if(ready!=null)ready.run();
            }
        }
        private void cameraChanged(CameraState value) {
            if (value == null) return;
            if (!state.live() && value.getType() == CameraState.Type.CLOSED) { state.cameraClosed(); cleanup(); }
            else if(value.getType()==CameraState.Type.CLOSED && afterCameraClosed!=null){state.cameraClosed();retirementReady();}
            else if (live() && value.getError() != null) abort("MEDIA_ERROR", "Camera device could not continue.");
        }
        ProcessCameraProvider provider;
        Preview preview;
        ImageCapture capture;
        Camera camera;
        Photo photo;
        Control control;
        VideoArtifact record;
        VideoCapture<Recorder> videoCapture;
        String position,flashMode="off";
        boolean videoMode;
        Runnable afterCameraClosed,previewReadyTask,queuedRestore;
        boolean unbound;

        Session(CameraPreviewPolicy.Arguments args, MizarDeviceFragment files, BridgeResult.Once reply) {
            this.args = args; this.files = files; startReply = reply; state = new CameraPreviewState(args.sessionId);
            position=args.devicePosition;
            lifecycle.setCurrentState(Lifecycle.State.CREATED);
        }
        @Override public Lifecycle getLifecycle() { return lifecycle; }
        boolean live() { return session == this && state.live() && CameraResourceGate.PROCESS.owns(this); }
        void initialize() {
            if (!live()) return;
            state.providerStarted();
            try {
                ListenableFuture<ProcessCameraProvider> future = ProcessCameraProvider.getInstance(getContext());
                future.addListener(() -> {
                    try {
                        if (!live() || !foreground()) { if (live()) abort("CANCELLED", "Camera view left the foreground."); return; }
                        provider = future.get();
                        bindUseCases();
                    } catch (SecurityException denied) { abort("PERMISSION_DENIED", "Camera access was denied."); }
                    catch (Exception error) { abort("SYSTEM_ERROR", "Camera initialization failed."); }
                    finally { state.providerFinished(); cleanup(); }
                }, ContextCompat.getMainExecutor(getContext()));
            } catch (RuntimeException error) { state.providerFinished(); abort("SYSTEM_ERROR", "Camera provider is unavailable."); }
        }
        private void bindUseCases() throws Exception {
                        CameraSelector selector = "front".equals(position) ? CameraSelector.DEFAULT_FRONT_CAMERA : CameraSelector.DEFAULT_BACK_CAMERA;
                        if (!provider.hasCamera(selector)) { abort("UNSUPPORTED", "Requested camera is unavailable."); return; }
                        preview = new Preview.Builder().setTargetRotation(rotation()).build();
                        preview.setSurfaceProvider(previewView.getSurfaceProvider());
                        capture = videoMode?null:new ImageCapture.Builder().setTargetResolution(new Size(1920, 1080))
                                .setTargetRotation(rotation()).setCaptureMode(ImageCapture.CAPTURE_MODE_MINIMIZE_LATENCY).setJpegQuality(90).build();
                        if(capture!=null)capture.setFlashMode("auto".equals(flashMode)?ImageCapture.FLASH_MODE_AUTO:"on".equals(flashMode)?ImageCapture.FLASH_MODE_ON:ImageCapture.FLASH_MODE_OFF);
                        previewView.getPreviewStreamState().observeForever(streamObserver);
                        lifecycle.setCurrentState(Lifecycle.State.STARTED);
                        unbound=false;
                        if(videoMode){
                            // Reuses original MizarCameraView.bindRecordingSession's Preview+VideoCapture pair.
                            Recorder recorder=new Recorder.Builder().setQualitySelector(QualitySelector.fromOrderedList(Arrays.asList(Quality.HD,Quality.SD),FallbackStrategy.lowerQualityOrHigherThan(Quality.SD))).build();
                            videoCapture=VideoCapture.withOutput(recorder);videoCapture.setTargetRotation(rotation());
                            camera=provider.bindToLifecycle(this,selector,preview,videoCapture);
                        }else{videoCapture=null;camera = provider.bindToLifecycle(this, selector, preview, capture);}
                        unbound=false;
                        state.cameraBound(); camera.getCameraInfo().getCameraState().observeForever(cameraObserver);
        }
        int rotation() { return previewView.getDisplay() == null ? 0 : previewView.getDisplay().getRotation(); }
        Map<String,Object> controls(){
            boolean active=live()&&camera!=null&&!unbound;
            ZoomState zoom=active?camera.getCameraInfo().getZoomState().getValue():null;
            List<String> modes=new ArrayList<>();if(active){modes.add("off");if(camera.getCameraInfo().hasFlashUnit()){if(!videoMode){modes.add("on");modes.add("auto");}modes.add("torch");}}
            boolean focus=false;if(active)try{focus=camera.getCameraInfo().isFocusMeteringSupported(focusAction(0.5,0.5));}catch(RuntimeException ignored){}
            return MizarDeviceFragment.map("devicePosition",active?position:null,"zoom",zoom==null?null:MizarDeviceFragment.map("min",zoom.getMinZoomRatio(),"max",zoom.getMaxZoomRatio(),"value",zoom.getZoomRatio()),"flashModes",modes,"focus",focus,"recording",true,"frames",true,"faceDetection",MizarFaceDetector.available(getContext()));
        }
        FocusMeteringAction focusAction(double x,double y){MeteringPoint point=previewView.getMeteringPointFactory().createPoint((float)(x*previewView.getWidth()),(float)(y*previewView.getHeight()));return new FocusMeteringAction.Builder(point,FocusMeteringAction.FLAG_AF|FocusMeteringAction.FLAG_AE).setAutoCancelDuration(3,TimeUnit.SECONDS).build();}
        void control(MizarCameraEngine.Arguments request,BridgeResult.Once done){
            if(!live()||!foreground()||control!=null||photo!=null||!("previewing".equals(state.phase())||"recording".equals(state.phase())||"stopCameraRecording".equals(request.action)&&record!=null)){reply(done,BridgeResult.failure("RESOURCE_EXHAUSTED","Camera is busy or not in the foreground."));return;}
            if(record!=null&&Arrays.asList("switchCameraPreview","startCameraRecording","sampleCameraFrame").contains(request.action)){reply(done,BridgeResult.failure("RESOURCE_EXHAUSTED","Take the previous recording before switching or sampling."));return;}
            if(!requests.add(request.requestId)){reply(done,BridgeResult.failure("INVALID_ARGUMENT","Recent camera request identity cannot be reused."));return;}
            Control operation=new Control(request,done);control=operation;state.workStarted();main.postDelayed(operation.expire,request.timeout);
            try{
                switch(request.action){
                    case "switchCameraPreview":
                        CameraSelector selector="front".equals(request.string("devicePosition"))?CameraSelector.DEFAULT_FRONT_CAMERA:CameraSelector.DEFAULT_BACK_CAMERA;
                        if(!provider.hasCamera(selector)){completeControl(operation,null,"UNSUPPORTED");return;}
                        if(position.equals(request.string("devicePosition"))){completeControl(operation,MizarDeviceFragment.map("applied",true),null);return;}
                        rebind(false,request.string("devicePosition"),()->completeControl(operation,MizarDeviceFragment.map("applied",true),null));break;
                    case "setCameraZoom":
                        ZoomState zoom=camera.getCameraInfo().getZoomState().getValue();double value=request.number("zoom");
                        if(zoom==null){completeControl(operation,null,"UNSUPPORTED");return;}if(value<zoom.getMinZoomRatio()||value>zoom.getMaxZoomRatio()){completeControl(operation,null,"INVALID_ARGUMENT");return;}
                        awaitControl(operation,camera.getCameraControl().setZoomRatio((float)value),()->{ZoomState read=camera.getCameraInfo().getZoomState().getValue();if(read==null)throw new IllegalStateException();return MizarDeviceFragment.map("zoom",read.getZoomRatio());});break;
                    case "setCameraFlash":
                        String mode=request.string("mode");if(!((List<?>)controls().get("flashModes")).contains(mode)){completeControl(operation,null,"UNSUPPORTED");return;}
                        flashMode=mode;if(capture!=null)capture.setFlashMode("auto".equals(mode)?ImageCapture.FLASH_MODE_AUTO:"on".equals(mode)?ImageCapture.FLASH_MODE_ON:ImageCapture.FLASH_MODE_OFF);
                        if(camera.getCameraInfo().hasFlashUnit())awaitControl(operation,camera.getCameraControl().enableTorch("torch".equals(mode)),()->MizarDeviceFragment.map("applied",true));else completeControl(operation,MizarDeviceFragment.map("applied",true),null);break;
                    case "focusCamera":
                        FocusMeteringAction action=focusAction(request.number("x"),request.number("y"));if(!camera.getCameraInfo().isFocusMeteringSupported(action)){completeControl(operation,null,"UNSUPPORTED");return;}
                        awaitControl(operation,camera.getCameraControl().startFocusAndMetering(action),()->MizarDeviceFragment.map("applied",true));break;
                    case "sampleCameraFrame":sampleFrame(operation);break;
                    case "startCameraRecording":startRecording(operation);break;
                    case "stopCameraRecording":stopRecording(operation);break;
                    default:completeControl(operation,null,"UNSUPPORTED");
                }
            }catch(OutOfMemoryError allocation){completeControl(operation,null,"RESOURCE_EXHAUSTED");}
            catch(Exception error){completeControl(operation,null,error instanceof SecurityException?"PERMISSION_DENIED":"MEDIA_ERROR");}
        }
        <T> void awaitControl(Control operation,ListenableFuture<T> future,java.util.function.Supplier<Map<String,Object>> result){
            operation.futurePending=true;future.addListener(()->{try{future.get();completeControl(operation,live()?result.get():null,live()?null:"CANCELLED");}catch(Exception error){completeControl(operation,null,live()?"MEDIA_ERROR":"CANCELLED");}},ContextCompat.getMainExecutor(getContext()));
        }
        void completeControl(Control operation,Map<String,Object> value,String code){
            if(operation.finished)return;operation.finished=true;main.removeCallbacks(operation.expire);state.workFinished();if(control==operation)control=null;
            if(operation.partialFile!=null&&!files.discardOwnedPartialSettled(operation.partialId,operation.partialFile))pendingPartials.put(operation.partialId,operation.partialFile);
            reply(operation.reply,live()&&code==null&&value!=null?BridgeResult.success(value):BridgeResult.failure(!live()?"CANCELLED":code==null?"MEDIA_ERROR":code,"Camera control did not complete."));cleanup();
            if(!pendingPartials.isEmpty()&&live())abort("MEDIA_ERROR","Partial camera output could not be removed.");
            if(live()&&control==null&&queuedRestore!=null){Runnable resume=queuedRestore;queuedRestore=null;resume.run();}
        }
        void rebind(boolean video,String nextPosition,Runnable ready){
            if(!state.beginRebind())throw new IllegalStateException("Camera is busy");
            previewReadyTask=ready;afterCameraClosed=()->{
                if(camera!=null)camera.getCameraInfo().getCameraState().removeObserver(cameraObserver);
                position=nextPosition;videoMode=video;camera=null;preview=null;capture=null;videoCapture=null;
                try{bindUseCases();}catch(Exception error){abort(error instanceof SecurityException?"PERMISSION_DENIED":"MEDIA_ERROR","Camera graph could not rebind.");}
            };
            emit("starting",state.sessionId,null,null);previewView.getPreviewStreamState().removeObserver(streamObserver);unbindOwned();retirementReady();
        }
        void retirementReady(){
            if(!unbound||afterCameraClosed==null)return;
            if(camera!=null){CameraState actual=camera.getCameraInfo().getCameraState().getValue();if(actual==null||actual.getType()!=CameraState.Type.CLOSED)return;}
            Runnable next=afterCameraClosed;afterCameraClosed=null;if(live())next.run();
        }
        void sampleFrame(Control operation)throws Exception{
            if(videoMode||previewView.getPreviewStreamState().getValue()!=PreviewView.StreamState.STREAMING){completeControl(operation,null,"RESOURCE_EXHAUSTED");return;}
            MizarCameraEngine.frameSize(previewView.getWidth(),previewView.getHeight(),operation.args.integer("maxWidth"),operation.args.integer("maxHeight"));
            Bitmap source=previewView.getBitmap();if(source==null){completeControl(operation,null,"MEDIA_ERROR");return;}
            Bitmap scaled=null;
            try{
                ResolutionInfo info=preview.getResolutionInfo();if(info==null)throw new IOException("Preview has no frame geometry");Size resolution=info.getResolution();boolean quarter=info.getRotationDegrees()==90||info.getRotationDegrees()==270;int w=quarter?resolution.getHeight():resolution.getWidth(),h=quarter?resolution.getWidth():resolution.getHeight();
                double fit=Math.min((double)source.getWidth()/w,(double)source.getHeight()/h);int cw=Math.max(1,Math.min(source.getWidth(),(int)Math.round(w*fit))),ch=Math.max(1,Math.min(source.getHeight(),(int)Math.round(h*fit)));
                Bitmap crop=Bitmap.createBitmap(source,(source.getWidth()-cw)/2,(source.getHeight()-ch)/2,cw,ch);if(crop!=source)source.recycle();source=crop;
                int[] size=MizarCameraEngine.frameSize(cw,ch,operation.args.integer("maxWidth"),operation.args.integer("maxHeight"));scaled=Bitmap.createScaledBitmap(source,size[0],size[1],true);if(scaled!=source)source.recycle();
                String id=UUID.randomUUID().toString();File file=new File(files.ownedDirectory(),"mizar-frame-"+id+".jpg");
                if(!files.reserveDownload(id,MizarCameraEngine.FRAME_LIMIT)){scaled.recycle();completeControl(operation,null,"RESOURCE_EXHAUSTED");return;}
                final Bitmap frame=scaled;operation.futurePending=true;operation.partialId=id;operation.partialFile=file;
                try{PHOTO_IO.execute(()->{String error=null;try(OutputStream output=new LimitedOutput(file,MizarCameraEngine.FRAME_LIMIT)){if(!frame.compress(Bitmap.CompressFormat.JPEG,operation.args.integer("quality"),output))throw new IOException("Frame encoding failed");}catch(OutOfMemoryError memory){error="RESOURCE_EXHAUSTED";}catch(Exception failure){error="MEDIA_ERROR";}finally{frame.recycle();}
                    final String code=error;main.post(()->{Map<String,Object> value=null;String failure=code;if(live()&&failure==null){if(!file.isFile()||file.length()<1||file.length()>MizarCameraEngine.FRAME_LIMIT)failure="RESOURCE_EXHAUSTED";else if(files.registerDownload(id,file)){operation.partialFile=null;value=MizarDeviceFragment.map("file",MizarDeviceFragment.map("id",id,"path",Uri.fromFile(file).toString(),"size",file.length(),"type","image","mimeType","image/jpeg","width",size[0],"height",size[1]));}else failure="RESOURCE_EXHAUSTED";}completeControl(operation,value,failure);});});}
                catch(RuntimeException unavailable){frame.recycle();completeControl(operation,null,"RESOURCE_EXHAUSTED");}
            }catch(Exception error){if(scaled!=null&&!scaled.isRecycled())scaled.recycle();else if(!source.isRecycled())source.recycle();throw error;}
        }
        void startRecording(Control operation){
            VideoArtifact artifact=new VideoArtifact(operation.args.integer("maxDuration"),operation);record=artifact;
            if(!files.reserveDownload(artifact.id,CameraPreviewPolicy.PHOTO_LIMIT)){record=null;completeControl(operation,null,"RESOURCE_EXHAUSTED");return;}
            CapturePermissionLease.Request permission=permissions.begin(new BridgeResult.Once(result->{
                if(!live()){completeControl(operation,null,"CANCELLED");return;}
                Object error=result.get("error"),data=result.get("data");
                if(error instanceof Map||!(data instanceof Map)||!"granted".equals(((Map<?,?>)data).get("status"))){
                    String code=error instanceof Map?String.valueOf(((Map<?,?>)error).get("code")):"PERMISSION_DENIED";
                    if(!files.discardOwnedPartialSettled(artifact.id,artifact.file)){pendingPartials.put(artifact.id,artifact.file);}record=null;completeControl(operation,null,code);return;
                }
                if(!foreground()){abort("CANCELLED","Camera left the foreground.");return;}
                try{rebind(true,position,()->beginRecording(artifact));}catch(RuntimeException failure){abort("MEDIA_ERROR","Recorder graph could not start.");}
            }),this::cleanup);
            files.requestCapturePermission("microphone",permission);
        }
        void beginRecording(VideoArtifact artifact){
            if(!live()||record!=artifact){completeControl(artifact.start,null,"CANCELLED");return;}
            if(videoCapture==null||!artifact.video.begin()){abort("MEDIA_ERROR","Recorder is not ready.");return;}
            try{
                videoCapture.setTargetRotation(rotation());
                FileOutputOptions output=new FileOutputOptions.Builder(artifact.file).setFileSizeLimit(CameraPreviewPolicy.PHOTO_LIMIT).setDurationLimitMillis(artifact.maxDuration*1000L).build();
                artifact.recording=videoCapture.getOutput().prepareRecording(getContext(),output).withAudioEnabled().start(ContextCompat.getMainExecutor(getContext()),event->{
                    if(event instanceof VideoRecordEvent.Start && record==artifact && !artifact.finalized && !artifact.started){artifact.started=true;if(live()){state.recordingStarted();emit("recording",state.sessionId,null,null);}completeControl(artifact.start,live()?MizarDeviceFragment.map("started",true):null,live()?null:"CANCELLED");}
                    if(event instanceof VideoRecordEvent.Finalize)finalizeRecording(artifact,(VideoRecordEvent.Finalize)event);
                });
            }catch(RuntimeException failure){artifact.video.startFailed();completeControl(artifact.start,null,failure instanceof SecurityException?"PERMISSION_DENIED":"MEDIA_ERROR");abort("MEDIA_ERROR","Recorder could not start.");}
        }
        void stopRecording(Control operation){
            VideoArtifact artifact=record;
            if(artifact==null){completeControl(operation,null,"INVALID_ARGUMENT");return;}
            artifact.stop=operation;
            if(artifact.ready){claimRecording(artifact);return;}
            if(artifact.recording!=null)try{artifact.recording.stop();}catch(RuntimeException error){abort("MEDIA_ERROR","Recorder could not stop.");}
        }
        void finalizeRecording(VideoArtifact artifact,VideoRecordEvent.Finalize event){
            artifact.recording=null;if(!artifact.video.beginFinalize())return;artifact.finalized=true;
            completeControl(artifact.start,null,live()?"MEDIA_ERROR":"CANCELLED");
            boolean normal=!event.hasError()||event.getError()==VideoRecordEvent.Finalize.ERROR_DURATION_LIMIT_REACHED;
            if(!live()||!normal){artifact.video.finishMetadata();if(live())abort(event.getError()==VideoRecordEvent.Finalize.ERROR_FILE_SIZE_LIMIT_REACHED||event.getError()==VideoRecordEvent.Finalize.ERROR_INSUFFICIENT_STORAGE?"RESOURCE_EXHAUSTED":"MEDIA_ERROR","Recording did not complete.");cleanup();return;}
            try{PHOTO_IO.execute(()->{
                Map<String,Object> metadata=null;String error=null;
                try{MediaMetadataRetriever reader=new MediaMetadataRetriever();try{reader.setDataSource(artifact.file.getAbsolutePath());CaptureVideoPolicy.Metadata value=CaptureVideoPolicy.metadata(artifact.file.length(),artifact.maxDuration,reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_MIMETYPE),reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_DURATION),reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_WIDTH),reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_HEIGHT),reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_HAS_AUDIO));String angle=reader.extractMetadata(MediaMetadataRetriever.METADATA_KEY_VIDEO_ROTATION);boolean quarter="90".equals(angle)||"270".equals(angle);
                    metadata=MizarDeviceFragment.map("id",artifact.id,"path",Uri.fromFile(artifact.file).toString(),"size",artifact.file.length(),"type","video","mimeType",value.mimeType,"width",quarter?value.height:value.width,"height",quarter?value.width:value.height,"duration",value.durationMs/1000d,"hasAudio",true);
                }finally{reader.release();}}catch(CaptureVideoPolicy.Failure invalid){error=invalid.code;}catch(OutOfMemoryError memory){error="RESOURCE_EXHAUSTED";}catch(Exception invalid){error="MEDIA_ERROR";}
                final Map<String,Object> value=metadata;final String code=error;main.post(()->{
                    artifact.video.finishMetadata();if(!live()){cleanup();return;}if(code!=null||value==null){abort(code==null?"MEDIA_ERROR":code,"Recording metadata could not be verified.");return;}
                    artifact.metadata=value;
                    Runnable resume=()->{try{rebind(false,position,()->{artifact.ready=true;claimRecording(artifact);});}catch(RuntimeException failure){abort("MEDIA_ERROR","Photo preview could not resume.");}};
                    if(control!=null&&control!=artifact.stop)queuedRestore=resume;else resume.run();
                });
            });}catch(RuntimeException failure){artifact.video.finishMetadata();abort("RESOURCE_EXHAUSTED","Video metadata worker is unavailable.");}
        }
        void claimRecording(VideoArtifact artifact){
            if(!artifact.ready||artifact.stop==null)return;
            if(!live()){completeControl(artifact.stop,null,"CANCELLED");cleanup();return;}
            if(!files.registerDownload(artifact.id,artifact.file)){completeControl(artifact.stop,null,"RESOURCE_EXHAUSTED");abort("MEDIA_ERROR","Recorded file owner was released.");return;}
            artifact.claimed=true;if(record==artifact)record=null;
            completeControl(artifact.stop,MizarDeviceFragment.map("file",artifact.metadata),null);
        }
        void takePhoto(CameraPreviewPolicy.Arguments request, BridgeResult.Once done) {
            if (!live() || !foreground() || control!=null || record!=null || capture == null || !"previewing".equals(state.phase())) { reply(done, BridgeResult.failure("RESOURCE_EXHAUSTED", "Camera preview is not ready for a photo.")); return; }
            if (!requests.add(request.requestId)) { reply(done, BridgeResult.failure("INVALID_ARGUMENT", "Recent photo request identity cannot be reused.")); return; }
            Photo value = new Photo(request, done);
            if (!files.reserveDownload(value.id, CameraPreviewPolicy.PHOTO_LIMIT)) { reply(done, BridgeResult.failure("RESOURCE_EXHAUSTED", "Owned cache quota exhausted (256 MiB / 128 resources).")); return; }
            if (!state.beginPhoto()) { files.discardOwnedPartial(value.id, value.file); reply(done, BridgeResult.failure("RESOURCE_EXHAUSTED", "Another photo is active.")); return; }
            photo = value; emit("capturing", state.sessionId, null, null);
            main.postDelayed(value.expire, request.timeout);
            try {
                value.output = new FilterOutputStream(new FileOutputStream(value.file)) {
                    long size;
                    @Override public synchronized void write(byte[] bytes, int offset, int count) throws IOException {
                        if (!state.live() || count > CameraPreviewPolicy.PHOTO_LIMIT - size) throw new IOException("Photo cancelled or oversized");
                        out.write(bytes, offset, count); size += count;
                    }
                    @Override public synchronized void write(int byteValue) throws IOException {
                        if (!state.live() || size >= CameraPreviewPolicy.PHOTO_LIMIT) throw new IOException("Photo cancelled or oversized");
                        out.write(byteValue); size++;
                    }
                };
                ImageCapture.Metadata metadata = new ImageCapture.Metadata(); metadata.setReversedHorizontal("front".equals(position));
                capture.setTargetRotation(rotation());
                ImageCapture.OutputFileOptions output = new ImageCapture.OutputFileOptions.Builder(value.output).setMetadata(metadata).build();
                capture.takePicture(output, ContextCompat.getMainExecutor(getContext()), new ImageCapture.OnImageSavedCallback() {
                    @Override public void onImageSaved(ImageCapture.OutputFileResults result) { photoWritten(value, true); }
                    @Override public void onError(ImageCaptureException error) { photoWritten(value, false); }
                });
            } catch (Exception error) { photoWritten(value, false); }
        }
        void photoWritten(Photo value, boolean successful) {
            if (value.callbackReceived) return;
            value.callbackReceived = true;
            if (value.output != null) try { value.output.close(); } catch (IOException ignored) { successful = false; }
            value.output = null;
            if (!successful || !live()) { finishPhoto(value, null, "MEDIA_ERROR"); return; }
            try {
                PHOTO_IO.execute(() -> {
                    Map<String, Object> metadata = null; String error = null;
                    try {
                        BitmapFactory.Options bounds = new BitmapFactory.Options(); bounds.inJustDecodeBounds = true;
                        BitmapFactory.decodeFile(value.file.getAbsolutePath(), bounds);
                        CameraPreviewPolicy.photoMetadata(value.file.length(), bounds.outMimeType, bounds.outWidth, bounds.outHeight);
                        ExifInterface exif = new ExifInterface(value.file); int orientation = exif.getAttributeInt(ExifInterface.TAG_ORIENTATION, ExifInterface.ORIENTATION_NORMAL);
                        boolean swap = orientation == ExifInterface.ORIENTATION_ROTATE_90 || orientation == ExifInterface.ORIENTATION_ROTATE_270
                                || orientation == ExifInterface.ORIENTATION_TRANSPOSE || orientation == ExifInterface.ORIENTATION_TRANSVERSE;
                        metadata = MizarDeviceFragment.map("id", value.id, "path", Uri.fromFile(value.file).toString(), "size", value.file.length(),
                                "type", "image", "mimeType", "image/jpeg", "width", swap ? bounds.outHeight : bounds.outWidth, "height", swap ? bounds.outWidth : bounds.outHeight);
                    } catch (CameraPreviewPolicy.Failure invalid) { error = invalid.code; }
                    catch (OutOfMemoryError allocation) { error = "RESOURCE_EXHAUSTED"; }
                    catch (Exception invalid) { error = "MEDIA_ERROR"; }
                    final Map<String, Object> result = metadata; final String code = error;
                    main.post(() -> finishPhoto(value, result, code));
                });
            } catch (RuntimeException error) { finishPhoto(value, null, "RESOURCE_EXHAUSTED"); }
        }
        void finishPhoto(Photo value, Map<String, Object> metadata, String code) {
            main.removeCallbacks(value.expire);
            boolean commit = live() && state.canCommitPhoto() && metadata != null && code == null;
            if (commit) commit = files.registerDownload(value.id, value.file);
            value.registered = commit; value.finished = true; state.photoFinished();
            if (commit) {
                photo = null; emit("previewing", state.sessionId, null, null);
                reply(value.reply, BridgeResult.success(MizarDeviceFragment.map("file", metadata)));
            } else {
                reply(value.reply, BridgeResult.failure(!state.live() ? "CANCELLED" : code == null ? "RESOURCE_EXHAUSTED" : code, "Photo capture did not complete."));
                if (live()) { emit("error", state.sessionId, code == null ? "MEDIA_ERROR" : code, "Photo capture did not complete."); stop("MEDIA_ERROR", "Photo capture did not complete."); }
            }
            cleanup();
        }
        void abort(String code, String message) { if (state.live()) emit("error", state.sessionId, code, message); stop(code, message); }
        void stop(String code, String message) {
            if (state.stop()) {
                main.removeCallbacks(startTimeout); emit("stopping", state.sessionId, null, null);
                reply(startReply, BridgeResult.failure(code, message));
                if (photo != null) { main.removeCallbacks(photo.expire); reply(photo.reply, BridgeResult.failure(code, message)); }
                previewReadyTask=null;afterCameraClosed=null;queuedRestore=null;
                if(control!=null){reply(control.reply,BridgeResult.failure(code,message));if(!control.futurePending)completeControl(control,null,code);}
                if(record!=null&&record.recording!=null)try{record.recording.stop();}catch(RuntimeException error){emit("error",state.sessionId,"MEDIA_ERROR","Recorder is still stopping.");}
                previewView.getPreviewStreamState().removeObserver(streamObserver);
            }
            unbindOwned(); cleanup();
        }
        void unbindOwned() {
            if (unbound) return;
            try {
                lifecycle.setCurrentState(Lifecycle.State.CREATED);
                if (provider != null) {
                    if (preview != null) provider.unbind(preview);
                    if (capture != null) provider.unbind(capture);
                    if (videoCapture != null) provider.unbind(videoCapture);
                }
                unbound = true;
                if (camera == null) state.cameraClosed();
                else if (camera.getCameraInfo().getCameraState().getValue() != null
                        && camera.getCameraInfo().getCameraState().getValue().getType() == CameraState.Type.CLOSED) state.cameraClosed();
                retirementReady();
            } catch (RuntimeException error) {
                emit("error", state.sessionId, "SYSTEM_ERROR", "Camera is still stopping.");
                // Keep the process lease; an unbind exception is not proof the camera closed.
                for (BridgeResult.Once done : new ArrayList<>(stopReplies)) reply(done, BridgeResult.failure("SYSTEM_ERROR", "Camera shutdown must be retried."));
                stopReplies.clear();
            }
        }
        void cleanup() {
            if (state.live() || !unbound || state.physicalPending() || permissions.pending() || record!=null&&record.video.pending()) return;
            for(Map.Entry<String,File> entry:new ArrayList<>(pendingPartials.entrySet()))if(files.discardOwnedPartialSettled(entry.getKey(),entry.getValue()))pendingPartials.remove(entry.getKey());
            if(!pendingPartials.isEmpty()){failCleanupReplies();return;}
            if(record!=null&&!record.claimed&&!files.discardOwnedPartialSettled(record.id,record.file)){failCleanupReplies();return;}
            boolean partial = photo != null && !photo.registered;
            if (partial && !files.discardOwnedPartialSettled(photo.id, photo.file)) {
                for (BridgeResult.Once done : new ArrayList<>(stopReplies)) reply(done, BridgeResult.failure("MEDIA_ERROR", "Partial photo cleanup must be retried."));
                stopReplies.clear(); return;
            }
            if (!state.settled(permissions.pending(), false)) return;
            if (camera != null) camera.getCameraInfo().getCameraState().removeObserver(cameraObserver);
            previewView.getPreviewStreamState().removeObserver(streamObserver);
            lifecycle.setCurrentState(Lifecycle.State.DESTROYED);
            photo = null;
            record=null;
            if (session == this) session = null;
            CameraResourceGate.PROCESS.release(this);
            emit("idle", state.sessionId, null, null);
            for (BridgeResult.Once done : new ArrayList<>(stopReplies)) reply(done, BridgeResult.success(MizarDeviceFragment.map("stopped", true)));
            stopReplies.clear();
            if (destroyed && token != null) { MizarCameraRegistry.remove(scope, token, MizarCameraView.this); token = null; }
        }
        void failCleanupReplies(){for(BridgeResult.Once done:new ArrayList<>(stopReplies))reply(done,BridgeResult.failure("MEDIA_ERROR","Partial camera cleanup must be retried."));stopReplies.clear();}
        final class Control {
            final MizarCameraEngine.Arguments args;final BridgeResult.Once reply;final Runnable expire=()->abort("TIMEOUT","Camera control timed out.");
            boolean finished,futurePending;String partialId;File partialFile;
            Control(MizarCameraEngine.Arguments args,BridgeResult.Once reply){this.args=args;this.reply=reply;}
        }
        final class VideoArtifact {
            final String id=UUID.randomUUID().toString();final File file=new File(files.ownedDirectory(),"mizar-record-"+id+".mp4");
            final int maxDuration;final Control start;final CaptureVideoState video=new CaptureVideoState();
            Control stop;Recording recording;Map<String,Object> metadata;boolean ready,claimed,started,finalized;
            VideoArtifact(int duration,Control start){maxDuration=duration;this.start=start;}
        }
        final class LimitedOutput extends FilterOutputStream {
            long size;final long limit;
            LimitedOutput(File file,long limit)throws IOException{super(new FileOutputStream(file));this.limit=limit;}
            @Override public synchronized void write(byte[] bytes,int offset,int count)throws IOException{if(!state.live()||count>limit-size)throw new IOException("Camera output cancelled or oversized");out.write(bytes,offset,count);size+=count;}
            @Override public synchronized void write(int value)throws IOException{if(!state.live()||size>=limit)throw new IOException("Camera output cancelled or oversized");out.write(value);size++;}
        }
        final class Photo {
            final String id = UUID.randomUUID().toString(); final File file;
            final BridgeResult.Once reply; final Runnable expire;
            OutputStream output; boolean callbackReceived, finished, registered;
            Photo(CameraPreviewPolicy.Arguments request, BridgeResult.Once done) {
                file = new File(files.ownedDirectory(), "mizar-camera-" + id + ".jpg"); reply = done;
                expire = () -> abort("TIMEOUT", "Photo capture timed out.");
            }
        }
    }
    private static void reply(BridgeResult.Once done, Map<String, Object> value) {
        try { done.complete(value); } catch (RuntimeException ignored) { /* Dead JS must not interrupt real resource settlement. */ }
    }
}
