package org.mizar.playground;

import android.os.Handler;
import android.os.Looper;
import bolts.Task;
import com.facebook.cache.disk.FileCache;
import com.facebook.drawee.backends.pipeline.Fresco;
import com.facebook.imagepipeline.cache.BufferedDiskCache;
import com.facebook.imagepipeline.core.DiskCachesStore;
import com.facebook.imagepipeline.core.ImagePipeline;
import com.facebook.imagepipeline.core.ImagePipelineFactory;
import org.json.JSONObject;
import org.json.JSONException;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;
import java.util.function.BooleanSupplier;

/** The exact renderer Fresco pipeline, never a directory sweep or media journal.
 * A completed SDK clear does not revoke displayed references or prevent refill.
 */
final class MizarImageCache {
    static final List<String> OPERATIONS=Arrays.asList("getImageCacheCapabilities","getImageCacheInfo","clearImageCache");
    private static final Semaphore PENDING=new Semaphore(4);
    private static final AtomicBoolean CLEARING=new AtomicBoolean();
    private static final ExecutorService IO=Executors.newFixedThreadPool(2);
    private final Handler main=new Handler(Looper.getMainLooper());
    private final BooleanSupplier active;
    private volatile boolean disposed;
    private ImagePipelineFactory factory;
    private ImagePipeline pipeline;
    MizarImageCache(BooleanSupplier active){this.active=active;}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    private static Map<String,Object> map(Object... pairs){Map<String,Object> value=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)value.put((String)pairs[i],pairs[i+1]);return value;}
    private static Map<String,Object> common(){return map("version",1,"source","android-fresco","scope","renderer-process","shared",true);}
    private void check()throws Failure{if(disposed||!active.getAsBoolean())throw new Failure("CANCELLED");if(factory!=null&&Fresco.getImagePipelineFactory()!=factory)throw new Failure("CANCELLED");}
    private boolean capture(){if(!ImagePipelineFactory.hasBeenInitialized())return false;if(factory==null){factory=Fresco.getImagePipelineFactory();pipeline=Fresco.getImagePipeline();}return true;}
    private Map<String,Object> capabilities(){boolean available=capture();Map<String,Object> value=common();value.put("memoryInfo",available);value.put("memoryClear",available);value.put("diskInfo",available);value.put("diskClear",available);value.put("reason",available?"ready":"renderer-not-initialized");return value;}
    private static void fields(JSONObject args,String... keys)throws JSONException{if(args==null||args.length()!=keys.length)throw new JSONException("Exact cache fields required");for(Iterator<String> it=args.keys();it.hasNext();)if(!Arrays.asList(keys).contains(it.next()))throw new JSONException("Unknown cache field");}
    private static List<FileCache> files(DiskCachesStore store){Set<FileCache> unique=Collections.newSetFromMap(new IdentityHashMap<FileCache,Boolean>());unique.add(store.getMainFileCache());unique.add(store.getSmallImageFileCache());unique.addAll(store.getDynamicFileCaches().values());return new ArrayList<>(unique);}
    private static List<BufferedDiskCache> buffers(DiskCachesStore store){Set<BufferedDiskCache> unique=Collections.newSetFromMap(new IdentityHashMap<BufferedDiskCache,Boolean>());unique.add(store.getMainBufferedDiskCache());unique.add(store.getSmallImageBufferedDiskCache());unique.addAll(store.getDynamicBufferedDiskCaches().values());return new ArrayList<>(unique);}
    private static long sum(long a,long b)throws Failure{if(a<0||b<0||a>9007199254740991L-b)throw new Failure("SYSTEM_ERROR");return a+b;}
    private Map<String,Object> info()throws Failure{
        long bytes=sum(factory.getBitmapMemoryCache().getSizeInBytes(),factory.getEncodedMemoryCache().getSizeInBytes()),entries=sum(factory.getBitmapMemoryCache().getCount(),factory.getEncodedMemoryCache().getCount());
        long diskBytes=0,diskEntries=0;boolean knownBytes=true,knownEntries=true;
        for(FileCache cache:files(factory.getDiskCachesStoreSupplier().get())){long size=cache.getSize(),count=cache.getCount();if(size<0)knownBytes=false;else diskBytes=sum(diskBytes,size);if(count<0)knownEntries=false;else diskEntries=sum(diskEntries,count);}
        Map<String,Object> value=common();value.put("memory",map("supported",true,"bytes",bytes,"entries",entries));value.put("disk",map("supported",true,"bytes",knownBytes?diskBytes:null,"entries",knownEntries?diskEntries:null));value.put("accounting","sdk-statistics");value.put("timestamp",System.currentTimeMillis());return value;
    }
    private Map<String,Object> clear(String target)throws Exception{
        if(!"disk".equals(target))pipeline.clearMemoryCaches();
        if(!"memory".equals(target)){
            // ImagePipeline.clearDiskCaches() is fire-and-forget. Instead retain
            // every actual BufferedDiskCache Task until its physical completion.
            List<Task<Void>> tasks=new ArrayList<>();Exception failure=null;
            for(BufferedDiskCache cache:buffers(factory.getDiskCachesStoreSupplier().get()))try{tasks.add(cache.clearAll());}catch(Exception error){failure=error;}
            for(Task<Void> task:tasks){boolean settled=false;while(!settled)try{task.waitForCompletion();settled=true;}catch(InterruptedException interrupted){/* A logical interruption cannot release a still-running SDK clear. */}if(task.isCancelled()||task.isFaulted())failure=new Failure("SYSTEM_ERROR");}
            if(failure!=null)throw failure;
        }
        Map<String,Object> value=common();value.put("target",target);value.put("completion","sdk-completed");value.put("concurrentRefillPossible",true);return value;
    }
    void invoke(String action,JSONObject args,BridgeResult.Once done){
        if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->invoke(action,args,done));return;}
        boolean slot=false,clearSlot=false;
        try{
            check();if(!handles(action))throw new Failure("UNSUPPORTED");boolean clearing="clearImageCache".equals(action);
            fields(args,clearing?new String[]{"target","acceptSharedEffect"}:new String[]{});
            final String target=clearing&&args.opt("target") instanceof String?(String)args.opt("target"):null;
            if(clearing&&(!Arrays.asList("memory","disk","all").contains(target)||!Boolean.TRUE.equals(args.opt("acceptSharedEffect"))))throw new JSONException("Explicit process-shared effect required");
            if("getImageCacheCapabilities".equals(action)){Map<String,Object> value=capabilities();check();done.complete(BridgeResult.success(value));return;}
            if(!capture())throw new Failure("NOT_INITIALIZED");check();
            if(!PENDING.tryAcquire())throw new Failure("RESOURCE_EXHAUSTED");slot=true;
            if(clearing){if(!CLEARING.compareAndSet(false,true))throw new Failure("RESOURCE_EXHAUSTED");clearSlot=true;}
            final boolean releaseClear=clearing;
            IO.execute(()->{
                Map<String,Object> value=null;Exception failure=null;
                try{check();value=clearing?clear(target):info();}catch(Exception error){failure=error;}
                finally{if(releaseClear)CLEARING.set(false);PENDING.release();}
                final Map<String,Object> actual=value;final Exception error=failure;
                main.post(()->{try{check();if(error!=null)throw error;done.complete(BridgeResult.success(actual));}catch(Exception issue){done.complete(BridgeResult.failure(code(issue),"Renderer cache work finished without a usable receipt; a clear is not rolled back."));}});
            });slot=false;clearSlot=false;
        }catch(Exception issue){if(clearSlot)CLEARING.set(false);if(slot)PENDING.release();done.complete(BridgeResult.failure(code(issue),"Renderer image-cache operation could not start."));}
    }
    private static String code(Exception issue){return issue instanceof Failure?((Failure)issue).code:issue instanceof JSONException?"INVALID_ARGUMENT":"SYSTEM_ERROR";}
    void dispose(){disposed=true;}
    private static final class Failure extends Exception{final String code;Failure(String code){this.code=code;}}
}
