package org.mizar.playground;

import android.graphics.Bitmap;
import android.graphics.BitmapFactory;
import android.graphics.ColorSpace;
import android.os.*;
import android.system.*;
import android.util.Base64;
import androidx.exifinterface.media.ExifInterface;
import org.json.*;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;

/** Real owned-file Bitmap pixels. Does not draw to a View, fetch URLs, upload,
 * save to Photos or allocate another file owner/journal.
 */
final class MizarImagePixels {
    interface Filter { boolean filter(byte[] pixels, int kind, double amount); }
    private static Class<? extends Filter> filterClass() {
        try {
            // Inspect the compiled source set without loading a native library on startup.
            return Class.forName("org.mizar.playground.MizarRustImage", false,
                    MizarImagePixels.class.getClassLoader()).asSubclass(Filter.class);
        } catch (ClassNotFoundException | ClassCastException | SecurityException | LinkageError absent) {
            return null;
        }
    }
    private static final Class<? extends Filter> FILTER = filterClass();
    static final List<String> OPERATIONS = new ArrayList<>(Arrays.asList("getImagePixelCapabilities","readImagePixels","writeImagePixels","cancelImagePixels"));
    static { if (FILTER != null) OPERATIONS.add("filterImagePixels"); }
    static final class Lease {final String token;final File file;Lease(String token,File file){this.token=token;this.file=file;}}
    interface Files {boolean active();Lease acquire(String id);boolean release(String token);File directory();boolean reserve(String id,long maximum);boolean commit(String id,File file);boolean discard(String id,File file);String uri(File file);}
    private static final Object LOCK=new Object();private static Job physical;
    private final Files files;private final Handler main=new Handler(Looper.getMainLooper());private final ExecutorService worker=Executors.newSingleThreadExecutor();private volatile boolean disposed;
    private static final class Job {
        final MizarImagePixels owner;final Files files;final String requestId,action;final BridgeResult.Once reply;
        Lease lease;StructStat identity,outputIdentity;long deadline;File output;String outputId;boolean reserved,unknown,finished;volatile boolean cancelled;
        int filterKind;
        double amount;
        InputStream inputUnknown;OutputStream outputUnknown;FileDescriptor inputDescriptor,outputDescriptor;Bitmap retainedBitmap;byte[] encoded,rgba;int[] colors;int width,height,stride;int[] rect;Runnable expiry;
        Job(MizarImagePixels owner,String requestId,String action,BridgeResult.Once reply){this.owner=owner;this.files=owner.files;this.requestId=requestId;this.action=action;this.reply=reply;}
    }
    private static final class Failure extends Exception{final String code;Failure(String code){super("Owned native pixel I/O or cleanup did not complete.");this.code=code;}}
    MizarImagePixels(Files files){this.files=files;}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    private static Map<String,Object> map(Object... pairs){Map<String,Object> value=new LinkedHashMap<>();for(int i=0;i<pairs.length;i+=2)value.put((String)pairs[i],pairs[i+1]);return value;}
    private static void reply(BridgeResult.Once done,Map<String,Object> value){try{done.complete(value);}catch(RuntimeException ignored){}}
    private static void fields(JSONObject args,String... keys)throws JSONException{for(Iterator<String> it=args.keys();it.hasNext();)if(!Arrays.asList(keys).contains(it.next()))throw new JSONException("Unknown pixel field.");}
    private static int integer(JSONObject args,String key,int fallback,int low,int high)throws JSONException{Object value=args.opt(key);if(value==null)return fallback;if(!(value instanceof Number)||((Number)value).doubleValue()!=((Number)value).longValue()||((Number)value).longValue()<low||((Number)value).longValue()>high)throw new JSONException("Invalid pixel integer.");return ((Number)value).intValue();}
    private static String identifier(JSONObject args,String key)throws JSONException{Object value=args.opt(key);if(!(value instanceof String)||!((String)value).matches("[A-Za-z0-9_.:-]{1,256}"))throw new JSONException("Owned pixel id required.");return (String)value;}
    private void check(Job job)throws Failure{if(job!=null&&job.deadline>0&&SystemClock.elapsedRealtime()>=job.deadline)throw new Failure("TIMEOUT");if(disposed||!files.active()||job!=null&&job.cancelled)throw new Failure("CANCELLED");}
    private static boolean same(StructStat a,StructStat b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size;}
    private void retryKnown(){Job job;synchronized(LOCK){job=physical;}if(job==null||job.owner!=this||!job.finished||job.unknown)return;
        if(!releaseLease(job))return;if(!discard(job))return;synchronized(LOCK){if(physical==job)physical=null;}
    }
    void invoke(String action,JSONObject args,BridgeResult.Once done){if(Looper.myLooper()!=Looper.getMainLooper()){main.post(()->invoke(action,args,done));return;}Job job=null;
        try{
            if("cancelImagePixels".equals(action)){fields(args,"requestId");String id=identifier(args,"requestId");synchronized(LOCK){if(physical!=null&&physical.owner==this&&physical.requestId.equals(id))physical.cancelled=true;}reply(done,BridgeResult.success(map("requested",true)));return;}
            check(null);
            if("getImagePixelCapabilities".equals(action)){if(args.length()!=0)throw new JSONException("Pixel metadata takes no options.");reply(done,BridgeResult.success(map("available",true,"read",true,"write",true,"supportedFormats",Arrays.asList("png","jpeg"),"maxBytes",2097152,"maxEncodedBytes",4194304,"maxSourcePixels",524288,"maxEdge",4096,"maxWorkingBytes",16777216,"pixelFormat","rgba8","alphaMode","straight","colorSpace","srgb","origin","top-left","source","android-bitmap")));return;}
            boolean write = "writeImagePixels".equals(action);
            boolean filter = "filterImagePixels".equals(action) && FILTER != null;
            if (filter) fields(args,"fileId","requestId","width","height","filter","amount","timeout");
            else if (write) fields(args,"fileId","requestId","width","height","rowStride","pixelFormat","alphaMode","colorSpace","origin","timeout");
            else if ("readImagePixels".equals(action)) fields(args,"fileId","requestId","rect","timeout");
            else throw new Failure("UNSUPPORTED");
            String requestId=identifier(args,"requestId"),fileId=identifier(args,"fileId");int timeout=integer(args,"timeout",30000,1,120000);retryKnown();
            synchronized(LOCK){if(physical!=null)throw new Failure("RESOURCE_EXHAUSTED");job=new Job(this,requestId,action,done);job.deadline=SystemClock.elapsedRealtime()+timeout;physical=job;}
            job.lease=files.acquire(fileId);if(job.lease==null)throw new Failure("INVALID_ARGUMENT");job.identity=Os.lstat(job.lease.file.getPath());
            if(!OsConstants.S_ISREG(job.identity.st_mode)||job.identity.st_nlink!=1||job.identity.st_size<1||job.identity.st_size>(write?2097152:4194304))throw new Failure(job.identity.st_size>(write?2097152:4194304)?"RESOURCE_EXHAUSTED":"MEDIA_ERROR");
            if(write){job.width=integer(args,"width",0,1,4096);job.height=integer(args,"height",0,1,4096);MizarPixelFormat.dimensions(job.width,job.height);job.stride=integer(args,"rowStride",0,job.width*4,2097152);if(job.stride%4!=0||(long)job.stride*job.height>2097152||job.identity.st_size!=(long)job.stride*job.height||!"rgba8".equals(args.opt("pixelFormat"))||!"straight".equals(args.opt("alphaMode"))||!"srgb".equals(args.opt("colorSpace"))||!"top-left".equals(args.opt("origin")))throw new JSONException("Canonical owned RGBA bytes required.");}
            else if(args.has("rect")){JSONObject rect=args.getJSONObject("rect");fields(rect,"x","y","width","height");if(rect.length()!=4)throw new JSONException("Full integer pixel rectangle required.");job.rect=new int[]{integer(rect,"x",0,0,4095),integer(rect,"y",0,0,4095),integer(rect,"width",0,1,4096),integer(rect,"height",0,1,4096)};MizarPixelFormat.dimensions(job.rect[2],job.rect[3]);}
            if (filter) {
                if (!args.has("width") || !args.has("height")) throw new JSONException("Expected pixel dimensions required.");
                job.width = integer(args, "width", 0, 1, 4096);
                job.height = integer(args, "height", 0, 1, 4096);
                MizarPixelFormat.dimensions(job.width, job.height);
                job.stride = job.width * 4;
                job.filterKind = Arrays.asList("grayscale","invert","sepia","brightness","contrast").indexOf(args.opt("filter")) + 1;
                if (job.filterKind == 0) throw new Failure("UNSUPPORTED");
                if (job.filterKind >= 4) {
                    if (!(args.opt("amount") instanceof Number)) throw new JSONException("Filter amount required.");
                    job.amount = args.getDouble("amount");
                    if (!(job.amount >= -1 && job.amount <= 1)) throw new JSONException("Invalid filter amount.");
                } else if (args.has("amount")) throw new JSONException("This filter takes no amount.");
            }
            final Job work=job;job.expiry=()->work.cancelled=true;main.postDelayed(job.expiry,timeout);
            worker.execute(()->run(work,write));
        }catch(Exception error){if(job!=null)finish(job,null,error);else reply(done,BridgeResult.failure(error instanceof JSONException?"INVALID_ARGUMENT":error instanceof Failure?((Failure)error).code:"MEDIA_ERROR","Owned pixel work could not start."));}
    }
    private byte[] readOwned(Job job)throws Exception{
        check(job);FileDescriptor fd=Os.open(job.lease.file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);job.inputDescriptor=fd;InputStream input;try{input=new FileInputStream(fd);}catch(RuntimeException|OutOfMemoryError unknown){job.unknown=true;throw unknown;}byte[] bytes=null;
        try{StructStat opened=Os.fstat(fd);if(!same(opened,job.identity)||!OsConstants.S_ISREG(opened.st_mode)||opened.st_nlink!=1)throw new Failure("MEDIA_ERROR");bytes=new byte[(int)opened.st_size];int offset=0;while(offset<bytes.length){check(job);int count=input.read(bytes,offset,Math.min(65536,bytes.length-offset));if(count<=0)throw new Failure("MEDIA_ERROR");offset+=count;}if(input.read()!=-1||!same(Os.fstat(fd),opened))throw new Failure("MEDIA_ERROR");return bytes;
        }catch(Exception failed){if(bytes!=null)Arrays.fill(bytes,(byte)0);throw failed;
        }finally{try{input.close();job.inputDescriptor=null;}catch(Exception close){job.unknown=true;job.inputUnknown=input;if(bytes!=null)Arrays.fill(bytes,(byte)0);throw close;}}
    }
    private void run(Job job,boolean write){Map<String,Object> result=null;Exception failure=null;
        try{check(job);if(write){job.rgba=readOwned(job);result=write(job);}else{job.encoded=readOwned(job);result=read(job);}check(job);}
        catch(OutOfMemoryError oom){failure=new Failure("RESOURCE_EXHAUSTED");}catch(Exception error){failure=error;}
        finally{if(!job.unknown&&job.retainedBitmap!=null){Bitmap bitmap=job.retainedBitmap;job.retainedBitmap=null;try{bitmap.recycle();}catch(RuntimeException unknown){job.retainedBitmap=bitmap;job.unknown=true;failure=new Failure("MEDIA_ERROR");}}if(!job.unknown){if(job.encoded!=null){Arrays.fill(job.encoded,(byte)0);job.encoded=null;}if(job.colors!=null){Arrays.fill(job.colors,0);job.colors=null;}if(job.rgba!=null){Arrays.fill(job.rgba,(byte)0);job.rgba=null;}}}
        final Map<String,Object> actual=result;final Exception failed=failure;main.post(()->finish(job,actual,failed));
    }
    private Map<String,Object> read(Job job)throws Exception{
        String mime=MizarPixelFormat.container(job.encoded);BitmapFactory.Options options=new BitmapFactory.Options();options.inJustDecodeBounds=true;options.inScaled=false;BitmapFactory.decodeByteArray(job.encoded,0,job.encoded.length,options);
        int width=options.outWidth,height=options.outHeight;MizarPixelFormat.dimensions(width,height);if(!mime.equals(options.outMimeType))throw new Failure("MEDIA_ERROR");int orientation=new ExifInterface(new ByteArrayInputStream(job.encoded)).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);
        // ExifInterface reports UNDEFINED for normal PNGs without EXIF. Only
        // this defined absence value is identity; malformed orientations remain
        // rejected by the original 1..8 policy below.
        if(orientation==ExifInterface.ORIENTATION_UNDEFINED)orientation=ExifInterface.ORIENTATION_NORMAL;
        int ow=MizarPixelFormat.orientedWidth(width,height,orientation),oh=MizarPixelFormat.orientedHeight(width,height,orientation);
        if (job.filterKind != 0 && (ow != job.width || oh != job.height)) throw new Failure("MEDIA_ERROR");
        int[] area=job.rect==null?new int[]{0,0,ow,oh}:job.rect;if(area[0]>ow-area[2]||area[1]>oh-area[3])throw new Failure("INVALID_ARGUMENT");
        options.inJustDecodeBounds=false;options.inPreferredConfig=Bitmap.Config.ARGB_8888;options.inPremultiplied=false;if(Build.VERSION.SDK_INT>=26)options.inPreferredColorSpace=ColorSpace.get(ColorSpace.Named.SRGB);
        check(job);job.retainedBitmap=BitmapFactory.decodeByteArray(job.encoded,0,job.encoded.length,options);if(job.retainedBitmap==null||job.retainedBitmap.getWidth()!=width||job.retainedBitmap.getHeight()!=height||job.retainedBitmap.getAllocationByteCount()>2097152)throw new Failure("RESOURCE_EXHAUSTED");
        check(job);job.colors=new int[width];job.rgba=new byte[area[2]*area[3]*4];for(int row=0;row<height;row++){check(job);job.retainedBitmap.getPixels(job.colors,0,width,0,row,width,1);MizarPixelFormat.rgbaRow(job.colors,row,width,height,orientation,area,job.rgba);}check(job);
        // Release decoder/source/row allocations before allocating Base64's
        // bounded temporary bytes and UTF-16 receipt string.
        Bitmap decoded=job.retainedBitmap;job.retainedBitmap=null;try{decoded.recycle();}catch(RuntimeException unknown){job.retainedBitmap=decoded;job.unknown=true;throw new Failure("MEDIA_ERROR");}
        Arrays.fill(job.encoded,(byte)0);job.encoded=null;Arrays.fill(job.colors,0);job.colors=null;
        if (job.filterKind != 0) {
            check(job);
            try {
                if (!FILTER.getDeclaredConstructor().newInstance().filter(job.rgba, job.filterKind, job.amount))
                    throw new Failure("MEDIA_ERROR");
            } catch (ReflectiveOperationException | SecurityException | LinkageError unavailable) {
                throw new Failure("UNSUPPORTED");
            }
            return write(job);
        }
        return map("data",Base64.encodeToString(job.rgba,Base64.NO_WRAP),"encoding","base64","size",job.rgba.length,"width",area[2],"height",area[3],"rowStride",area[2]*4,"pixelFormat","rgba8","alphaMode","straight","colorSpace","srgb","origin","top-left","source","android-bitmap");
    }
    private Map<String,Object> write(Job job)throws Exception{
        check(job);job.retainedBitmap=Bitmap.createBitmap(job.width,job.height,Bitmap.Config.ARGB_8888);job.retainedBitmap.setPremultiplied(false);job.retainedBitmap.setDensity(Bitmap.DENSITY_NONE);
        if(job.retainedBitmap.getAllocationByteCount()>2097152)throw new Failure("RESOURCE_EXHAUSTED");for(int y=0;y<job.height;y++){check(job);int[] row=MizarPixelFormat.argbRow(job.rgba,job.width,job.height,job.stride,y);try{job.retainedBitmap.setPixels(row,0,job.width,0,y,job.width,1);}finally{Arrays.fill(row,0);}}
        job.outputId=UUID.randomUUID().toString();job.output=new File(files.directory(),"mizar-pixels-"+job.outputId+".png");if(!files.reserve(job.outputId,4194304))throw new Failure("RESOURCE_EXHAUSTED");job.reserved=true;
        FileDescriptor fd=Os.open(job.output.getPath(),OsConstants.O_CREAT|OsConstants.O_EXCL|OsConstants.O_WRONLY|OsConstants.O_NOFOLLOW,0600);job.outputDescriptor=fd;OutputStream raw;try{raw=new FileOutputStream(fd);}catch(RuntimeException|OutOfMemoryError unknown){job.unknown=true;throw unknown;}OutputStream output=null;
        try{output=new FilterOutputStream(raw){long size;@Override public void write(byte[] bytes,int at,int count)throws IOException{if(count>4194304-size||job.cancelled||SystemClock.elapsedRealtime()>=job.deadline)throw new IOException("bounded");out.write(bytes,at,count);size+=count;}@Override public void write(int value)throws IOException{if(size>=4194304||job.cancelled||SystemClock.elapsedRealtime()>=job.deadline)throw new IOException("bounded");out.write(value);size++;}};
        job.outputIdentity=Os.fstat(fd);if(!OsConstants.S_ISREG(job.outputIdentity.st_mode)||job.outputIdentity.st_nlink!=1||job.outputIdentity.st_size!=0)throw new Failure("MEDIA_ERROR");check(job);if(!job.retainedBitmap.compress(Bitmap.CompressFormat.PNG,100,output))throw new Failure("MEDIA_ERROR");output.flush();Os.fsync(fd);StructStat complete=Os.fstat(fd);if(complete.st_dev!=job.outputIdentity.st_dev||complete.st_ino!=job.outputIdentity.st_ino||complete.st_size<1||complete.st_size>4194304)throw new Failure("MEDIA_ERROR");job.outputIdentity=complete;}
        finally{OutputStream exact=output!=null?output:raw;try{exact.close();job.outputDescriptor=null;}catch(Exception close){job.outputUnknown=exact;job.unknown=true;throw close;}}
        check(job);if(!same(Os.lstat(job.output.getPath()),job.outputIdentity))throw new Failure("MEDIA_ERROR");return map("id",job.outputId,"path",files.uri(job.output),"size",job.outputIdentity.st_size,"name",job.output.getName(),"type","image","mimeType","image/png","width",job.width,"height",job.height);
    }
    private boolean releaseLease(Job job){if(job.lease==null)return true;if(job.unknown)return false;try{if(files.release(job.lease.token)){job.lease=null;return true;}}catch(RuntimeException ignored){}return false;}
    private boolean discard(Job job){if(!job.reserved)return true;if(job.unknown)return false;try{try{StructStat actual=Os.lstat(job.output.getPath());if(job.outputIdentity==null||!same(actual,job.outputIdentity))return false;}catch(ErrnoException absent){if(absent.errno!=OsConstants.ENOENT)return false;}if(files.discard(job.outputId,job.output)){job.reserved=false;return true;}}catch(Exception ignored){}return false;}
    private void finish(Job job,Map<String,Object> result,Exception error){if(job.finished)return;job.finished=true;if(job.expiry!=null)main.removeCallbacks(job.expiry);try{check(job);}catch(Exception ended){error=ended;}
        boolean cleaned=releaseLease(job);if(!cleaned)error=new Failure("MEDIA_ERROR");if(cleaned&&error==null&&job.reserved){try{if(files.commit(job.outputId,job.output))job.reserved=false;else error=new Failure("MEDIA_ERROR");}catch(RuntimeException failed){error=new Failure("MEDIA_ERROR");}}
        if(job.reserved&&!discard(job)){cleaned=false;error=new Failure("MEDIA_ERROR");}if(cleaned)synchronized(LOCK){if(physical==job)physical=null;}
        String code=error instanceof Failure?((Failure)error).code:error instanceof MizarPixelFormat.Failure?((MizarPixelFormat.Failure)error).code:error instanceof JSONException?"INVALID_ARGUMENT":"MEDIA_ERROR";
        reply(job.reply,error==null?BridgeResult.success(result):BridgeResult.failure(code,"Owned pixel I/O did not complete; unknown cleanup retains its physical resources."));
    }
    void dispose(){if(Looper.myLooper()!=Looper.getMainLooper()){main.post(this::dispose);return;}disposed=true;synchronized(LOCK){if(physical!=null&&physical.owner==this)physical.cancelled=true;}retryKnown();worker.shutdown();}
}
