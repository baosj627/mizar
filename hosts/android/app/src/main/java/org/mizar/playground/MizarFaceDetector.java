package org.mizar.playground;

import android.content.Context;
import android.graphics.*;
import android.os.*;
import androidx.exifinterface.media.ExifInterface;
import com.google.mediapipe.framework.image.BitmapImageBuilder;
import com.google.mediapipe.framework.image.MPImage;
import com.google.mediapipe.tasks.core.BaseOptions;
import com.google.mediapipe.tasks.vision.core.RunningMode;
import com.google.mediapipe.tasks.vision.facedetector.FaceDetector;
import com.google.mediapipe.tasks.components.containers.Detection;
import com.google.mediapipe.tasks.components.containers.NormalizedKeypoint;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/** Actual bundled BlazeFace/MediaPipe geometry; no identity, matching, liveness or uploads. */
final class MizarFaceDetector {
    static final List<String> OPERATIONS=Arrays.asList("detectFaces","cancelFaceDetection");
    private static final ExecutorService WORKER=new ThreadPoolExecutor(1,1,0L,TimeUnit.MILLISECONDS,new ArrayBlockingQueue<>(1),new ThreadPoolExecutor.AbortPolicy());
    private final Context context; private final MizarDeviceFragment files; private final Handler main=new Handler(Looper.getMainLooper());
    private volatile boolean disposed; private Job current;
    MizarFaceDetector(Context context,MizarDeviceFragment files) { this.context=context.getApplicationContext();this.files=files; }
    static boolean handles(String action) { return OPERATIONS.contains(action); }
    static boolean available(Context context) {
        if(Build.VERSION.SDK_INT<24)return false; // MediaPipe 0.10.32's actual minSdk; do not load its SDK on API 23.
        try (InputStream input=context.getAssets().open("mizar-face/blaze_face_short_range.tflite")) { return input.read()!=-1; }
        catch (IOException error) { return false; }
    }
    void invoke(String action,String json,BridgeResult.Once done) {
        try {
            if (json==null || json.length()>4096 || !StorageMigration.validJson(json)) throw new JSONException("Invalid JSON");
            JSONObject object=new JSONObject(json);Map<String,Object> map=new LinkedHashMap<>();Iterator<String> keys=object.keys();while(keys.hasNext()){String key=keys.next();map.put(key,object.opt(key));}
            FaceDetectionPolicy.Arguments args=FaceDetectionPolicy.arguments(action,map);
            if ("cancelFaceDetection".equals(action)) { if(current!=null && current.args.requestId.equals(args.requestId)) current.cancel("CANCELLED");safe(done,BridgeResult.success(null));return; }
            if(disposed) {safe(done,BridgeResult.failure("CANCELLED","Face runtime was disposed."));return;}
            if(!available(context)) {safe(done,BridgeResult.failure("UNSUPPORTED","Bundled face model is unavailable."));return;}
            File file=files.acquireTransferFile(args.fileId);
            if(file==null) {safe(done,BridgeResult.failure("INVALID_ARGUMENT","Face input is not owned by this runtime."));return;}
            Job job=new Job(args,file,done);
            if(!FaceDetectionLease.PROCESS.acquire(job)) {files.releaseTransferFile(args.fileId);safe(done,BridgeResult.failure("RESOURCE_EXHAUSTED","Face backend is processing or quarantined."));return;}
            current=job;main.postDelayed(job.expire,args.timeout);
            try {WORKER.execute(job);} catch(RuntimeException error) {main.removeCallbacks(job.expire);current=null;files.releaseTransferFile(args.fileId);FaceDetectionLease.PROCESS.finish(job,true);safe(done,BridgeResult.failure("RESOURCE_EXHAUSTED","Face worker is unavailable."));}
        } catch(CameraPreviewPolicy.Failure error) {safe(done,BridgeResult.failure(error.code,error.getMessage()));}
        catch(JSONException error) {safe(done,BridgeResult.failure("INVALID_ARGUMENT","Invalid face arguments."));}
    }
    void dispose() {disposed=true;if(current!=null)current.cancel("CANCELLED");}
    private final class Job implements Runnable {
        final FaceDetectionPolicy.Arguments args;final File file;final BridgeResult.Once done;final Runnable expire=()->cancel("TIMEOUT");
        volatile boolean terminal;Object sdk;Bitmap bitmap;FileInputStream input;
        Job(FaceDetectionPolicy.Arguments args,File file,BridgeResult.Once done){this.args=args;this.file=file;this.done=done;}
        void cancel(String code){terminal=true;main.removeCallbacks(expire);safe(done,BridgeResult.failure(code,"Face detection ended."));}
        void check() throws CameraPreviewPolicy.Failure {if(terminal || disposed)throw new CameraPreviewPolicy.Failure("CANCELLED","Face detection ended.");}
        @Override public void run() {
            Map<String,Object> result=null;String failure=null;boolean released=true;
            try {
                check();input=new FileInputStream(file);long bytes=input.getChannel().size();
                BitmapFactory.Options bounds=new BitmapFactory.Options();bounds.inJustDecodeBounds=true;BitmapFactory.decodeFileDescriptor(input.getFD(),null,bounds);
                FaceDetectionPolicy.source(bytes,bounds.outWidth,bounds.outHeight);input.getChannel().position(0);
                ExifInterface exif=new ExifInterface(input.getFD());int orientation=exif.getAttributeInt(ExifInterface.TAG_ORIENTATION,ExifInterface.ORIENTATION_NORMAL);input.getChannel().position(0);
                BitmapFactory.Options decode=new BitmapFactory.Options();decode.inSampleSize=FaceDetectionPolicy.sample(bounds.outWidth,bounds.outHeight);decode.inPreferredConfig=Bitmap.Config.ARGB_8888;
                bitmap=BitmapFactory.decodeFileDescriptor(input.getFD(),null,decode);if(bitmap==null)throw new CameraPreviewPolicy.Failure("MEDIA_ERROR","Face input is not a decodable image.");
                Matrix matrix=orientation(orientation);Bitmap transformed=Bitmap.createBitmap(bitmap,0,0,bitmap.getWidth(),bitmap.getHeight(),matrix,true);
                if(transformed!=bitmap){bitmap.recycle();bitmap=transformed;}
                if(bitmap.getWidth()>640 || bitmap.getHeight()>640){Bitmap scaled=Bitmap.createScaledBitmap(bitmap,Math.max(1,(int)Math.floor(bitmap.getWidth()*Math.min(640d/bitmap.getWidth(),640d/bitmap.getHeight()))),Math.max(1,(int)Math.floor(bitmap.getHeight()*Math.min(640d/bitmap.getWidth(),640d/bitmap.getHeight()))),true);bitmap.recycle();bitmap=scaled;}
                check();if(Build.VERSION.SDK_INT<24)throw new CameraPreviewPolicy.Failure("UNSUPPORTED","Face SDK requires Android API 24 or newer.");
                SdkEngine engine=new SdkEngine();sdk=engine;engine.open(context,bitmap);List<Map<String,Object>> faces=engine.detect(bitmap,args.maxFaces);check();
                boolean swap=orientation>=5&&orientation<=8;
                result=MizarDeviceFragment.map("faces",faces,"image",MizarDeviceFragment.map("width",swap?bounds.outHeight:bounds.outWidth,"height",swap?bounds.outWidth:bounds.outHeight),"coordinateSpace","image-normalized","backend","mediapipe-blazeface");
            } catch(CameraPreviewPolicy.Failure error){failure=error.code;}
            catch(OutOfMemoryError memory){failure="RESOURCE_EXHAUSTED";}
            catch(LinkageError sdk){failure="UNSUPPORTED";}
            catch(Exception error){failure="MEDIA_ERROR";}
            finally {
                if(sdk!=null)released=((SdkEngine)sdk).close();
                try{if(input!=null)input.close();}catch(IOException error){released=false;}
                if(released&&bitmap!=null)bitmap.recycle();
                final boolean cleanup=released;final Map<String,Object> value=result;final String code=released?failure:"MEDIA_ERROR";
                main.post(()->{main.removeCallbacks(expire);if(cleanup){files.releaseTransferFile(args.fileId);FaceDetectionLease.PROCESS.finish(this,true);if(current==this)current=null;}if(!terminal&&!disposed){terminal=true;safe(done,code==null&&value!=null?BridgeResult.success(value):BridgeResult.failure(code==null?"MEDIA_ERROR":code,cleanup?"Local face geometry detection failed.":"Face resources require an app restart."));}});
            }
        }
    }
    /** Kept in a lazy inner class: API 23 preview/photo/capability reads never resolve MediaPipe types. */
    private static final class SdkEngine {
        private FaceDetector detector;private MPImage image;
        void open(Context context,Bitmap bitmap){
            detector=FaceDetector.createFromOptions(context,FaceDetector.FaceDetectorOptions.builder().setBaseOptions(BaseOptions.builder().setModelAssetPath("mizar-face/blaze_face_short_range.tflite").build()).setRunningMode(RunningMode.IMAGE).build());
            image=new BitmapImageBuilder(bitmap).build();
        }
        List<Map<String,Object>> detect(Bitmap bitmap,int maxFaces)throws CameraPreviewPolicy.Failure{
            List<Map<String,Object>> faces=new ArrayList<>();
            for(Detection detection:detector.detect(image).detections()){
                if(faces.size()>=maxFaces)break;RectF rect=detection.boundingBox();Map<String,Object> box=FaceDetectionPolicy.box(rect.left,rect.top,rect.right,rect.bottom,bitmap.getWidth(),bitmap.getHeight());if(box==null)continue;
                Map<String,Object> face=MizarDeviceFragment.map("box",box);List<Map<String,Object>> points=new ArrayList<>();
                if(detection.keypoints().isPresent())for(NormalizedKeypoint point:detection.keypoints().get())points.add(MizarDeviceFragment.map("x",FaceDetectionPolicy.unit(point.x()),"y",FaceDetectionPolicy.unit(point.y())));
                if(!points.isEmpty())face.put("points",points);if(!detection.categories().isEmpty()){float score=detection.categories().get(0).score();if(Float.isFinite(score)&&score>=0&&score<=1)face.put("confidence",score);}faces.add(face);
            }return faces;
        }
        boolean close(){boolean released=true;try{if(detector!=null)detector.close();}catch(RuntimeException error){released=false;}try{if(image!=null)image.close();}catch(RuntimeException error){released=false;}return released;}
    }
    private static Matrix orientation(int orientation){Matrix matrix=new Matrix();switch(orientation){case 2:matrix.setScale(-1,1);break;case 3:matrix.setRotate(180);break;case 4:matrix.setRotate(180);matrix.postScale(-1,1);break;case 5:matrix.setRotate(90);matrix.postScale(-1,1);break;case 6:matrix.setRotate(90);break;case 7:matrix.setRotate(-90);matrix.postScale(-1,1);break;case 8:matrix.setRotate(-90);break;default:break;}return matrix;}
    private static void safe(BridgeResult.Once done,Map<String,Object> value){try{done.complete(value);}catch(RuntimeException ignored){}}
}
