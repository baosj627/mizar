package org.mizar.playground;

import android.net.Uri;
import android.content.Context;
import android.os.Handler;
import android.os.Looper;
import android.system.Os;
import android.system.OsConstants;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;
import java.util.concurrent.ConcurrentHashMap;
import java.util.concurrent.TimeUnit;
import java.util.function.Consumer;
import okhttp3.*;
import org.json.*;

/** Foreground, same-runtime entity downloads. Never adopts old paths/journals or swaps transport. */
final class MizarResumableDownload {
    static final List<String> OPERATIONS=Arrays.asList("runDownloadTask","resumeDownloadTask","pauseDownloadTask","cancelDownloadTask","releaseDownloadTask");
    static final List<String> CHECKPOINT_OPERATIONS=MizarDownloadCheckpoint.OPERATIONS;
    /** Exact file authority can belong to a foreground Fragment or an OS job.
     * The OS job never gains the foreground checkpoint/picker authority. */
    interface Files {
        Context context(); boolean checkpointActive();
        File ownedDirectory(); boolean reserveDownload(String id,long maximum);
        boolean registerDownload(String id,File file); boolean safeDownloadPartial(String id,File file);
        boolean discardOwnedPartialSettled(String id,File file);
        default String pinCheckpointPartial(String id,File file){return null;}
        default String pinCheckpointReservation(String id){return null;}
        default boolean releaseCheckpointPartial(String token){return false;}
    }
    private final Files files;private final OkHttpClient client;private final MizarTransferBudget budget;private final Consumer<Map<String,Object>> emit;
    private final Consumer<String> physicalSettled;
    private final Handler main=new Handler(Looper.getMainLooper());private final java.util.concurrent.ConcurrentMap<String,Task> tasks=new ConcurrentHashMap<>();private volatile boolean disposed;
    private MizarDownloadCheckpoint checkpoints;
    private static final class Task {
        String id,resource,etag,state="idle";File part,journal,destination;Request request;long maximum,timeout,loaded,total=-1;volatile boolean stopping,pausing,closed;
        Call call;BridgeResult.Once attempt,control;Runnable timer;boolean running,reserved,committed,checkpointing;String errorCode;int attemptNumber;MizarDownloadCheckpoint.Claim checkpointClaim;final List<BridgeResult.Once> checkpointReleaseWaiters=new ArrayList<>();boolean checkpointFinishRegistered;volatile Object uncertainIO;
    }
    MizarResumableDownload(MizarDeviceFragment fragment,OkHttpClient client,MizarTransferBudget budget,Consumer<Map<String,Object>> emit){this(new Files(){
        public Context context(){return fragment.imageContext();}
        public boolean checkpointActive(){return fragment.getActivity() instanceof MainActivity&&((MainActivity)fragment.getActivity()).isBundleForeground();}
        public File ownedDirectory(){return fragment.ownedDirectory();}
        public boolean reserveDownload(String id,long maximum){return fragment.reserveDownload(id,maximum);}
        public boolean registerDownload(String id,File file){return fragment.registerDownload(id,file);}
        public boolean safeDownloadPartial(String id,File file){return fragment.safeDownloadPartial(id,file);}
        public boolean discardOwnedPartialSettled(String id,File file){return fragment.discardOwnedPartialSettled(id,file);}
        public String pinCheckpointPartial(String id,File file){return fragment.pinCheckpointPartial(id,file);}
        public String pinCheckpointReservation(String id){return fragment.pinCheckpointReservation(id);}
        public boolean releaseCheckpointPartial(String token){return fragment.releaseCheckpointPartial(token);}
    },client,budget,emit,id->{});}
    MizarResumableDownload(Files files,OkHttpClient client,MizarTransferBudget budget,Consumer<Map<String,Object>> emit,Consumer<String> physicalSettled){this.files=files;this.client=client;this.budget=budget;this.emit=emit;this.physicalSettled=physicalSettled;}
    void invokeCheckpoint(String action,JSONObject args,BridgeResult.Once reply){try{if(!MizarSecureStoragePolicy.validWire(args.toString(),65536))throw new IOException();Map<String,Object> wire=MizarDownloadCheckpointNative.object(new JSONObject(args.toString()));checkpointEngine().invoke(action,wire,value->main.post(()->reply.complete(value)));}catch(Exception error){reply.complete(BridgeResult.failure(error instanceof MizarDownloadCheckpoint.Failure?((MizarDownloadCheckpoint.Failure)error).code:"INVALID_ARGUMENT","Owned checkpoint could not start."));}}
    private synchronized MizarDownloadCheckpoint checkpointEngine()throws Exception{
        if(checkpoints!=null)return checkpoints;Context context=files.context();if(context==null||!files.checkpointActive())throw new MizarDownloadCheckpoint.Failure("UNSUPPORTED");
        checkpoints=new MizarDownloadCheckpoint(new MizarDownloadCheckpoint.Host(){
            public boolean active(){return !disposed&&files.checkpointActive();}
            public String productId(){return context.getPackageName();}
            public ManagedMediaStore store()throws IOException{return MizarManagedMedia.checkpointStore(context.getCacheDir());}
            public MizarDownloadCheckpoint.Request request(Map<String,Object> wire)throws IOException{return checkpointRequest(wire);}
            public MizarDownloadCheckpoint.Paused pinPaused(String taskId)throws IOException{
                Task task=tasks.get(taskId);if(task==null)throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");final String token;
                synchronized(task){if(task.closed||task.checkpointing||task.running||!task.state.equals("paused")||task.loaded<1||!canResume(task))throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");token=files.pinCheckpointPartial(task.resource,task.part);if(token==null)throw new MizarDownloadCheckpoint.Failure("MEDIA_ERROR");task.checkpointing=true;try{verifyJournal(task);}catch(Exception error){if(unknownClose(error)||!files.releaseCheckpointPartial(token))throw new MizarDownloadCheckpoint.Unknown(task);task.checkpointing=false;throw new MizarDownloadCheckpoint.Failure("MEDIA_ERROR");}}
                final MizarDownloadCheckpoint.Request request=describe(task.request,task.maximum,task.timeout,false);
                return new MizarDownloadCheckpoint.Paused(){private boolean unpinned,retired;
                    public boolean active(){return !task.closed&&!disposed;}
                    public File part(){return task.part;}public String ownerId(){return task.part.getParentFile().getName();}public long received(){return task.loaded;}public long total(){return task.total;}public String etag(){return task.etag;}public MizarDownloadCheckpoint.Request request(){return request;}
                    public boolean retire()throws IOException{synchronized(task){if(retired)return true;if(!files.discardOwnedPartialSettled(task.resource,task.part)||!files.releaseCheckpointPartial(token)||!absent(task.part)||!absent(task.journal))return false;unpinned=true;if(task.checkpointClaim!=null)try{task.checkpointClaim.finishNow(false);task.checkpointClaim=null;}catch(Exception unknown){throw new MizarDownloadCheckpoint.Unknown(task);}retired=true;task.reserved=false;task.closed=true;task.state="cancelled";tasks.remove(task.id,task);return true;}}
                    public boolean unpin(){synchronized(task){if(!unpinned){if(!files.releaseCheckpointPartial(token))return false;unpinned=true;}if(!retired&&(disposed||task.closed)){if(!MizarResumableDownload.this.discard(task)||!absent(task.part)||!absent(task.journal))return false;if(task.checkpointClaim!=null)try{task.checkpointClaim.finishNow(false);task.checkpointClaim=null;}catch(Exception unknown){return false;}tasks.remove(task.id,task);}task.checkpointing=false;if(!task.checkpointReleaseWaiters.isEmpty()&&(!retired&&!absent(task.part)||!absent(task.journal)))return false;checkpointReleased(task);return true;}}
                };
            }
            public MizarDownloadCheckpoint.Restored prepareRestore(String id,MizarDownloadCheckpoint.Request request)throws IOException{
                if(disposed||tasks.size()>=32||tasks.containsKey(id))throw new MizarDownloadCheckpoint.Failure("RESOURCE_EXHAUSTED");Task task=new Task();task.id=id;task.resource=UUID.randomUUID().toString();task.maximum=request.maximum;task.timeout=request.timeout;task.request=nativeRequest(request);task.checkpointing=true;
                if(!files.reserveDownload(task.resource,task.maximum+MizarDownloadPolicy.JOURNAL_LIMIT))throw new MizarDownloadCheckpoint.Failure("RESOURCE_EXHAUSTED");task.reserved=true;final String token=files.pinCheckpointReservation(task.resource);if(token==null){if(!discard(task))throw new MizarDownloadCheckpoint.Unknown(task);throw new MizarDownloadCheckpoint.Failure("MEDIA_ERROR");}File directory=files.ownedDirectory();task.part=new File(directory,"mizar-transfer-"+task.resource+".part");task.journal=new File(directory,"mizar-transfer-"+task.resource+".resume");task.destination=new File(directory,"mizar-transfer-"+task.resource+".bin");if(tasks.putIfAbsent(id,task)!=null){if(!discard(task)||!files.releaseCheckpointPartial(token))throw new MizarDownloadCheckpoint.Unknown(task);throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");}
                return new MizarDownloadCheckpoint.Restored(){
                    private boolean unpinned;
                    public String taskId(){return task.id;}public String ownerId(){return directory.getName();}public String resourceId(){return task.resource;}public File part(){return task.part;}
                    public void attach(long loaded,long total,String etag,MizarDownloadCheckpoint.Claim claim)throws IOException{synchronized(task){if(disposed||task.closed)throw new MizarDownloadCheckpoint.Failure("CANCELLED");task.loaded=loaded;task.total=total;task.etag=etag;task.checkpointClaim=claim;try{saveJournal(task);}catch(Exception error){if(unknownClose(error))throw new MizarDownloadCheckpoint.Unknown(task);throw new MizarDownloadCheckpoint.Failure("MEDIA_ERROR");}if(!files.releaseCheckpointPartial(token))throw new MizarDownloadCheckpoint.Unknown(task);unpinned=true;if(disposed||task.closed||!files.safeDownloadPartial(task.resource,task.part))throw new MizarDownloadCheckpoint.Failure("CANCELLED");task.checkpointing=false;task.state="paused";}}
                    public boolean discard(){synchronized(task){task.closed=true;task.checkpointClaim=null;boolean complete=MizarResumableDownload.this.discard(task);if(complete&&!unpinned){complete=files.releaseCheckpointPartial(token);if(complete)unpinned=true;}if(complete){task.checkpointing=false;tasks.remove(task.id,task);}return complete;}}
                    public void retired(){checkpointReleased(task);}
                };
            }
        },new MizarDownloadCheckpointNative.IO(),new MizarDownloadCheckpointNative.Vault(context));return checkpoints;
    }
    private static boolean absent(File file){try{Os.lstat(file.getPath());return false;}catch(android.system.ErrnoException error){return error.errno==OsConstants.ENOENT;}catch(Exception unknown){return false;}}
    static MizarDownloadCheckpoint.Request checkpointRequest(Map<String,Object> wire)throws IOException{
        if(!wire.keySet().equals(new HashSet<>(Arrays.asList("url","headers","timeout","maxBytes","allowInsecureLocalhost")))||!(wire.get("url") instanceof String)||!(wire.get("headers") instanceof Map)||!(wire.get("allowInsecureLocalhost") instanceof Boolean))throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");
        Object maximum=wire.get("maxBytes"),timeout=wire.get("timeout");if(!(maximum instanceof Number)||((Number)maximum).doubleValue()!=((Number)maximum).longValue()||((Number)maximum).longValue()<1||((Number)maximum).longValue()>MizarDownloadPolicy.FILE_LIMIT||!(timeout instanceof Number)||((Number)timeout).doubleValue()!=((Number)timeout).longValue()||((Number)timeout).longValue()<1||((Number)timeout).longValue()>600000)throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");
        String url=(String)wire.get("url");if(url.getBytes(StandardCharsets.UTF_8).length>8192)throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");HttpUrl parsed=HttpUrl.parse(url);boolean local=parsed!=null&&BuildConfig.DEBUG&&Boolean.TRUE.equals(wire.get("allowInsecureLocalhost"))&&parsed.scheme().equals("http")&&Arrays.asList("localhost","127.0.0.1","::1").contains(parsed.host());if(parsed==null||!parsed.isHttps()&&!local||!parsed.username().isEmpty()||!parsed.password().isEmpty()||parsed.fragment()!=null)throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");
        Map<String,String> headers=new LinkedHashMap<>();long bytes=0;Map<?,?> input=(Map<?,?>)wire.get("headers");if(input.size()>64)throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");for(Map.Entry<?,?> entry:input.entrySet()){if(!(entry.getKey() instanceof String)||!(entry.getValue() instanceof String))throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");String name=((String)entry.getKey()).toLowerCase(Locale.ROOT),value=(String)entry.getValue();if(!name.matches("[!#$%&'*+.^_`|~0-9a-z-]+")||value.matches("(?s).*[\\r\\n\\x00].*")||Arrays.asList("range","if-range","accept-encoding","host","content-length","cookie","referer","origin","connection","transfer-encoding").contains(name)||headers.put(name,value)!=null)throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");try{bytes+=MizarSecureStoragePolicy.utf8(name).length+MizarSecureStoragePolicy.utf8(value).length;}catch(Exception error){throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");}if(bytes>16384)throw new MizarDownloadCheckpoint.Failure("INVALID_ARGUMENT");}
        return new MizarDownloadCheckpoint.Request(parsed.toString(),headers,((Number)maximum).longValue(),((Number)timeout).longValue(),local);
    }
    private MizarDownloadCheckpoint.Request describe(Request request,long maximum,long timeout,boolean insecure){Map<String,String> headers=new LinkedHashMap<>();for(String name:request.headers().names())if(!name.equalsIgnoreCase("accept-encoding"))headers.put(name.toLowerCase(Locale.ROOT),request.header(name));return new MizarDownloadCheckpoint.Request(request.url().toString(),headers,maximum,timeout,insecure);}
    private Request nativeRequest(MizarDownloadCheckpoint.Request request){Request.Builder builder=new Request.Builder().url(request.url).get().header("Accept-Encoding","identity");for(Map.Entry<String,String> header:request.headers.entrySet())builder.header(header.getKey(),header.getValue());return builder.build();}
    private static String string(JSONObject value,String key,int maximum)throws Exception{Object item=value.opt(key);if(!(item instanceof String)||((String)item).isEmpty()||((String)item).length()>maximum)throw new IOException();return(String)item;}
    private static long number(JSONObject value,String key,long fallback,long maximum)throws Exception{Object item=value.opt(key);if(item==null)return fallback;if(!(item instanceof Number)||((Number)item).doubleValue()!=((Number)item).longValue()||((Number)item).longValue()<1||((Number)item).longValue()>maximum)throw new IOException();return((Number)item).longValue();}
    void invoke(String action,JSONObject args,BridgeResult.Once reply){
        Task task=null;
        try{
            String id=string(args,"taskId",256);task=tasks.get(id);
            if(action.equals("releaseDownloadTask")){if(task!=null){boolean checkpoint;synchronized(task){checkpoint=task.checkpointClaim!=null||task.checkpointing||task.checkpointFinishRegistered||task.uncertainIO!=null;if(checkpoint){if(task.checkpointReleaseWaiters.size()>=32)throw new IllegalStateException("RESOURCE_EXHAUSTED");task.checkpointReleaseWaiters.add(reply);}task.closed=true;}stop(task,false,null);if(checkpoint)return;}reply.complete(BridgeResult.success(null));return;}
            if(disposed)throw new IllegalStateException("CANCELLED");
            if(action.equals("runDownloadTask")){
                if(task!=null||tasks.size()>=32)throw new IllegalStateException(task!=null?"INVALID_ARGUMENT":"RESOURCE_EXHAUSTED");
                HttpUrl url=HttpUrl.parse(string(args,"url",8192));boolean local=url!=null&&BuildConfig.DEBUG&&Boolean.TRUE.equals(args.opt("allowInsecureLocalhost"))&&url.scheme().equals("http")&&Arrays.asList("localhost","127.0.0.1","::1").contains(url.host());
                if(url==null||!url.isHttps()&&!local||!url.username().isEmpty()||!url.password().isEmpty()||url.fragment()!=null)throw new IOException();
                task=new Task();task.id=id;task.resource=UUID.randomUUID().toString();task.maximum=number(args,"maxBytes",MizarDownloadPolicy.FILE_LIMIT,MizarDownloadPolicy.FILE_LIMIT);task.timeout=number(args,"timeout",60000,600000);
                Request.Builder request=new Request.Builder().url(url).get().header("Accept-Encoding","identity");JSONObject headers=args.optJSONObject("headers");if(headers==null)throw new IOException();long headerBytes=0;if(headers.length()>64)throw new IOException();
                for(Iterator<String> keys=headers.keys();keys.hasNext();){String key=keys.next(),lower=key.toLowerCase(Locale.ROOT);Object value=headers.opt(key);if(!key.matches("[!#$%&'*+.^_`|~0-9A-Za-z-]+")||!(value instanceof String)||((String)value).matches("(?s).*[\\r\\n\\x00].*")||Arrays.asList("range","if-range","accept-encoding","host","content-length","cookie","referer","origin","connection","transfer-encoding").contains(lower))throw new IOException();headerBytes+=key.getBytes(StandardCharsets.UTF_8).length+((String)value).getBytes(StandardCharsets.UTF_8).length;if(headerBytes>16384)throw new IOException();request.header(key,(String)value);}
                task.request=request.build();if(!files.reserveDownload(task.resource,task.maximum+MizarDownloadPolicy.JOURNAL_LIMIT))throw new IllegalStateException("RESOURCE_EXHAUSTED");task.reserved=true;
                File directory=files.ownedDirectory();task.part=new File(directory,"mizar-transfer-"+task.resource+".part");task.journal=new File(directory,"mizar-transfer-"+task.resource+".resume");task.destination=new File(directory,"mizar-transfer-"+task.resource+".bin");tasks.put(id,task);start(task,reply,false);return;
            }
            if(task==null)throw new IllegalStateException("INVALID_ARGUMENT");
            if(task.uncertainIO!=null)throw new IllegalStateException("RESOURCE_EXHAUSTED");
            if(task.checkpointing)throw new IllegalStateException("RESOURCE_EXHAUSTED");
            if(action.equals("resumeDownloadTask")){if(!task.state.equals("paused")||!canResume(task))throw new IllegalStateException("INVALID_ARGUMENT");verifyJournal(task);start(task,reply,true);return;}
            if(action.equals("pauseDownloadTask")){if(!task.running||task.control!=null)throw new IllegalStateException("INVALID_ARGUMENT");stop(task,true,reply);return;}
            if(action.equals("cancelDownloadTask")){if(task.state.equals("succeeded"))throw new IllegalStateException("INVALID_ARGUMENT");if(task.state.equals("cancelled")){reply.complete(BridgeResult.success(snapshot(task)));return;}if(task.control!=null)throw new IllegalStateException("INVALID_ARGUMENT");stop(task,false,reply);return;}
            throw new IllegalStateException("UNSUPPORTED");
        }catch(Exception error){if(task!=null&&unknownClose(error)){if(task.uncertainIO==null)task.uncertainIO=error;if(task.attempt==null)task.attempt=reply;return;}String code=error instanceof IllegalStateException?error.getMessage():"INVALID_ARGUMENT";reply.complete(BridgeResult.failure(code,"Owned download operation could not start."));if(task!=null&&task.uncertainIO==null&&task.reserved&&task.state.equals("idle")){discard(task);tasks.remove(task.id,task);}}
    }
    private void start(Task task,BridgeResult.Once reply,boolean resume)throws Exception{
        if(!budget.acquire("download:"+task.id))throw new IllegalStateException("RESOURCE_EXHAUSTED");
        boolean ranged=resume&&task.loaded>0;
        Request request=ranged?task.request.newBuilder().header("Range","bytes="+task.loaded+"-").header("If-Range",task.etag).build():task.request;
        if(!resume)try(FileOutputStream empty=openPart(task,false)){empty.getFD().sync();}catch(Exception error){if(unknownClose(error)){if(task.uncertainIO==null)task.uncertainIO=error;task.attempt=reply;throw error;}budget.release("download:"+task.id);throw error;}
        Call call;try{call=client.newBuilder().callTimeout(task.timeout,TimeUnit.MILLISECONDS).build().newCall(request);}catch(Exception error){budget.release("download:"+task.id);throw new IllegalStateException("NETWORK_ERROR");}
        final int attemptNumber;
        synchronized(task){task.attempt=reply;task.control=null;task.stopping=false;task.pausing=false;task.running=true;task.state="running";task.call=call;attemptNumber=++task.attemptNumber;}
        publish(task);task.timer=()->{task.errorCode="TIMEOUT";stop(task,false,null);};main.postDelayed(task.timer,task.timeout);
        try{task.call.enqueue(new Callback(){
            @Override public void onFailure(Call call,IOException error){halt(task,error,resume,attemptNumber);}
            @Override public void onResponse(Call call,Response response){Exception failure=null;boolean success=false;
                try(Response received=response){
                    if(task.attemptNumber!=attemptNumber||!task.running)return;
                    Map<String,String> headers=headers(received.headers());long total=MizarDownloadPolicy.total(received.code(),headers,ranged?task.loaded:0,task.total,task.etag,task.maximum);
                    if(received.body()==null)throw new IOException();synchronized(task){task.total=total;if(!ranged)task.etag=MizarDownloadPolicy.strongETag(headers.get("etag"));}
                    try(InputStream input=received.body().byteStream();FileOutputStream output=openPart(task,true)){
                        byte[] bytes=new byte[32768];int count;while((count=input.read(bytes))!=-1){synchronized(task){if(task.stopping||disposed)throw new InterruptedIOException();if(count>task.maximum-task.loaded)throw new IOException("quota");output.write(bytes,0,count);task.loaded+=count;}publish(task);}
                        output.flush();output.getFD().sync();
                    }
                    synchronized(task){if(task.stopping||disposed)throw new InterruptedIOException();if(task.total>=0&&task.loaded!=task.total)throw new IOException("length");}
                    if(!task.part.renameTo(task.destination)||!files.registerDownload(task.resource,task.destination))throw new IOException("commit");
                    task.committed=true;task.state="succeeded";task.running=false;publish(task);
                    Map<String,Object> result=MizarDeviceFragment.map("statusCode",received.code(),"headers",headers,"file",MizarDeviceFragment.map("id",task.resource,"path",Uri.fromFile(task.destination).toString(),"size",task.loaded,"name",task.destination.getName(),"mimeType",headers.get("content-type")==null?"application/octet-stream":headers.get("content-type")));
                    deliver(task.attempt,BridgeResult.success(result));task.attempt=null;success=true;
                }catch(Exception error){failure=error;}finally{if(success){if(failure!=null){task.uncertainIO=failure;return;/* Response close did not attest physical retirement. */}if(!removeJournal(task)){if(task.uncertainIO!=null)return;/* Journal bytes stay charged until owned release. */}settled(task);finishCheckpoint(task,true);}else halt(task,failure,resume,attemptNumber);}
            }
        });}catch(Exception error){halt(task,error,resume,attemptNumber);}
    }
    private FileOutputStream openPart(Task task,boolean append)throws Exception{
        if(append&&(!files.safeDownloadPartial(task.resource,task.part)||task.part.length()!=task.loaded))throw new IOException("ownership");
        FileDescriptor descriptor=Os.open(task.part.getPath(),OsConstants.O_WRONLY|OsConstants.O_NOFOLLOW|(append?OsConstants.O_APPEND:OsConstants.O_CREAT|OsConstants.O_EXCL),0600);
        try{if(!OsConstants.S_ISREG(Os.fstat(descriptor).st_mode)||Os.fstat(descriptor).st_nlink!=1)throw new IOException("unsafe");return checkpointOutput(task,descriptor);}catch(Exception error){try{Os.close(descriptor);}catch(Exception unknown){task.uncertainIO=descriptor;throw new MizarDownloadCheckpoint.Unknown(task);}throw error;}
    }
    // Os.open descriptors belong to this task even before it has a checkpoint.
    // The public Android stream(fd) constructor is borrowed. Its channel may
    // legally reenter parent.close; only the outer invocation retires the FD.
    private FileOutputStream checkpointOutput(Task task,FileDescriptor descriptor){return new FileOutputStream(descriptor){private boolean taken;private Thread retiring;private MizarDownloadCheckpoint.Unknown uncertain;@Override public synchronized void close()throws IOException{if(retiring==Thread.currentThread())return;if(taken){if(uncertain!=null)throw uncertain;return;}taken=true;retiring=Thread.currentThread();try{super.close();Os.close(descriptor);}catch(Exception failure){task.uncertainIO=this;uncertain=new MizarDownloadCheckpoint.Unknown(task);throw uncertain;}finally{retiring=null;}}};}
    private FileInputStream checkpointInput(Task task,FileDescriptor descriptor){return new FileInputStream(descriptor){private boolean taken;private Thread retiring;private MizarDownloadCheckpoint.Unknown uncertain;@Override public synchronized void close()throws IOException{if(retiring==Thread.currentThread())return;if(taken){if(uncertain!=null)throw uncertain;return;}taken=true;retiring=Thread.currentThread();try{super.close();Os.close(descriptor);}catch(Exception failure){task.uncertainIO=this;uncertain=new MizarDownloadCheckpoint.Unknown(task);throw uncertain;}finally{retiring=null;}}};}
    private void halt(Task task,Exception failure,boolean resumed,int attemptNumber){
        if(unknownClose(failure)){if(task.uncertainIO==null)task.uncertainIO=failure;return;} // Real FD retirement is unknown, with or without a checkpoint.
        if(!task.running||task.attemptNumber!=attemptNumber)return;task.running=false;BridgeResult.Once control=task.control,attempt=task.attempt;task.control=null;task.attempt=null;
        Map<String,Object> attemptReply,controlReply=null;
        if(task.pausing&&!task.closed&&!disposed){try{saveJournal(task);task.state="paused";publish(task);attemptReply=BridgeResult.failure("CANCELLED","Owned download attempt paused.");controlReply=BridgeResult.success(snapshot(task));}catch(Exception error){if(unknownClose(error)){if(task.uncertainIO==null)task.uncertainIO=error;task.attempt=attempt;task.control=control;return;}task.state="failed";publish(task);attemptReply=BridgeResult.failure("MEDIA_ERROR","Download pause journal was not committed.");controlReply=BridgeResult.failure("MEDIA_ERROR","Download pause journal was not committed.");}}
        else if(task.stopping||task.closed||disposed){if(discard(task)){task.state="cancelled";publish(task);controlReply=BridgeResult.success(snapshot(task));}else controlReply=BridgeResult.failure("MEDIA_ERROR","Owned download files could not be released.");attemptReply=BridgeResult.failure(task.errorCode==null?"CANCELLED":task.errorCode,"Owned download attempt cancelled.");}
        else{task.state="failed";publish(task);attemptReply=BridgeResult.failure("NETWORK_ERROR","Owned conditional download failed.");}
        settled(task);if(task.state.equals("cancelled"))finishCheckpoint(task,false);deliver(attempt,attemptReply);if(controlReply!=null)deliver(control,controlReply);
    }
    private void stop(Task task,boolean pause,BridgeResult.Once control){synchronized(task){if(task.uncertainIO!=null){if(task.call!=null)task.call.cancel();return;}task.stopping=true;task.pausing=pause;task.control=control;}
        if(task.checkpointing)return; // Owned checkpoint worker/lease remains the physical owner.
        if(task.running){if(task.call!=null)task.call.cancel();return;}if(task.committed){if(task.checkpointClaim!=null){finishCheckpoint(task,true);return;}if(!task.checkpointFinishRegistered)tasks.remove(task.id,task);return;}
        if(discard(task)){task.state="cancelled";publish(task);finishCheckpoint(task,false);deliver(control,BridgeResult.success(snapshot(task)));}else deliver(control,BridgeResult.failure("MEDIA_ERROR","Owned download files could not be released."));if(task.closed&&task.checkpointClaim==null)tasks.remove(task.id,task);
    }
    private void settled(Task task){budget.release("download:"+task.id);if(task.timer!=null)main.removeCallbacks(task.timer);task.timer=null;task.call=null;if(task.closed&&task.checkpointClaim==null)tasks.remove(task.id,task);try{physicalSettled.accept(task.id);}catch(Exception ignored){/* Observer does not replace native retirement. */}}
    private boolean discard(Task task){if(task.uncertainIO!=null)return false;if(task.resource==null)return true;boolean released=files.discardOwnedPartialSettled(task.resource,task.part!=null&&task.part.exists()?task.part:task.destination);if(released)task.reserved=false;return released;}
    private static boolean canResume(Task task){return task.uncertainIO==null&&(task.loaded==0||task.total>task.loaded&&MizarDownloadPolicy.strongETag(task.etag)!=null);}
    private Map<String,Object> snapshot(Task task){return MizarDeviceFragment.map("state",task.state,"receivedBytes",task.loaded,"totalBytes",task.total<0?null:task.total,"canResume",(task.state.equals("paused")||task.state.equals("running"))&&canResume(task),"errorCode",task.state.equals("failed")?"NETWORK_ERROR":task.state.equals("cancelled")?(task.errorCode==null?"CANCELLED":task.errorCode):null);}
    private void publish(Task task){Map<String,Object> event=snapshot(task);event.put("taskId",task.id);main.post(()->{if(!disposed&&!task.closed)try{emit.accept(event);}catch(Exception ignored){}});}
    private void deliver(BridgeResult.Once reply,Map<String,Object> value){if(reply!=null)main.post(()->reply.complete(value));}
    private Map<String,String> headers(Headers input){Map<String,String> result=new LinkedHashMap<>();for(String name:input.names())if(!name.equalsIgnoreCase("set-cookie"))result.put(name.toLowerCase(Locale.ROOT),android.text.TextUtils.join(", ",input.values(name)));return result;}
    private void saveJournal(Task task)throws Exception{
        if(!files.safeDownloadPartial(task.resource,task.part)||task.part.length()!=task.loaded)throw new IOException();
        FileDescriptor part=Os.open(task.part.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{Os.fsync(part);}finally{try{Os.close(part);}catch(Exception unknown){task.uncertainIO=part;throw new MizarDownloadCheckpoint.Unknown(task);}}
        JSONObject value=new JSONObject();value.put("version",1);value.put("resource",task.resource);value.put("loaded",task.loaded);value.put("total",task.total);value.put("etag",task.etag==null?JSONObject.NULL:task.etag);byte[] bytes=value.toString().getBytes(StandardCharsets.UTF_8);if(bytes.length>4096)throw new IOException();
        File stage=new File(task.part.getParentFile(),"mizar-transfer-"+task.resource+".stage");FileDescriptor fd=Os.open(stage.getPath(),OsConstants.O_WRONLY|OsConstants.O_CREAT|OsConstants.O_EXCL|OsConstants.O_NOFOLLOW,0600);
        try(FileOutputStream output=checkpointOutput(task,fd)){output.write(bytes);output.flush();output.getFD().sync();}
        if(task.journal.exists()&&!files.safeDownloadPartial(task.resource,task.journal))throw new IOException();Os.rename(stage.getPath(),task.journal.getPath());syncDirectory(task.part.getParentFile());
    }
    private void verifyJournal(Task task)throws Exception{
        if(!files.safeDownloadPartial(task.resource,task.part)||!files.safeDownloadPartial(task.resource,task.journal)||task.part.length()!=task.loaded||task.journal.length()>4096)throw new IOException();
        FileDescriptor fd=Os.open(task.journal.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);
        try(InputStream input=checkpointInput(task,fd);ByteArrayOutputStream bytes=new ByteArrayOutputStream()){byte[] buffer=new byte[4096];int count;while((count=input.read(buffer))!=-1){if(bytes.size()+count>4096)throw new IOException();bytes.write(buffer,0,count);}JSONObject value=new JSONObject(new String(bytes.toByteArray(),StandardCharsets.UTF_8));if(value.length()!=5||value.getInt("version")!=1||!value.getString("resource").equals(task.resource)||value.getLong("loaded")!=task.loaded||value.getLong("total")!=task.total||!(task.etag==null?value.isNull("etag"):value.getString("etag").equals(task.etag)))throw new IOException();}
    }
    private boolean removeJournal(Task task){try{if(task.journal.exists()&&(!files.safeDownloadPartial(task.resource,task.journal)||!task.journal.delete()))return false;syncDirectory(task.part.getParentFile());return true;}catch(Exception error){if(unknownClose(error))task.uncertainIO=error;return false;}}
    private void syncDirectory(File directory)throws Exception{FileDescriptor fd=Os.open(directory.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{if(!OsConstants.S_ISDIR(Os.fstat(fd).st_mode))throw new IOException("Not a directory");Os.fsync(fd);}finally{try{Os.close(fd);}catch(Exception unknown){throw new MizarDownloadCheckpoint.Unknown(fd);}}}
    private void checkpointReleased(Task task){List<BridgeResult.Once> waiting;synchronized(task){waiting=new ArrayList<>(task.checkpointReleaseWaiters);task.checkpointReleaseWaiters.clear();}for(BridgeResult.Once reply:waiting)deliver(reply,BridgeResult.success(null));}
    private void finishCheckpoint(Task task,boolean downloaded){MizarDownloadCheckpoint.Claim claim;boolean register;synchronized(task){claim=task.checkpointClaim;if(claim==null)return;register=!task.checkpointFinishRegistered;task.checkpointFinishRegistered=true;}claim.finish(downloaded,register?()->{synchronized(task){task.checkpointClaim=null;task.checkpointFinishRegistered=false;checkpointReleased(task);if(task.closed)tasks.remove(task.id,task);}}:null);}
    private static boolean unknownClose(Throwable failure){if(failure==null)return false;if(failure instanceof MizarDownloadCheckpoint.Unknown)return true;for(Throwable suppressed:failure.getSuppressed())if(unknownClose(suppressed))return true;return unknownClose(failure.getCause());}
    /** A rejected preflight with no real I/O is different from an interrupted
     * callback whose original descriptors are still retained. */
    boolean physicalSettledNow(String id){Task task=tasks.get(id);if(task==null)return true;synchronized(task){return !task.running&&task.uncertainIO==null&&!task.checkpointing;}}
    void dispose(){disposed=true;if(checkpoints!=null)checkpoints.dispose();for(Task task:tasks.values()){task.closed=true;stop(task,false,null);}}
}
