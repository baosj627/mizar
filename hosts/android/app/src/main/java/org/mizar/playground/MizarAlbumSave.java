package org.mizar.playground;

import android.content.ContentValues;
import android.content.Context;
import android.media.MediaExtractor;
import android.media.MediaFormat;
import android.media.MediaScannerConnection;
import android.net.Uri;
import android.os.Build;
import android.os.Environment;
import android.os.Handler;
import android.os.Looper;
import android.provider.MediaStore;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import org.json.JSONObject;
import java.io.*;
import java.nio.ByteBuffer;
import java.nio.channels.FileChannel;
import java.util.*;
import java.util.concurrent.*;
import java.util.concurrent.atomic.AtomicBoolean;

/** Owned video only. Reuses the managed borrow and original album permission
 * service; creates own MediaStore entries without reading the user library.
 * Cancellation has its own namespace and never releases a still-native task.
 */
final class MizarAlbumSave {
    static final List<String> OPERATIONS=Arrays.asList("saveVideoToPhotosAlbum","cancelAlbumSave");
    private static final AtomicBoolean SLOT=new AtomicBoolean();
    private static volatile Task UNKNOWN;
    private static final ExecutorService WORKER=Executors.newSingleThreadExecutor(r->{Thread thread=new Thread(r,"mizar-album-save");thread.setDaemon(true);return thread;});
    interface Lease { File file(); boolean release(); }
    interface Permission { void complete(String error); }
    interface Host {
        boolean foreground(); Lease acquire(String id); File directory(); Context context();
        void permission(Permission reply);
        default void permission(Permission reply, java.util.function.BooleanSupplier ownerActive) { permission(reply); }
    }
    interface Scheduler { boolean post(Runnable work);void later(Runnable work,long delay);void remove(Runnable work);long now(); }
    interface Work { File source();long maxBytes();void check()throws Failure;void unknown(); }
    interface Saver { Map<String,Object> save(Work work)throws Exception; }
    private static final class Main implements Scheduler {
        final Handler handler=new Handler(Looper.getMainLooper());
        public boolean post(Runnable work){return handler.post(work);}public void later(Runnable work,long delay){handler.postDelayed(work,delay);}public void remove(Runnable work){handler.removeCallbacks(work);}public long now(){return android.os.SystemClock.elapsedRealtime();}
    }
    static final class Failure extends Exception { final String code;Failure(String code){super("Owned video album save did not complete.");this.code=code;} }
    private final Host host;private final Scheduler main;private final Saver saver;private boolean disposed;private Task pending;
    MizarAlbumSave(Host host){this(host,new Main());}
    MizarAlbumSave(Host host,Scheduler main){this.host=host;this.main=main;this.saver=work->save((Task)work);}
    // CPU fixture port does not replace the application's real Android saver.
    MizarAlbumSave(Host host,Scheduler main,Saver saver){this.host=host;this.main=main;this.saver=saver;}
    private static final class Task implements Work {
        final MizarAlbumSave owner;final String id;final Lease lease;final BridgeResult.Once reply;final long deadline,maximum;
        volatile boolean terminal;boolean unknown;Runnable expire;FileInputStream input;OutputStream output;boolean sourceCloseAttempted,extractorReleaseAttempted;MediaExtractor extractor;
        Task(MizarAlbumSave owner,String id,Lease lease,long timeout,long maximum,BridgeResult.Once reply){this.owner=owner;this.id=id;this.lease=lease;this.reply=reply;this.maximum=maximum;deadline=owner.main.now()+timeout;}
        public File source(){return lease.file();}public long maxBytes(){return maximum;}public void unknown(){unknown=true;}
        public void check()throws Failure{if(terminal)throw new Failure("CANCELLED");if(owner.main.now()>=deadline)throw new Failure("TIMEOUT");}
        void awaitCallback(CountDownLatch callback)throws Exception {
            // 逻辑取消之外，必须结束等待，才能真正释放源文件租约和单任务槽。
            check();
            while(!callback.await(100,TimeUnit.MILLISECONDS))check();
            check();
        }
    }
    static boolean handles(String action){return OPERATIONS.contains(action);}
    static long maximum(Object value)throws Failure{
        if(value==null)return 0;
        if(!(value instanceof Number))throw new Failure("INVALID_ARGUMENT");double number=((Number)value).doubleValue();
        if(!Double.isFinite(number)||number<0||number>9007199254740991d||number!=Math.floor(number))throw new Failure("INVALID_ARGUMENT");
        return((Number)value).longValue();
    }
    private static String id(Object value)throws Failure{if(!(value instanceof String)||((String)value).isEmpty()||((String)value).length()>256||((String)value).matches(".*[\\x00-\\x1f\\x7f].*"))throw new Failure("INVALID_ARGUMENT");return(String)value;}
    void invoke(String action,JSONObject args,BridgeResult.Once reply){
        Map<String,Object> input=new LinkedHashMap<>();if(args!=null)for(Iterator<String> keys=args.keys();keys.hasNext();){String key=keys.next();input.put(key,args.opt(key));}invoke(action,input,reply);
    }
    void invoke(String action,Map<String,Object> args,BridgeResult.Once reply){
        try{
            boolean cancel="cancelAlbumSave".equals(action);Set<String> required=new HashSet<>(cancel?Arrays.asList("requestId"):Arrays.asList("fileId","requestId","timeout"));Set<String> fields=new HashSet<>(required);if(!cancel)fields.add("maxBytes");
            if(!handles(action)||args==null||!fields.containsAll(args.keySet())||!args.keySet().containsAll(required))throw new Failure("INVALID_ARGUMENT");String request=id(args.get("requestId"));
            if(cancel){if(pending!=null&&pending.id.equals(request))cancel(pending,"CANCELLED");reply.complete(BridgeResult.success(null));return;}
            String sourceId=id(args.get("fileId"));long maximum=maximum(args.get("maxBytes"));Object raw=args.get("timeout");if(!(raw instanceof Number))throw new Failure("INVALID_ARGUMENT");double number=((Number)raw).doubleValue();if(!Double.isFinite(number)||number!=Math.floor(number)||number<1||number>600000)throw new Failure("INVALID_ARGUMENT");
            if(disposed||!host.foreground())throw new Failure("CANCELLED");if(!SLOT.compareAndSet(false,true))throw new Failure("RESOURCE_EXHAUSTED");
            Lease lease;try{lease=host.acquire(sourceId);}catch(RuntimeException error){SLOT.set(false);throw error;}if(lease==null){SLOT.set(false);throw new Failure("INVALID_ARGUMENT");}
            Task task=new Task(this,request,lease,(long)number,maximum,reply);pending=task;task.expire=()->cancel(task,"TIMEOUT");main.later(task.expire,(long)number);
            WORKER.execute(()->{Failure failure=null;Map<String,Object> result=null;try{result=saver.save(task);}catch(Failure error){failure=error;}catch(SecurityException error){failure=new Failure("PERMISSION_DENIED");}catch(Exception error){failure=new Failure("MEDIA_ERROR");}catch(OutOfMemoryError error){failure=new Failure("RESOURCE_EXHAUSTED");}
                finally{if(task.extractor!=null&&!task.extractorReleaseAttempted)try{releaseExtractor(task);}catch(Failure error){task.unknown=true;}if(task.extractor==null)closeSource(task);if(!task.unknown)try{if(!task.lease.release())task.unknown=true;}catch(RuntimeException error){task.unknown=true;}}
                Failure failed=task.unknown?new Failure("MEDIA_ERROR"):failure;Map<String,Object> saved=result;if(!main.post(()->finish(task,saved,failed))){UNKNOWN=task;/* Main-owner acknowledgement missing: preserve physical slot. */}
            });
        }catch(Failure error){reply.complete(BridgeResult.failure(error.code,error.getMessage()));}catch(RuntimeException error){reply.complete(BridgeResult.failure("MEDIA_ERROR","Owned video album save could not start."));}
    }
    private void closeSource(Task task){if(task.input==null||task.sourceCloseAttempted)return;task.sourceCloseAttempted=true;try{task.input.close();task.input=null;}catch(IOException error){task.unknown=true;/* Do not retry an ambiguously consumed fd. */}}
    private void releaseExtractor(Task task)throws Failure{if(task.extractor==null)return;if(task.extractorReleaseAttempted)throw new Failure("MEDIA_ERROR");task.extractorReleaseAttempted=true;try{task.extractor.release();task.extractor=null;}catch(RuntimeException failure){task.unknown=true;throw new Failure("MEDIA_ERROR");}}
    private void cancel(Task task,String code){if(task.terminal)return;task.terminal=true;main.remove(task.expire);try{task.reply.complete(BridgeResult.failure(code,"Owned video album save did not complete."));}catch(RuntimeException ignored){} }
    private void finish(Task task,Map<String,Object> value,Failure error){main.remove(task.expire);if(!task.terminal)try{task.check();}catch(Failure expired){error=expired;}if(task.unknown){UNKNOWN=task;}else{if(pending==task)pending=null;SLOT.set(false);}if(task.terminal)return;task.terminal=true;try{task.reply.complete(!disposed&&error==null&&value!=null?BridgeResult.success(value):BridgeResult.failure(error==null?"CANCELLED":error.code,"Owned video album save did not complete."));}catch(RuntimeException ignored){} }
    void dispose(){disposed=true;if(pending!=null)cancel(pending,"CANCELLED");}
    private static boolean same(StructStat left,StructStat right){return left.st_dev==right.st_dev&&left.st_ino==right.st_ino&&left.st_size==right.st_size&&left.st_nlink==right.st_nlink&&left.st_mode==right.st_mode;}
    private static void regular(StructStat value,long maximum)throws Failure{if(!OsConstants.S_ISREG(value.st_mode)||value.st_nlink!=1||value.st_size<=0)throw new Failure("MEDIA_ERROR");if(maximum>0&&value.st_size>maximum)throw new Failure("RESOURCE_EXHAUSTED");}
    private static ByteBuffer read(FileChannel input,long offset,int length)throws Exception{input.position(offset);ByteBuffer bytes=ByteBuffer.allocate(length);while(bytes.hasRemaining()){int count=input.read(bytes);if(count<=0)throw new Failure("MEDIA_ERROR");}bytes.flip();return bytes;}
    /** Production ISO-BMFF bounds parser, independently executable on actual files. */
    static String container(FileChannel input,long size)throws Exception{
        return container(input,size,0);
    }
    static String container(FileChannel input,long size,long maximum)throws Exception{
        if(size<=0)throw new Failure("MEDIA_ERROR");if(maximum>0&&size>maximum)throw new Failure("RESOURCE_EXHAUSTED");long offset=0;int boxes=0;String brand=null;boolean moov=false,mdat=false;
        while(offset<size){if(++boxes>65536||size-offset<8)throw new Failure("MEDIA_ERROR");ByteBuffer header=read(input,offset,8);long length=header.getInt()&0xffffffffL;int type=header.getInt(),minimum=8;if(length==1){if(size-offset<16)throw new Failure("MEDIA_ERROR");length=read(input,offset+8,8).getLong();minimum=16;}else if(length==0)length=size-offset;if(length<minimum||length>size-offset)throw new Failure("MEDIA_ERROR");
            if(type==0x66747970){if(brand!=null||length<minimum+8||length>4096)throw new Failure("MEDIA_ERROR");ByteBuffer code=read(input,offset+minimum,4);byte[] bytes=new byte[4];code.get(bytes);brand=new String(bytes,java.nio.charset.StandardCharsets.US_ASCII);if(!Arrays.asList("isom","iso2","iso3","iso4","iso5","iso6","mp41","mp42","avc1","M4V ","MSNV","qt  ").contains(brand))throw new Failure("UNSUPPORTED");}
            if(type==0x6d6f6f76)moov=length>minimum;if(type==0x6d646174)mdat=length>minimum;offset+=length;
        }if(brand==null)throw new Failure("UNSUPPORTED");if(!moov||!mdat)throw new Failure("MEDIA_ERROR");return "qt  ".equals(brand)?"mov":"mp4";
    }
    private Map<String,Object> save(Task task)throws Exception{
        task.check();File root=host.directory(),path=task.lease.file();if(root==null||path==null||!path.isAbsolute()||!root.equals(path.getParentFile()))throw new Failure("MEDIA_ERROR");StructStat parent=Os.lstat(root.getPath()),before=Os.lstat(path.getPath());if(!OsConstants.S_ISDIR(parent.st_mode))throw new Failure("MEDIA_ERROR");regular(before,task.maximum);
        task.input=new FileInputStream(Os.open(path.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0));StructStat bound=Os.fstat(task.input.getFD());regular(bound,task.maximum);if(!same(before,bound))throw new Failure("MEDIA_ERROR");String extension=container(task.input.getChannel(),bound.st_size,task.maximum);task.check();
        task.extractor=new MediaExtractor();task.extractor.setDataSource(task.input.getFD(),0,bound.st_size);boolean video=false;if((Build.VERSION.SDK_INT>=24&&task.extractor.getDrmInitData()!=null)||(task.extractor.getPsshInfo()!=null&&!task.extractor.getPsshInfo().isEmpty()))throw new Failure("UNSUPPORTED");
        for(int i=0;i<task.extractor.getTrackCount();i++){task.check();MediaFormat format=task.extractor.getTrackFormat(i);String mime=format.getString(MediaFormat.KEY_MIME);if(mime!=null&&mime.startsWith("video/")){if(!format.containsKey(MediaFormat.KEY_WIDTH)||!format.containsKey(MediaFormat.KEY_HEIGHT)||!format.containsKey(MediaFormat.KEY_DURATION)||format.getInteger(MediaFormat.KEY_WIDTH)<=0||format.getInteger(MediaFormat.KEY_HEIGHT)<=0||format.getLong(MediaFormat.KEY_DURATION)<=0)throw new Failure("MEDIA_ERROR");video=true;}}
        if(!video)throw new Failure("MEDIA_ERROR");releaseExtractor(task);task.check();Context context=host.context();if(context==null)throw new Failure("CANCELLED");
        if(Build.VERSION.SDK_INT<29){CountDownLatch authorized=new CountDownLatch(1);String[] denial={null};if(!main.post(()->host.permission(value->{denial[0]=value;authorized.countDown();},()->!disposed&&!task.terminal)))throw new Failure("CANCELLED");task.awaitCallback(authorized);if(denial[0]!=null)throw new Failure(denial[0]);}
        if(!same(before,Os.lstat(path.getPath()))||!same(bound,Os.fstat(task.input.getFD()))||!same(parent,Os.lstat(root.getPath())))throw new Failure("MEDIA_ERROR");
        Uri target=null;File legacy=null;boolean submitted=false;OutputStream output=null;boolean closeAttempted=false;
        String mime="mov".equals(extension)?"video/quicktime":"video/mp4";
        try{
            task.check();if(Build.VERSION.SDK_INT>=29){ContentValues values=new ContentValues();values.put(MediaStore.Video.Media.DISPLAY_NAME,"mizar-"+UUID.randomUUID()+"."+extension);values.put(MediaStore.Video.Media.MIME_TYPE,mime);values.put(MediaStore.Video.Media.RELATIVE_PATH,Environment.DIRECTORY_MOVIES+"/Mizar");values.put(MediaStore.Video.Media.IS_PENDING,1);target=context.getContentResolver().insert(MediaStore.Video.Media.EXTERNAL_CONTENT_URI,values);if(target==null)throw new Failure("MEDIA_ERROR");output=context.getContentResolver().openOutputStream(target,"w");}
            else{File directory=new File(Environment.getExternalStoragePublicDirectory(Environment.DIRECTORY_MOVIES),"Mizar");if(!directory.isDirectory()&&!directory.mkdirs())throw new Failure("MEDIA_ERROR");legacy=File.createTempFile("mizar-","."+extension,directory);output=new FileOutputStream(legacy);}task.output=output;if(output==null)throw new Failure("MEDIA_ERROR");
            task.input.getChannel().position(0);byte[] buffer=new byte[65536];long total=0;int count;while((count=task.input.read(buffer))!=-1){task.check();if(count>bound.st_size-total)throw new Failure("MEDIA_ERROR");output.write(buffer,0,count);total+=count;}if(total!=bound.st_size||!same(bound,Os.fstat(task.input.getFD())))throw new Failure("MEDIA_ERROR");output.flush();closeAttempted=true;output.close();output=null;task.output=null;task.check();submitted=true;
            if(target!=null){ContentValues publish=new ContentValues();publish.put(MediaStore.Video.Media.IS_PENDING,0);if(context.getContentResolver().update(target,publish,null,null)!=1)throw new Failure("MEDIA_ERROR");}
            else{CountDownLatch scanned=new CountDownLatch(1);boolean[] saved={false};MediaScannerConnection.scanFile(context,new String[]{legacy.getPath()},new String[]{mime},(value,uri)->{saved[0]=uri!=null;scanned.countDown();});task.awaitCallback(scanned);if(!saved[0])throw new Failure("MEDIA_ERROR");}task.check();Map<String,Object> result=new LinkedHashMap<>();result.put("saved",true);return result;
        }finally{
            if(output!=null&&!closeAttempted){closeAttempted=true;try{output.close();task.output=null;}catch(IOException failure){task.unknown=true;}}else if(output!=null)task.unknown=true;
            // Never remove a published/unknown user asset as a cancellation lie.
            if(!submitted&&!task.unknown){try{if(target!=null&&context.getContentResolver().delete(target,null,null)!=1)task.unknown=true;else if(legacy!=null&&legacy.exists()&&!legacy.delete())task.unknown=true;}catch(RuntimeException failure){task.unknown=true;}}
        }
    }
}
