package org.mizar.playground;

import android.graphics.BitmapFactory;
import android.os.Handler;
import android.os.Looper;
import android.system.Os;
import android.system.OsConstants;
import android.system.StructStat;
import android.system.ErrnoException;
import androidx.exifinterface.media.ExifInterface;
import java.io.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;

/** Editor-only immutable copies. Original media registry owns every byte and
 * reservation; neither arbitrary paths nor remote resources are admitted. */
final class MizarEditorAssets {
  static final long IMAGE_LIMIT=8388608, POOL_LIMIT=33554432;
  static final int POOL_COUNT=8;
  private static final ExecutorService WORKER=Executors.newSingleThreadExecutor();
  private static final ExecutorService STREAM_CLOSE_WORKER=Executors.newSingleThreadExecutor();
  private final MizarImagePixels.Files files;
  private final Handler main=new Handler(Looper.getMainLooper());
  private final Map<String,Asset> assets=new LinkedHashMap<>();
  private final Map<String,Set<String>> bindings=new HashMap<>();
  private final Set<Job> unknown=new HashSet<>();
  private final MizarEditorAssetStreams streams=new MizarEditorAssetStreams();private final Set<String> closingDocuments=new HashSet<>();
  private final Set<InputStream> unknownStreams=Collections.newSetFromMap(new IdentityHashMap<>());
  private final Set<FileDescriptor> unknownDescriptors=Collections.newSetFromMap(new IdentityHashMap<>());
  private long charged;private boolean preparing;private volatile boolean disposed;
  private static final class Failure extends Exception{final String code;Failure(String code){this.code=code;}}
  private static final class Asset {
    final String id,resource,mime;final File file;final long size;final int width,height;final StructStat identity;
    MizarImagePixels.Lease lease;int readers;boolean unknown;
    Asset(Job job,String mime,int width,int height,StructStat identity){id=job.asset;resource=job.resource;file=job.output;size=identity.st_size;this.mime=mime;this.width=width;this.height=height;this.identity=identity;}
    Map<String,Object> metadata(){Map<String,Object> value=new LinkedHashMap<>();value.put("assetId",id);value.put("mimeType",mime);value.put("size",size);value.put("width",width);value.put("height",height);return value;}
  }
  private static final class Job {
    final String resource=UUID.randomUUID().toString(),asset="editor-asset-"+UUID.randomUUID().toString().replace("-","");
    final BooleanSupplier exact;final BridgeResult.Once reply;MizarImagePixels.Lease source;File output;boolean reserved,uncertain,outputCreated;long deadline;InputStream input;OutputStream destination;FileDescriptor inputDescriptor,outputDescriptor;StructStat outputIdentity;RandomAccessFile validation;
    Job(BooleanSupplier exact,BridgeResult.Once reply){this.exact=exact;this.reply=reply;deadline=android.os.SystemClock.elapsedRealtime()+15000;}
  }
  MizarEditorAssets(MizarImagePixels.Files files){this.files=files;}
  static String failureCode(Exception error){return error instanceof Failure?((Failure)error).code:"MEDIA_ERROR";}
  private static boolean same(StructStat a,StructStat b){return a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_size==b.st_size&&a.st_nlink==1&&b.st_nlink==1&&OsConstants.S_ISREG(a.st_mode)&&OsConstants.S_ISREG(b.st_mode);}
  private static boolean identity(StructStat a,StructStat b){return a!=null&&b!=null&&a.st_dev==b.st_dev&&a.st_ino==b.st_ino&&a.st_nlink==1&&b.st_nlink==1&&OsConstants.S_ISREG(a.st_mode)&&OsConstants.S_ISREG(b.st_mode);}
  private void check(Job job)throws Failure{if(disposed||!job.exact.getAsBoolean())throw new Failure("CANCELLED");if(android.os.SystemClock.elapsedRealtime()>=job.deadline)throw new Failure("TIMEOUT");}
  synchronized void prepare(String fileId,BooleanSupplier exact,BridgeResult.Once reply){
    if(disposed||!files.active()||!exact.getAsBoolean()){reply.complete(BridgeResult.failure("CANCELLED","Exact editor image owner retired."));return;}
    if(preparing||assets.size()+unknown.size()>=POOL_COUNT||charged+IMAGE_LIMIT>POOL_LIMIT){reply.complete(BridgeResult.failure("RESOURCE_EXHAUSTED","Editor image pool is full or still physically busy."));return;}
    File directory;try{directory=files.directory();if(directory==null)throw new IllegalStateException("Owned media directory is unavailable.");}catch(RuntimeException error){reply.complete(BridgeResult.failure("MEDIA_ERROR","Owned media directory is unavailable."));return;}
    Job job=new Job(exact,reply);job.source=files.acquire(fileId);
    if(job.source==null){reply.complete(BridgeResult.failure("INVALID_ARGUMENT","A live owned image is required."));return;}
    preparing=true;charged+=IMAGE_LIMIT;job.output=new File(directory,"mizar-editor-"+job.resource+".image");
    try{if(!(job.reserved=files.reserve(job.resource,IMAGE_LIMIT))){finish(job,null,new Failure("RESOURCE_EXHAUSTED"));return;}}catch(RuntimeException unknown){job.uncertain=true;finish(job,null,unknown);return;}
    try{WORKER.execute(()->{Asset asset=null;Exception failure=null;try{asset=copy(job);}catch(Exception error){failure=error;}catch(OutOfMemoryError error){failure=new Failure("RESOURCE_EXHAUSTED");}Asset value=asset;Exception error=failure;main.post(()->finish(job,value,error));});}
    catch(RuntimeException failed){finish(job,null,failed);}
  }
  private Asset copy(Job job)throws Exception{
    check(job);StructStat expected=Os.lstat(job.source.file.getPath());if(!OsConstants.S_ISREG(expected.st_mode)||expected.st_nlink!=1||expected.st_size<1||expected.st_size>IMAGE_LIMIT)throw new Failure(expected.st_size>IMAGE_LIMIT?"RESOURCE_EXHAUSTED":"MEDIA_ERROR");
    java.io.FileDescriptor input=Os.open(job.source.file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0),output=null;job.inputDescriptor=input;
    try{job.input=new FileInputStream(input);if(!same(Os.fstat(input),expected))throw new Failure("MEDIA_ERROR");output=Os.open(job.output.getPath(),OsConstants.O_WRONLY|OsConstants.O_CREAT|OsConstants.O_EXCL|OsConstants.O_NOFOLLOW,0600);job.outputDescriptor=output;job.outputCreated=true;job.outputIdentity=Os.fstat(output);if(!identity(job.outputIdentity,job.outputIdentity)||job.outputIdentity.st_size!=0)throw new Failure("MEDIA_ERROR");job.destination=new FileOutputStream(output);byte[] bytes=new byte[32768];long copied=0;int count;
      try{while((count=job.input.read(bytes))!=-1){check(job);copied+=count;if(copied>expected.st_size)throw new Failure("MEDIA_ERROR");job.destination.write(bytes,0,count);}if(copied!=expected.st_size||!same(Os.fstat(input),expected))throw new Failure("MEDIA_ERROR");((FileOutputStream)job.destination).getFD().sync();}finally{Arrays.fill(bytes,(byte)0);}
    }finally{
      if(job.destination!=null)try{job.destination.close();job.destination=null;}catch(Exception failure){job.uncertain=true;throw failure;}
      if(job.input!=null)try{job.input.close();job.input=null;}catch(Exception failure){job.uncertain=true;throw failure;}
      // A descriptor not wrapped by a stream still has an exact close owner.
      if(job.input==null&&!input.valid())input=null;
      if(input!=null&&job.input==null)try{Os.close(input);}catch(Exception failure){job.uncertain=true;throw failure;}
      if(output!=null&&job.destination==null&&output.valid())try{Os.close(output);}catch(Exception failure){job.uncertain=true;throw failure;}
    }
    check(job);StructStat identity=Os.lstat(job.output.getPath());if(identity.st_size!=expected.st_size||identity.st_nlink!=1||!OsConstants.S_ISREG(identity.st_mode))throw new Failure("MEDIA_ERROR");
    job.validation=new RandomAccessFile(job.output,"r");try{if(!same(Os.fstat(job.validation.getFD()),identity))throw new Failure("MEDIA_ERROR");BitmapFactory.Options info=new BitmapFactory.Options();info.inJustDecodeBounds=true;info.inScaled=false;BitmapFactory.decodeFileDescriptor(job.validation.getFD(),null,info);
      if(!Arrays.asList("image/png","image/jpeg").contains(info.outMimeType)||info.outWidth<1||info.outHeight<1||info.outWidth>4096||info.outHeight>4096||(long)info.outWidth*info.outHeight>16777216)throw new Failure("UNSUPPORTED");
      if("image/png".equals(info.outMimeType))staticPng(job.validation);job.validation.seek(0);
      int orientation=new ExifInterface(job.validation.getFD()).getAttributeInt(ExifInterface.TAG_ORIENTATION,1);if(orientation<1||orientation>8)throw new Failure("UNSUPPORTED");
      if(!same(Os.fstat(job.validation.getFD()),identity)||!same(Os.lstat(job.output.getPath()),identity))throw new Failure("MEDIA_ERROR");check(job);return new Asset(job,info.outMimeType,orientation>=5?info.outHeight:info.outWidth,orientation>=5?info.outWidth:info.outHeight,identity);
    }finally{try{job.validation.close();job.validation=null;}catch(Exception unknown){job.uncertain=true;throw unknown;}}
  }
  private static void staticPng(RandomAccessFile input)throws Exception{input.seek(0);if(input.readLong()!=0x89504e470d0a1a0aL)throw new Failure("MEDIA_ERROR");boolean ended=false;while(input.getFilePointer()+12<=input.length()){long count=input.readInt()&0xffffffffL;int type=input.readInt();if(count>input.length()-input.getFilePointer()-4)throw new Failure("MEDIA_ERROR");if(type==0x6163544c||type==0x6663544c||type==0x66644154)throw new Failure("UNSUPPORTED");input.seek(input.getFilePointer()+count+4);if(type==0x49454e44){if(count!=0||input.getFilePointer()!=input.length())throw new Failure("MEDIA_ERROR");ended=true;break;}}if(!ended)throw new Failure("MEDIA_ERROR");}
  private boolean discard(Job job){if(!job.reserved)return true;if(job.uncertain)return false;try{StructStat current=Os.lstat(job.output.getPath());if(!job.outputCreated||!identity(current,job.outputIdentity)||current.st_size<0||current.st_size>IMAGE_LIMIT)return false;}catch(ErrnoException missing){if(missing.errno!=OsConstants.ENOENT)return false;}try{return files.discard(job.resource,job.output);}catch(RuntimeException unknown){return false;}}
  private synchronized void finish(Job job,Asset value,Exception error){
    try{check(job);}catch(Failure retired){error=retired;}
    if(job.source!=null&&!job.uncertain){try{if(files.release(job.source.token))job.source=null;else job.uncertain=true;}catch(RuntimeException failed){job.uncertain=true;}}
    if(!job.uncertain&&error==null&&value!=null){if(!files.commit(job.resource,job.output))error=new Failure("MEDIA_ERROR");else{value.lease=files.acquire(job.resource);if(value.lease==null){error=new Failure("MEDIA_ERROR");job.uncertain=true;}}}
    if(error!=null||job.uncertain||value==null){if(job.reserved&&!job.uncertain){if(discard(job))job.reserved=false;else job.uncertain=true;}
      if(job.uncertain){unknown.add(job);}else charged-=IMAGE_LIMIT;
      if(!job.uncertain)preparing=false;job.reply.complete(BridgeResult.failure(job.uncertain?"MEDIA_ERROR":error instanceof Failure?((Failure)error).code:"MEDIA_ERROR","Immutable image snapshot did not complete."));return;}
    charged-=IMAGE_LIMIT-value.size;assets.put(value.id,value);preparing=false;job.reply.complete(BridgeResult.success(value.metadata()));
  }
  synchronized void bind(String request,List<String> ids)throws Exception{if(disposed||closingDocuments.contains(request))throw new Failure("CANCELLED");for(String id:ids){Asset value=assets.get(id);if(value==null||value.unknown)throw new Failure("INVALID_ARGUMENT");}bindings.computeIfAbsent(request,key->new HashSet<>()).addAll(ids);}
  void closeDocument(String request,java.util.function.Consumer<Boolean> complete){
    synchronized(this){closingDocuments.add(request);}
    try{STREAM_CLOSE_WORKER.execute(()->{boolean settled=streams.retire(request);main.post(()->{synchronized(MizarEditorAssets.this){if(settled){bindings.remove(request);closingDocuments.remove(request);if(disposed)retireAll();}}complete.accept(settled);});});}
    catch(RuntimeException unknown){main.post(()->complete.accept(false));}
  }
  synchronized InputStream open(String request,String id)throws Exception{
    Asset asset=assets.get(id);if(disposed||asset==null||asset.unknown||closingDocuments.contains(request)||!streams.capacity()||!bindings.getOrDefault(request,Collections.emptySet()).contains(id))return null;
    java.io.FileDescriptor fd=Os.open(asset.file.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);InputStream input=null;boolean closeAttempted=false;
    try{input=new FileInputStream(fd);if(!same(Os.fstat(fd),asset.identity)){closeAttempted=true;input.close();return null;}InputStream leased=streams.open(request,input,asset.size,settled->{synchronized(MizarEditorAssets.this){if(settled){asset.readers--;if(disposed)retireAll();}else asset.unknown=true;}});asset.readers++;return leased;}
    catch(Exception|OutOfMemoryError failure){if(closeAttempted){asset.unknown=true;if(input!=null)unknownStreams.add(input);}else try{if(input!=null)input.close();else Os.close(fd);}catch(Exception unknown){asset.unknown=true;if(input!=null)unknownStreams.add(input);else unknownDescriptors.add(fd);}throw failure;}
  }
  synchronized String mime(String id){Asset value=assets.get(id);return value==null?null:value.mime;}
  synchronized boolean release(List<String> ids){for(String id:ids){Asset value=assets.get(id);if(value!=null&&(value.unknown||value.readers!=0||bindings.values().stream().anyMatch(set->set.contains(id))))return false;}boolean settled=true;for(String id:ids)settled&=retire(id);return settled;}
  private boolean retire(String id){Asset value=assets.get(id);if(value==null)return true;if(value.unknown||value.readers!=0||bindings.values().stream().anyMatch(set->set.contains(id)))return false;try{if(value.lease!=null){if(!files.release(value.lease.token)){value.unknown=true;return false;}value.lease=null;}if(!files.discard(value.resource,value.file)){value.unknown=true;return false;}assets.remove(id);charged-=value.size;return true;}catch(RuntimeException failure){value.unknown=true;return false;}}
  private void retireAll(){for(String id:new ArrayList<>(assets.keySet()))retire(id);}
  synchronized void dispose(){disposed=true;retireAll();}
}
