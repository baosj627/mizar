package org.mizar.playground;

import android.os.Handler;
import android.os.Looper;
import android.os.SystemClock;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import android.system.ErrnoException;
import android.util.Base64;
import org.json.*;
import java.io.*;
import java.security.MessageDigest;
import java.util.*;
import java.util.concurrent.*;

/** Private immutable upload source; reuses the original managed-media journal
 * and streaming SHA256/copy primitives. No HTTP implementation or public path.
 */
final class MizarUploadSnapshots {
    static final List<String> OPERATIONS=Arrays.asList("prepareUploadSnapshot","readUploadSnapshot","releaseUploadSnapshot","cancelUploadSnapshotPrepare");
    static final long MAX_BYTES=50L*1024*1024;
    static final class Lease {final String token;final File file;Lease(String token,File file){this.token=token;this.file=file;}}
    interface Files {boolean active();Lease acquire(String id);boolean release(String token);}
    private static final Set<Job> PHYSICAL=new HashSet<>();
    private final Files files;private final ManagedMediaStore.Owner media;private final Handler main=new Handler(Looper.getMainLooper());
    private final ExecutorService worker=Executors.newSingleThreadExecutor();private final Map<String,Job> owned=new HashMap<>();private final Set<String> released=new HashSet<>();private volatile boolean disposed;
    private static final class Failure extends Exception {final String code;Failure(String code){this.code=code;}}
    private static final class Job {
        final MizarUploadSnapshots owner;final String requestId,id;final File output;final long deadline;final Files files;
        Lease source;StructStat sourceIdentity,identity;long size;String sha256;boolean reserved,prepared,retired,unknown;
        volatile boolean cancelled;FileDescriptor input,outputFd;boolean inputCloseTaken,outputCloseTaken;
        Job(MizarUploadSnapshots owner,String requestId,long deadline){this.owner=owner;this.files=owner.files;this.requestId=requestId;this.deadline=deadline;this.id=UUID.randomUUID().toString();this.output=new File(owner.media.directory(),"mizar-transfer-"+id+".bin");}
    }
    MizarUploadSnapshots(File cache,Files files)throws IOException{this.files=files;this.media=MizarManagedMedia.owner(cache);}
    static boolean handles(String action){return OPERATIONS.contains(action);}
    private static Map<String,Object> map(Object... fields){Map<String,Object> result=new LinkedHashMap<>();for(int i=0;i<fields.length;i+=2)result.put((String)fields[i],fields[i+1]);return result;}
    private static void exact(JSONObject args,String... names)throws JSONException{if(args.length()!=names.length)throw new JSONException("Invalid snapshot fields");for(Iterator<String> keys=args.keys();keys.hasNext();)if(!Arrays.asList(names).contains(keys.next()))throw new JSONException("Unknown snapshot field");}
    private static String id(JSONObject args,String name)throws JSONException{Object value=args.opt(name);if(!(value instanceof String)||!((String)value).matches("[A-Za-z0-9._:-]{1,256}"))throw new JSONException("Invalid snapshot identity");return (String)value;}
    private static long number(JSONObject args,String name,long low,long high)throws JSONException{Object v=args.opt(name);if(!(v instanceof Number)||((Number)v).doubleValue()!=((Number)v).longValue()||((Number)v).longValue()<low||((Number)v).longValue()>high)throw new JSONException("Invalid snapshot integer");return ((Number)v).longValue();}
    private void check(Job job)throws Failure{if(SystemClock.elapsedRealtime()>=job.deadline)throw new Failure("TIMEOUT");if(disposed||!files.active()||job.cancelled)throw new Failure("CANCELLED");}
    private static boolean same(StructStat a,StructStat b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size&&a.st_mtime==b.st_mtime&&a.st_ctime==b.st_ctime;}
    private static StructStat regular(File file,long maximum)throws Exception{StructStat value=Os.lstat(file.getPath());if(!OsConstants.S_ISREG(value.st_mode)||value.st_nlink!=1||value.st_size<0)throw new Failure("MEDIA_ERROR");if(value.st_size>maximum)throw new Failure("RESOURCE_EXHAUSTED");return value;}
    private void reply(BridgeResult.Once done,Map<String,Object> result){main.post(()->{try{done.complete(result);}catch(RuntimeException ignored){}});}
    private void failed(BridgeResult.Once done,Exception error,Job job){String code=error instanceof Failure?((Failure)error).code:error instanceof JSONException?"INVALID_ARGUMENT":"MEDIA_ERROR";Map<String,Object> packet=BridgeResult.failure(code,"Owned upload snapshot I/O or cleanup did not complete.");boolean held=false;synchronized(PHYSICAL){held=job!=null&&PHYSICAL.contains(job);}if(held){@SuppressWarnings("unchecked")Map<String,Object> value=(Map<String,Object>)packet.get("error");value.put("physicalPending",true);}reply(done,packet);}
    void invoke(String action,JSONObject args,BridgeResult.Once done){
        try{
            if("cancelUploadSnapshotPrepare".equals(action)){exact(args,"requestId");String request=id(args,"requestId");synchronized(owned){for(Job job:owned.values())if(job.requestId.equals(request)&&!job.prepared)job.cancelled=true;}reply(done,BridgeResult.success(map("requested",true)));return;}
            if("releaseUploadSnapshot".equals(action)){exact(args,"snapshotId");String snapshot=id(args,"snapshotId");Job job;synchronized(owned){job=owned.get(snapshot);if(job==null){if(released.contains(snapshot)){reply(done,BridgeResult.success(map("released",true)));return;}throw new Failure("INVALID_ARGUMENT");}job.retired=true;job.cancelled=true;}worker.execute(()->{try{if(!cleanup(job))throw new Failure("MEDIA_ERROR");reply(done,BridgeResult.success(map("released",true)));}catch(Exception error){failed(done,error,job);}});return;}
            if(disposed||!files.active())throw new Failure("CANCELLED");
            if("readUploadSnapshot".equals(action)){exact(args,"snapshotId","offset","length");String snapshot=id(args,"snapshotId");long offset=number(args,"offset",0,MAX_BYTES);int length=(int)number(args,"length",1,65536);Job job;synchronized(owned){job=owned.get(snapshot);if(job==null||!job.prepared||job.retired||job.unknown||offset>job.size-length)throw new Failure("INVALID_ARGUMENT");}worker.execute(()->read(job,offset,length,done));return;}
            if(!"prepareUploadSnapshot".equals(action))throw new Failure("UNSUPPORTED");exact(args,"requestId","fileId","maxBytes","timeout");String request=id(args,"requestId"),source=id(args,"fileId");if(number(args,"maxBytes",MAX_BYTES,MAX_BYTES)!=MAX_BYTES)throw new JSONException("Snapshot bound");long timeout=number(args,"timeout",1,120000);
            synchronized(owned){if(owned.size()+released.size()>=256)throw new Failure("RESOURCE_EXHAUSTED");}Job job=new Job(this,request,SystemClock.elapsedRealtime()+timeout);synchronized(owned){if(owned.containsKey(job.id)||released.contains(job.id))throw new Failure("MEDIA_ERROR");}synchronized(PHYSICAL){if(PHYSICAL.size()>=4)throw new Failure("RESOURCE_EXHAUSTED");for(Job old:PHYSICAL)if(old.owner==this&&old.requestId.equals(request))throw new Failure("INVALID_ARGUMENT");PHYSICAL.add(job);}synchronized(owned){owned.put(job.id,job);}
            try{job.source=files.acquire(source);if(job.source==null)throw new Failure("INVALID_ARGUMENT");job.sourceIdentity=regular(job.source.file,MAX_BYTES);job.size=job.sourceIdentity.st_size;if(!media.reserve(job.id,job.size))throw new Failure("RESOURCE_EXHAUSTED");job.reserved=true;worker.execute(()->prepare(job,done));}
            catch(Exception error){if(!cleanup(job))error=new Failure("MEDIA_ERROR");failed(done,error,job);}
        }catch(Exception error){failed(done,error,null);}
    }
    private void close(Job job,boolean input)throws Exception{FileDescriptor fd=input?job.input:job.outputFd;if(fd==null)return;if(input?job.inputCloseTaken:job.outputCloseTaken)return;if(input)job.inputCloseTaken=true;else job.outputCloseTaken=true;try{Os.close(fd);if(input)job.input=null;else job.outputFd=null;}catch(Exception error){job.unknown=true;throw error;}}
    private void prepare(Job job,BridgeResult.Once done){Exception failed=null;
        try{
            check(job);job.input=Os.open(job.source.file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);StructStat actual=Os.fstat(job.input);if(!same(actual,job.sourceIdentity)||!OsConstants.S_ISREG(actual.st_mode)||actual.st_nlink!=1)throw new Failure("MEDIA_ERROR");
            job.outputFd=Os.open(job.output.getPath(),OsConstants.O_WRONLY|OsConstants.O_CREAT|OsConstants.O_EXCL|OsConstants.O_NOFOLLOW,0600);job.identity=Os.fstat(job.outputFd);if(!OsConstants.S_ISREG(job.identity.st_mode)||job.identity.st_nlink!=1||job.identity.st_size!=0)throw new Failure("MEDIA_ERROR");MessageDigest digest=MessageDigest.getInstance("SHA-256");byte[] buffer=new byte[32768];long copied=0;
            try{while(copied<job.size){check(job);int count=Os.read(job.input,buffer,0,(int)Math.min(buffer.length,job.size-copied));if(count<=0)throw new Failure("MEDIA_ERROR");digest.update(buffer,0,count);int written=0;while(written<count){int n=Os.write(job.outputFd,buffer,written,count-written);if(n<=0)throw new Failure("MEDIA_ERROR");written+=n;}copied+=count;}if(Os.read(job.input,buffer,0,1)!=0||!same(Os.fstat(job.input),actual)||!same(regular(job.source.file,MAX_BYTES),actual))throw new Failure("MEDIA_ERROR");Os.fsync(job.outputFd);job.identity=Os.fstat(job.outputFd);if(job.identity.st_size!=job.size)throw new Failure("MEDIA_ERROR");StringBuilder hash=new StringBuilder();for(byte value:digest.digest())hash.append(String.format(Locale.ROOT,"%02x",value&255));job.sha256=hash.toString();}finally{Arrays.fill(buffer,(byte)0);}
        }catch(Exception error){failed=error;}finally{try{close(job,true);close(job,false);}catch(Exception error){failed=error;}}
        if(failed==null)try{check(job);if(!same(regular(job.output,MAX_BYTES),job.identity)||!media.commit(job.id,job.output))throw new Failure("MEDIA_ERROR");}catch(Exception error){failed=error;}
        if(!releaseSource(job)){job.unknown=true;failed=new Failure("MEDIA_ERROR");}
        if(failed==null){job.prepared=true;reply(done,BridgeResult.success(map("snapshotId",job.id,"size",job.size,"sha256",job.sha256)));}
        else{if(!cleanup(job))failed=new Failure("MEDIA_ERROR");failed(done,failed,job);}
    }
    private boolean releaseSource(Job job){if(job.source==null)return true;if(job.unknown)return false;try{if(files.release(job.source.token)){job.source=null;return true;}}catch(RuntimeException ignored){}return false;}
    private void read(Job job,long offset,int length,BridgeResult.Once done){byte[] bytes=new byte[length];Exception failed=null;FileDescriptor fd=null;
        try{if(disposed||job.retired||job.unknown)throw new Failure("CANCELLED");if(!same(regular(job.output,MAX_BYTES),job.identity))throw new Failure("MEDIA_ERROR");fd=Os.open(job.output.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);if(!same(Os.fstat(fd),job.identity))throw new Failure("MEDIA_ERROR");Os.lseek(fd,offset,OsConstants.SEEK_SET);int count=0;while(count<length){int n=Os.read(fd,bytes,count,length-count);if(n<=0)throw new Failure("MEDIA_ERROR");count+=n;}if(!same(Os.fstat(fd),job.identity))throw new Failure("MEDIA_ERROR");}
        catch(Exception error){failed=error;}finally{if(fd!=null)try{Os.close(fd);}catch(Exception close){job.input=fd;job.inputCloseTaken=true;job.unknown=true;failed=close;}}
        if(failed==null&&!job.retired&&!disposed)reply(done,BridgeResult.success(map("offset",offset,"size",length,"base64",Base64.encodeToString(bytes,Base64.NO_WRAP))));else failed(done,failed==null?new Failure("CANCELLED"):failed,job);Arrays.fill(bytes,(byte)0);
    }
    private boolean cleanup(Job job){if(job.unknown)return false;try{close(job,true);close(job,false);if(!releaseSource(job))return false;if(job.reserved){try{StructStat current=Os.lstat(job.output.getPath());if(job.identity==null||current.st_dev!=job.identity.st_dev||current.st_ino!=job.identity.st_ino||!OsConstants.S_ISREG(current.st_mode)||current.st_nlink!=1)return false;}catch(ErrnoException absent){if(absent.errno!=OsConstants.ENOENT)return false;}if(!media.release(job.id))return false;job.reserved=false;}synchronized(owned){owned.remove(job.id);released.add(job.id);}synchronized(PHYSICAL){PHYSICAL.remove(job);}return true;}catch(Exception error){job.unknown=true;return false;}}
    void dispose(){disposed=true;List<Job> jobs;synchronized(owned){jobs=new ArrayList<>(owned.values());for(Job job:jobs){job.cancelled=true;job.retired=true;}}for(Job job:jobs)try{worker.execute(()->cleanup(job));}catch(RuntimeException ignored){}/* Executor stays alive for exact captured release/cancel ACKs. */}
}
