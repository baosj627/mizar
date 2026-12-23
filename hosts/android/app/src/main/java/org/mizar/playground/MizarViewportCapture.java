package org.mizar.playground;

import android.graphics.Bitmap;
import android.graphics.Canvas;
import android.os.Handler;
import android.os.Looper;
import android.view.View;
import android.view.Window;
import android.view.WindowManager;
import org.json.JSONObject;
import java.io.ByteArrayOutputStream;
import java.io.OutputStream;
import java.util.Arrays;
import java.util.LinkedHashMap;
import java.util.Map;
import java.util.concurrent.ExecutorService;
import java.util.concurrent.Executors;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.Supplier;

/** Captures only the current framework subtree. No MediaProjection or full-screen fallback. */
final class MizarViewportCapture {
    static final java.util.List<String> OPERATIONS=Arrays.asList("captureViewport","cancelViewportCapture");
    static final int LIMIT=2097152;
    private static final AtomicBoolean SLOT=new AtomicBoolean();
    private static volatile Task UNKNOWN;
    interface Frame { int width();int height();double viewportWidth();double viewportHeight();void png(OutputStream output)throws Exception;boolean release(); }
    interface Source { boolean active();Frame capture()throws Exception;boolean current(Frame frame); }
    interface Files { MizarManagedFileWriter.Files writer();boolean release(String id); }
    interface Scheduler {boolean post(Runnable work);boolean delay(Runnable work,int milliseconds);void remove(Runnable work);}
    private static final class AndroidScheduler implements Scheduler {
        final Handler handler=new Handler(Looper.getMainLooper());
        public boolean post(Runnable work){return handler.post(work);}public boolean delay(Runnable work,int milliseconds){return handler.postDelayed(work,milliseconds);}public void remove(Runnable work){handler.removeCallbacks(work);}
    }
    static final class Failure extends Exception {
        final String code;final Frame partial;final boolean unknown;
        Failure(String code){this(code,null,false);}Failure(String code,Frame partial,boolean unknown){this.code=code;this.partial=partial;this.unknown=unknown;}
    }
    private static final class Bounded extends ByteArrayOutputStream {
        boolean exceeded;
        @Override public synchronized void write(byte[] bytes,int offset,int count){if(count<0||count>LIMIT-size()){exceeded=true;throw new Limit();}super.write(bytes,offset,count);}
        @Override public synchronized void write(int value){if(size()>=LIMIT){exceeded=true;throw new Limit();}super.write(value);}
    }
    private static final class Limit extends RuntimeException {}
    private static final class Task {
        final String id;final BridgeResult.Once reply;volatile boolean cancelled;Frame frame;boolean frameUnknown;String unpublished;Runnable expiry;
        Task(String id,BridgeResult.Once reply){this.id=id;this.reply=reply;}
    }
    static final class AndroidSource implements Source {
        private final Supplier<View> view;private final Supplier<Window> window;private final Supplier<Boolean> foreground;
        AndroidSource(Supplier<View> view,Supplier<Window> window,Supplier<Boolean> foreground){this.view=view;this.window=window;this.foreground=foreground;}
        public boolean active(){return Boolean.TRUE.equals(foreground.get())&&view.get()!=null;}
        public Frame capture()throws Exception{
            View root=view.get();Window owner=window.get();if(!active()||root==null||owner==null||!root.isAttachedToWindow()||!root.isShown())throw new Failure("CANCELLED");
            if((owner.getAttributes().flags&WindowManager.LayoutParams.FLAG_SECURE)!=0)throw new Failure("PERMISSION_DENIED");
            int width=root.getWidth(),height=root.getHeight();dimensions(width,height);double density=root.getResources().getDisplayMetrics().density;if(!Double.isFinite(density)||density<=0)throw new Failure("MEDIA_ERROR");
            if(4L*width*height+8L*1024*1024>Math.min(200L*1024*1024,Runtime.getRuntime().maxMemory()/2))throw new Failure("RESOURCE_EXHAUSTED");
            Bitmap pixels=Bitmap.createBitmap(width,height,Bitmap.Config.ARGB_8888);AndroidFrame frame=new AndroidFrame(root,pixels,density);try{root.draw(new Canvas(pixels));return frame;}catch(RuntimeException|OutOfMemoryError error){if(!frame.release())throw new Failure("MEDIA_ERROR",frame,true);throw error;}
        }
        public boolean current(Frame frame){if(!(frame instanceof AndroidFrame))return false;AndroidFrame snapshot=(AndroidFrame)frame;Window owner=window.get();return active()&&owner!=null&&(owner.getAttributes().flags&WindowManager.LayoutParams.FLAG_SECURE)==0&&view.get()==snapshot.root&&snapshot.root.isAttachedToWindow()&&snapshot.root.isShown()&&snapshot.root.getWidth()==snapshot.width()&&snapshot.root.getHeight()==snapshot.height();}
    }
    private static final class AndroidFrame implements Frame {
        final View root;final Bitmap pixels;final double density;final int width,height;
        AndroidFrame(View root,Bitmap pixels,double density){this.root=root;this.pixels=pixels;this.density=density;this.width=pixels.getWidth();this.height=pixels.getHeight();}
        public int width(){return width;}public int height(){return height;}public double viewportWidth(){return width/density;}public double viewportHeight(){return height/density;}
        public void png(OutputStream output)throws Exception{if(!pixels.compress(Bitmap.CompressFormat.PNG,100,output))throw new Failure("MEDIA_ERROR");}
        public boolean release(){try{pixels.recycle();return pixels.isRecycled();}catch(RuntimeException failure){try{return pixels.isRecycled();}catch(RuntimeException unknown){return false;}}}
    }
    private final Source source;private final Files files;private final Scheduler main;
    private final ExecutorService io=Executors.newSingleThreadExecutor();private Task current;private volatile boolean disposed;
    MizarViewportCapture(Source source,Files files){this(source,files,new AndroidScheduler());}
    MizarViewportCapture(Source source,Files files,Scheduler main){this.source=source;this.files=files;this.main=main;}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    static void dimensions(int width,int height)throws Failure{if(width<1||height<1)throw new Failure("MEDIA_ERROR");if(width>8192||height>8192||(long)width*height>24000000)throw new Failure("RESOURCE_EXHAUSTED");}
    private static String id(Map<String,Object> args)throws Exception{Object value=args.get("requestId");if(!(value instanceof String)||!((String)value).matches("[A-Za-z0-9_.:-]{1,128}"))throw new Failure("INVALID_ARGUMENT");return (String)value;}
    private static int timeout(Map<String,Object> args)throws Exception{Object raw=args.get("timeout");if(!(raw instanceof Number))throw new Failure("INVALID_ARGUMENT");double value=((Number)raw).doubleValue();if(!Double.isFinite(value)||value!=Math.floor(value)||value<1||value>30000)throw new Failure("INVALID_ARGUMENT");return (int)value;}
    void invoke(String action,JSONObject args,BridgeResult.Once reply){
        Map<String,Object> values=new LinkedHashMap<>();if(args!=null)for(java.util.Iterator<String> keys=args.keys();keys.hasNext();){String key=keys.next();values.put(key,args.opt(key));}invoke(action,values,reply);
    }
    void invoke(String action,Map<String,Object> args,BridgeResult.Once reply){
        try{
            if(!handles(action))throw new Failure("UNSUPPORTED");if(args==null||args.size()!=("captureViewport".equals(action)?2:1)||!args.containsKey("requestId")||"captureViewport".equals(action)&&!args.containsKey("timeout"))throw new Failure("INVALID_ARGUMENT");String request=id(args);
            if("cancelViewportCapture".equals(action)){if(current!=null&&current.id.equals(request))cancel(current,"CANCELLED");reply.complete(BridgeResult.success(null));return;}
            int deadline=timeout(args);if(disposed||!source.active())throw new Failure("CANCELLED");if(current!=null||!SLOT.compareAndSet(false,true))throw new Failure("RESOURCE_EXHAUSTED");
            Task task=new Task(request,reply);current=task;task.expiry=()->cancel(task,"TIMEOUT");
            try{task.frame=source.capture();dimensions(task.frame.width(),task.frame.height());if(!Double.isFinite(task.frame.viewportWidth())||!Double.isFinite(task.frame.viewportHeight())||task.frame.viewportWidth()<=0||task.frame.viewportHeight()<=0)throw new Failure("MEDIA_ERROR");if(!main.delay(task.expiry,deadline))throw new Failure("CANCELLED");io.execute(()->run(task));}
            catch(Exception|OutOfMemoryError failure){if(failure instanceof Failure){Failure typed=(Failure)failure;if(typed.partial!=null){task.frame=typed.partial;task.frameUnknown=typed.unknown;}}finish(task,null,failure instanceof Failure?((Failure)failure).code:failure instanceof OutOfMemoryError?"RESOURCE_EXHAUSTED":"MEDIA_ERROR",false);}
        }catch(Exception failure){reply.complete(BridgeResult.failure(failure instanceof Failure?((Failure)failure).code:"INVALID_ARGUMENT","Viewport capture could not start."));}
    }
    private void cancel(Task task,String code){task.cancelled=true;task.reply.complete(BridgeResult.failure(code,"Viewport capture ended."));}
    private void run(Task task){
        Map<String,Object> image=null;String error=null;boolean uncertain=false;Bounded encoded=new Bounded();
        try{
            if(task.cancelled||disposed)throw new Failure("CANCELLED");task.frame.png(encoded);if(encoded.size()<1)throw new Failure("MEDIA_ERROR");if(task.cancelled||disposed)throw new Failure("CANCELLED");byte[] bytes=encoded.toByteArray();
            MizarManagedFileWriter.Files base=files.writer();MizarManagedFileWriter.Files port=new MizarManagedFileWriter.Files(){public boolean active(){return !task.cancelled&&!disposed&&base.active();}public java.io.File directory(){return base.directory();}public boolean reserve(String id,long count){return base.reserve(id,count);}public boolean commit(String id,java.io.File file){return base.commit(id,file);}public void discard(String id,java.io.File file){base.discard(id,file);}public String uri(java.io.File file){return base.uri(file);}public OutputStream openExclusive(java.io.File file)throws Exception{return base.openExclusive(file);}};
            try{image=MizarManagedFileWriter.write(bytes,port);}catch(MizarManagedFileWriter.Failure failed){uncertain="MEDIA_ERROR".equals(failed.code);throw new Failure(failed.code);}
            task.unpublished=(String)image.get("id");image.put("type","image");image.put("mimeType","image/png");image.put("width",task.frame.width());image.put("height",task.frame.height());
        }catch(Limit limit){error="RESOURCE_EXHAUSTED";}catch(Failure failure){error=encoded.exceeded?"RESOURCE_EXHAUSTED":failure.code;}catch(Exception failure){error=encoded.exceeded?"RESOURCE_EXHAUSTED":"MEDIA_ERROR";}catch(OutOfMemoryError failure){error="RESOURCE_EXHAUSTED";}
        final Map<String,Object> value=image;final String failed=error;final boolean held=uncertain;
        if(!main.post(()->finish(task,value,failed,held))){UNKNOWN=task;if(value!=null)try{if(files.release((String)value.get("id")))task.unpublished=null;}catch(RuntimeException ignored){}/* Unknown UI callback/resource owner retains the physical slot and exact frame. */}
    }
    private void finish(Task task,Map<String,Object> image,String code,boolean uncertain){
        main.remove(task.expiry);boolean currentFrame=false;try{currentFrame=task.frame!=null&&source.current(task.frame);}catch(RuntimeException failure){}if(disposed||task.cancelled||!currentFrame)code=code==null?"CANCELLED":code;
        boolean released=!task.frameUnknown;try{if(released&&task.frame!=null)released=task.frame.release();}catch(RuntimeException failure){released=false;}
        if((code!=null||!released||uncertain)&&image!=null)try{boolean removed=files.release((String)image.get("id"));released&=removed;if(removed)task.unpublished=null;}catch(RuntimeException failure){released=false;}
        if(!released||uncertain){UNKNOWN=task;task.cancelled=true;task.reply.complete(BridgeResult.failure("MEDIA_ERROR","Viewport physical cleanup remains unresolved; app restart may be required."));return;}
        if(current==task)current=null;SLOT.set(false);
        if(code!=null){task.reply.complete(BridgeResult.failure(code,"Viewport capture could not complete."));return;}
        Map<String,Object> viewport=map("width",task.frame.viewportWidth(),"height",task.frame.viewportHeight());task.reply.complete(BridgeResult.success(map("image",image,"viewport",viewport,"scaleX",task.frame.width()/task.frame.viewportWidth(),"scaleY",task.frame.height()/task.frame.viewportHeight(),"source","android-view-draw","scope","framework-viewport","nativeSurfaces","not-guaranteed")));
    }
    void dispose(){disposed=true;if(current!=null)cancel(current,"CANCELLED");io.shutdown();}
    private static Map<String,Object> map(Object...pairs){Map<String,Object> value=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)value.put((String)pairs[i],pairs[i+1]);return value;}
}
