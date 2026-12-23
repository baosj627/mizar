package org.mizar.playground;

import android.app.job.*;
import android.content.*;
import android.net.*;
import android.os.*;
import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.BooleanSupplier;
import okhttp3.OkHttpClient;
import org.json.*;

/** Application/JobService owner, never a Fragment or JS timer. Jobs are GET
 * only. No URL/credentials survive a process and no stop requests a replay. */
final class MizarBackgroundDownload {
    private static MizarBackgroundDownload instance;
    static synchronized MizarBackgroundDownload instance(Context context){if(instance==null)instance=new MizarBackgroundDownload(context.getApplicationContext());return instance;}
    static boolean available(Context context){return Build.VERSION.SDK_INT>=34&&context!=null&&MizarSecureStorage.backgroundAvailable();}
    private final Context context;private final ExecutorService io=Executors.newSingleThreadExecutor();private final Handler main=new Handler(Looper.getMainLooper());
    private final Map<String,Live> live=new HashMap<>();private final Map<String,Map<String,Object>> records=new LinkedHashMap<>();
    private final Set<Object> unknown=Collections.newSetFromMap(new IdentityHashMap<>());
    private final OkHttpClient client=MizarTransferService.secureDownloadClient();private final MizarTransferBudget budget=new MizarTransferBudget();
    private ManagedMediaStore store;private String epoch,productHash,slot;private byte[] table;private boolean loaded;
    private static final String JOB_NAMESPACE="mizar-background-download-v1";
    private static final class Live {
        String id;int jobId;Map<String,Object> row;JSONObject request;Files files;MizarResumableDownload engine;
        boolean started,settled,finalized,stopping,abandoned;Map<String,Object> answer;MizarBackgroundDownloadJob service;JobParameters params;List<BridgeResult.Once> cancelReplies=new ArrayList<>();
    }
    private static final class Failure extends IOException {final String code;Failure(String code){this.code=code;}}
    private MizarBackgroundDownload(Context context){this.context=context;}
    private JobScheduler scheduler(){return ((JobScheduler)context.getSystemService(Context.JOB_SCHEDULER_SERVICE)).forNamespace(JOB_NAMESPACE);}
    void invoke(String action,String json,MizarDeviceFragment destination,BooleanSupplier active,BooleanSupplier foreground,BridgeResult.Once reply){
        try{io.execute(()->{try{
            if(!available(context))throw new Failure("UNSUPPORTED");if(!unknown.isEmpty())throw new Failure("RESOURCE_EXHAUSTED");
            if(!MizarSecureStoragePolicy.validWire(json,32768))throw new Failure("INVALID_ARGUMENT");Map<String,Object> args=MizarDownloadCheckpointNative.object(new JSONObject(json));
            String namespace=MizarSecureStoragePolicy.namespace(args.get("namespace") instanceof String?(String)args.get("namespace"):null);
            if(!"abandonBackgroundDownload".equals(action)&&!active.getAsBoolean())throw new Failure("CANCELLED");load();authenticate();
            if("getBackgroundDownloadCapabilities".equals(action)){if(args.size()!=1)throw new Failure("INVALID_ARGUMENT");reply.complete(BridgeResult.success(MizarBackgroundDownloadPolicy.capabilities()));return;}
            if("startBackgroundDownload".equals(action)){start(args,namespace,active,foreground,reply);return;}
            if(args.size()!=3||!args.keySet().containsAll(Arrays.asList("namespace","token","bindingId")))throw new Failure("INVALID_ARGUMENT");
            String binding=MizarBackgroundDownloadPolicy.binding(args.get("bindingId")),id=MizarBackgroundDownloadPolicy.tokenId(args.get("token")),token=(String)args.get("token");Map<String,Object> row=records.get(id);
            if(row==null||!MizarBackgroundDownloadPolicy.authenticated(row,namespace,binding,token))throw new Failure("INVALID_ARGUMENT");
            Live current=live.get(id);
            if("queryBackgroundDownload".equals(action)){reply.complete(BridgeResult.success(MizarBackgroundDownloadPolicy.receipt(row,token)));return;}
            if("cancelBackgroundDownload".equals(action)||"abandonBackgroundDownload".equals(action)){
                if(current!=null){current.abandoned|="abandonBackgroundDownload".equals(action);cancel(current,reply,token);return;}
                if("abandonBackgroundDownload".equals(action)){remove(row);reply.complete(BridgeResult.success(null));return;}
                reply.complete(BridgeResult.success(MizarBackgroundDownloadPolicy.receipt(row,token)));return;
            }
            if("claimBackgroundDownload".equals(action)){if(destination==null||!foreground.getAsBoolean()||current==null||!"succeeded".equals(row.get("state"))||!current.settled)throw new Failure("INVALID_ARGUMENT");claim(current,destination,active,foreground,reply);return;}
            if("releaseBackgroundDownload".equals(action)){if(current!=null){if(!current.settled&&current.started||MizarBackgroundDownloadPolicy.active((String)row.get("state")))throw new Failure("RESOURCE_EXHAUSTED");if(!current.files.release())throw new Failure("MEDIA_ERROR");current.engine.dispose();live.remove(id);}remove(row);reply.complete(BridgeResult.success(null));return;}
            throw new Failure("UNSUPPORTED");
        }catch(MizarSecureStorage.BackgroundUnknown|MizarDownloadCheckpoint.Unknown error){unknown.add(error);reply.complete(BridgeResult.failure("STORAGE_ERROR","Actual background task retirement is unknown; quota is retained."));}
        catch(Failure error){reply.complete(BridgeResult.failure(error.code,"Owned background download did not complete."));}
        catch(Exception error){reply.complete(BridgeResult.failure("STORAGE_ERROR","Background table/request was not authenticated; no replay or plaintext fallback."));}});}catch(RuntimeException rejected){reply.complete(BridgeResult.failure("SYSTEM_ERROR","Background worker is unavailable."));}
    }
    private void load()throws Exception{
        if(loaded)return;store=MizarManagedMedia.checkpointStore(context.getCacheDir());epoch=store.processEpoch();productHash=MizarBackgroundDownloadPolicy.hash(context.getPackageName());slot=MizarBackgroundDownloadPolicy.hash("MIZAR-BACKGROUND-PRODUCT-1\n"+context.getPackageName());
        table=MizarSecureStorage.backgroundRecord(context,slot,null,null,false);
        if(table!=null){String json=new String(table,StandardCharsets.UTF_8);if(!MizarSecureStoragePolicy.validWire(json,65536))throw new Failure("STORAGE_ERROR");JSONObject object=new JSONObject(json);if(object.length()!=3||object.getInt("version")!=1||!productHash.equals(object.getString("productHash")))throw new Failure("STORAGE_ERROR");JSONArray rows=object.getJSONArray("records");if(rows.length()>MizarBackgroundDownloadPolicy.MAX_RECORDS)throw new Failure("STORAGE_ERROR");for(int index=0;index<rows.length();index++){Map<String,Object> row=MizarDownloadCheckpointNative.object(rows.getJSONObject(index));MizarBackgroundDownloadPolicy.validate(row,productHash);if(records.put((String)row.get("id"),row)!=null)throw new Failure("STORAGE_ERROR");}}
        // Original v1 media recovery holds an actual process file lock and
        // performs exact cleanup. A new epoch never authorizes networking.
        boolean changed=false;for(Map<String,Object> row:records.values())if(!epoch.equals(row.get("epoch"))&&!Boolean.TRUE.equals(row.get("interrupted"))){
            if(!store.isOwnerFullyRetired((String)row.get("ownerId")))throw new Failure("MEDIA_ERROR");row.put("state","failed");row.put("errorCode","CANCELLED");row.put("interrupted",true);row.put("revision",((Number)row.get("revision")).longValue()+1);changed=true;
        }if(changed)save();loaded=true;
    }
    private void save()throws Exception{List<Map<String,Object>> rows=new ArrayList<>(records.values());for(Map<String,Object> row:rows)MizarBackgroundDownloadPolicy.validate(row,productHash);byte[] next=new JSONObject(MizarBackgroundDownloadPolicy.map("version",1,"productHash",productHash,"records",rows)).toString().getBytes(StandardCharsets.UTF_8);if(next.length>65536)throw new Failure("RESOURCE_EXHAUSTED");MizarSecureStorage.backgroundRecord(context,slot,table,next,true);if(table!=null)Arrays.fill(table,(byte)0);table=next;}
    private void authenticate()throws Exception{byte[] actual=MizarSecureStorage.backgroundRecord(context,slot,null,null,false);try{if(!Arrays.equals(actual,table))throw new Failure("STORAGE_ERROR");}finally{if(actual!=null)Arrays.fill(actual,(byte)0);}}
    private void remove(Map<String,Object> row)throws Exception{String id=(String)row.get("id");records.remove(id);try{save();}catch(Exception error){records.put(id,row);throw error;}}
    private void start(Map<String,Object> args,String namespace,BooleanSupplier active,BooleanSupplier foreground,BridgeResult.Once reply)throws Exception{
        if(args.size()!=4||!args.keySet().containsAll(Arrays.asList("namespace","bindingId","userInitiated","request"))||!Boolean.TRUE.equals(args.get("userInitiated"))||!(args.get("request") instanceof Map))throw new Failure("INVALID_ARGUMENT");
        if(!foreground.getAsBoolean())throw new Failure("PERMISSION_DENIED");if(records.size()>=16||live.values().stream().filter(value->!value.settled).count()>=4)throw new Failure("RESOURCE_EXHAUSTED");
        @SuppressWarnings("unchecked") Map<String,Object> raw=(Map<String,Object>)args.get("request");MizarDownloadCheckpoint.Request parsed=MizarResumableDownload.checkpointRequest(raw);
        String binding=MizarBackgroundDownloadPolicy.binding(args.get("bindingId")),id=UUID.randomUUID().toString();byte[] secret=new byte[32];new SecureRandom().nextBytes(secret);StringBuilder code=new StringBuilder();for(byte item:secret)code.append(String.format(Locale.ROOT,"%02x",item&255));Arrays.fill(secret,(byte)0);String token="bd1."+id+"."+code;
        if(records.containsKey(id))throw new Failure("RESOURCE_EXHAUSTED");Live current=new Live();current.id=id;current.request=new JSONObject(raw);current.files=new Files(context,store.owner(),current);
        current.row=MizarBackgroundDownloadPolicy.map("id",id,"tokenHash",MizarBackgroundDownloadPolicy.hash(token),"namespaceHash",MizarBackgroundDownloadPolicy.hash(namespace),"bindingHash",MizarBackgroundDownloadPolicy.hash(binding),"productHash",productHash,"epoch",epoch,"ownerId",current.files.owner.ownerId(),"resourceId",null,"state","scheduled","receivedBytes",0L,"totalBytes",null,"maximumBytes",parsed.maximum,"errorCode",null,"interrupted",false,"revision",0L,"fileHash",null,"fileInode",null,"fileDevice",null);
        current.engine=new MizarResumableDownload(current.files,client,budget,event->io.execute(()->{if(current.settled)return;if(event.get("receivedBytes") instanceof Number)current.row.put("receivedBytes",event.get("receivedBytes"));if(event.containsKey("totalBytes"))current.row.put("totalBytes",event.get("totalBytes"));}),ignored->io.execute(()->{current.settled=true;finish(current);}));
        records.put(id,current.row);live.put(id,current);save();
        try{
            if(!active.getAsBoolean()||!foreground.getAsBoolean())throw new Failure("CANCELLED");Set<Integer> used=new HashSet<>();for(JobInfo pending:scheduler().getAllPendingJobs())used.add(pending.getId());do{current.jobId=new SecureRandom().nextInt(Integer.MAX_VALUE-1)+1;}while(used.contains(current.jobId));
            PersistableBundle extras=new PersistableBundle();extras.putString("taskId",id);extras.putString("epoch",epoch);
            JobInfo info=new JobInfo.Builder(current.jobId,new ComponentName(context,MizarBackgroundDownloadJob.class)).setUserInitiated(true).setRequiredNetworkType(JobInfo.NETWORK_TYPE_ANY).setEstimatedNetworkBytes(parsed.maximum,0).setRequiresStorageNotLow(true).setExtras(extras).build();
            if(scheduler().schedule(info)!=JobScheduler.RESULT_SUCCESS)throw new Failure("SYSTEM_ERROR");
            if(!active.getAsBoolean()){current.abandoned=true;cancel(current,null,token);throw new Failure("CANCELLED");}
            reply.complete(BridgeResult.success(MizarBackgroundDownloadPolicy.receipt(current.row,token)));
        }catch(Exception error){if(!current.started){scheduler().cancel(current.jobId);if(current.files.release()){live.remove(id);remove(current.row);}else{current.row.put("state","unknown");current.row.put("errorCode","MEDIA_ERROR");save();}}throw error;}
    }
    void onStart(MizarBackgroundDownloadJob service,JobParameters params){io.execute(()->{try{
        String id=params.getExtras().getString("taskId"),generation=params.getExtras().getString("epoch");Live current=live.get(id);
        if(current==null||!epoch.equals(generation)||current.started||current.stopping){main.post(()->service.jobFinished(params,false));return;}
        current.started=true;current.service=service;current.params=params;current.row.put("state","running");save();JSONObject args=new JSONObject(current.request.toString()).put("taskId",id);
        current.engine.invoke("runDownloadTask",args,new BridgeResult.Once(value->io.execute(()->{current.answer=value;
            // A success callback precedes Response.close in the original engine.
            // Only a rejected preflight can have no physical attempt to settle.
            if(value.containsKey("error")&&current.engine.physicalSettledNow(id))current.settled=true;finish(current);})));current.request=null;
    }catch(Exception error){unknown.add(error);main.post(()->service.jobFinished(params,false));}});}
    void onStop(JobParameters params){io.execute(()->{Live current=live.get(params.getExtras().getString("taskId"));if(current==null)return;current.service=null;current.params=null;try{cancel(current,null,null);}catch(Exception error){unknown.add(error);}});}
    void cancelFromNotification(String id,String generation,Runnable receiverFinished){try{io.execute(()->{try{Live current=live.get(id);if(current==null||!epoch.equals(generation))return;cancel(current,null,null);}catch(Exception error){unknown.add(error);}finally{receiverFinished.run();}});}catch(RuntimeException error){receiverFinished.run();}}
    private void cancel(Live current,BridgeResult.Once reply,String token)throws Exception{
        if(current.settled){if(reply!=null)reply.complete(BridgeResult.success(MizarBackgroundDownloadPolicy.receipt(current.row,token)));if(current.abandoned){if(!current.files.release())throw new Failure("MEDIA_ERROR");current.engine.dispose();live.remove(current.id);remove(current.row);}return;}
        if(reply!=null){if(current.cancelReplies.size()>=16)throw new Failure("RESOURCE_EXHAUSTED");current.cancelReplies.add(new BridgeResult.Once(value->reply.complete(value.containsKey("error")?value:BridgeResult.success(MizarBackgroundDownloadPolicy.receipt(current.row,token)))));}
        if(current.stopping)return;current.stopping=true;current.row.put("state","cancelling");current.row.put("errorCode","CANCELLED");save();scheduler().cancel(current.jobId);
        if(!current.started){current.settled=true;current.answer=BridgeResult.failure("CANCELLED","Queued job was explicitly cancelled.");finish(current);return;}
        current.engine.invoke("cancelDownloadTask",object("taskId",current.id),new BridgeResult.Once(value->{/* The original attempt + actual settle barrier finalize this owner. */}));
    }
    private void finish(Live current){if(current.finalized||!current.settled||current.answer==null)return;if(!unknown.isEmpty())return;try{
        Map<String,Object> row=current.row;Object response=current.answer.get("data"),failure=current.answer.get("error");
        if(failure==null&&response instanceof Map&&!current.stopping){@SuppressWarnings("unchecked")Map<String,Object> result=(Map<String,Object>)response;File file=current.files.committed();MizarDownloadCheckpoint.Identity identity=new MizarDownloadCheckpointNative.IO().identity(file);String digest=digest(file,identity);
            row.put("receivedBytes",identity.size);row.put("totalBytes",identity.size);row.put("fileHash",digest);row.put("fileInode",identity.inode);row.put("fileDevice",identity.device);row.put("state","succeeded");row.put("errorCode",null);
        }else{if(!current.files.release())throw new Failure("MEDIA_ERROR");String code=failure instanceof Map&&((Map<?,?>)failure).get("code") instanceof String?(String)((Map<?,?>)failure).get("code"):"NETWORK_ERROR";row.put("state",current.stopping?"cancelled":"failed");row.put("errorCode",Arrays.asList("CANCELLED","TIMEOUT","NETWORK_ERROR","MEDIA_ERROR","RESOURCE_EXHAUSTED").contains(code)?code:"NETWORK_ERROR");}
        row.put("revision",((Number)row.get("revision")).longValue()+1);save();current.finalized=true;current.engine.dispose();current.request=null;
        MizarBackgroundDownloadJob service=current.service;JobParameters params=current.params;current.service=null;current.params=null;if(service!=null&&params!=null)main.post(()->service.jobFinished(params,false));
        for(BridgeResult.Once waiting:current.cancelReplies)waiting.complete(BridgeResult.success(null));current.cancelReplies.clear();
        if(current.abandoned){if(!current.files.release())throw new Failure("MEDIA_ERROR");live.remove(current.id);remove(row);}
    }catch(Exception error){unknown.add(error);current.row.put("state","unknown");current.row.put("errorCode","MEDIA_ERROR");for(BridgeResult.Once waiting:current.cancelReplies)waiting.complete(BridgeResult.failure("MEDIA_ERROR","Background physical cleanup is unknown; quota retained."));current.cancelReplies.clear();}}
    private void claim(Live current,MizarDeviceFragment destination,BooleanSupplier active,BooleanSupplier foreground,BridgeResult.Once reply)throws Exception{
        File source=current.files.committed();MizarDownloadCheckpointNative.IO access=new MizarDownloadCheckpointNative.IO();MizarDownloadCheckpoint.Identity identity=access.identity(source);
        if(!identity.inode.equals(current.row.get("fileInode"))||!identity.device.equals(current.row.get("fileDevice"))||identity.size!=((Number)current.row.get("receivedBytes")).longValue()||!digest(source,identity).equals(current.row.get("fileHash")))throw new Failure("MEDIA_ERROR");
        String id=UUID.randomUUID().toString();if(!active.getAsBoolean()||!foreground.getAsBoolean())throw new Failure("CANCELLED");if(!destination.reserveDownload(id,identity.size))throw new Failure("RESOURCE_EXHAUSTED");File target=new File(destination.ownedDirectory(),"mizar-transfer-"+id+".bin");boolean sourceRetired=false,sourceRetirementUnknown=false;
        try{
            MessageDigest copiedHash=MessageDigest.getInstance("SHA-256");
            try(MizarDownloadCheckpoint.Source input=access.read(source,identity);MizarDownloadCheckpoint.Destination output=access.writeExclusive(target)){byte[] buffer=new byte[32768];long copied=0;int count;while((count=input.stream().read(buffer))!=-1){if(!active.getAsBoolean()||!foreground.getAsBoolean())throw new Failure("CANCELLED");if(count>identity.size-copied)throw new Failure("MEDIA_ERROR");output.stream().write(buffer,0,count);copiedHash.update(buffer,0,count);copied+=count;}if(copied!=identity.size||!hex(copiedHash.digest()).equals(current.row.get("fileHash")))throw new Failure("MEDIA_ERROR");output.sync();}
            MizarDownloadCheckpoint.Identity after=access.identity(source);if(!after.inode.equals(identity.inode)||!after.device.equals(identity.device)||after.size!=identity.size)throw new Failure("MEDIA_ERROR");
            if(!active.getAsBoolean()||!foreground.getAsBoolean()||!destination.registerDownload(id,target))throw new Failure("CANCELLED");
            if(!current.files.release()){sourceRetirementUnknown=true;throw new Failure("MEDIA_ERROR");}sourceRetired=true;current.row.put("state","claimed");current.row.put("revision",((Number)current.row.get("revision")).longValue()+1);save();live.remove(current.id);
            @SuppressWarnings("unchecked")Map<String,Object> answer=(Map<String,Object>)current.answer.get("data");Map<String,Object> result=new LinkedHashMap<>(answer);@SuppressWarnings("unchecked")Map<String,Object> file=new LinkedHashMap<>((Map<String,Object>)answer.get("file"));file.put("id",id);file.put("path",Uri.fromFile(target).toString());file.put("name",target.getName());result.put("file",file);reply.complete(BridgeResult.success(result));
        }catch(Exception error){if(!destination.discardOwnedPartialSettled(id,target))unknown.add(destination);if(sourceRetired||sourceRetirementUnknown){unknown.add(current);current.row.put("state","unknown");current.row.put("errorCode","MEDIA_ERROR");}throw error;}
    }
    private static String digest(File file,MizarDownloadCheckpoint.Identity identity)throws Exception{MessageDigest hash=MessageDigest.getInstance("SHA-256");MizarDownloadCheckpointNative.IO io=new MizarDownloadCheckpointNative.IO();try(MizarDownloadCheckpoint.Source source=io.read(file,identity)){byte[] buffer=new byte[32768];long total=0;int count;while((count=source.stream().read(buffer))!=-1){if(count>identity.size-total)throw new IOException();hash.update(buffer,0,count);total+=count;}if(total!=identity.size)throw new IOException();}MizarDownloadCheckpoint.Identity after=io.identity(file);if(!after.inode.equals(identity.inode)||!after.device.equals(identity.device)||after.size!=identity.size)throw new IOException();return hex(hash.digest());}
    private static String hex(byte[] digest){StringBuilder result=new StringBuilder();for(byte item:digest)result.append(String.format(Locale.ROOT,"%02x",item&255));return result.toString();}
    private static JSONObject object(Object...fields){try{return new JSONObject(MizarBackgroundDownloadPolicy.map(fields));}catch(Exception error){throw new IllegalStateException(error);}}
    private final class Files implements MizarResumableDownload.Files {
        final Context application;final ManagedMediaStore.Owner owner;final Live task;String resource;File output;
        Files(Context context,ManagedMediaStore.Owner owner,Live task){application=context;this.owner=owner;this.task=task;}
        public Context context(){return application;}public boolean checkpointActive(){return false;}public File ownedDirectory(){return owner.directory();}
        public boolean reserveDownload(String id,long bytes){if(resource!=null||!owner.reserve(id,bytes))return false;resource=id;task.row.put("resourceId",id);try{save();return true;}catch(Exception error){unknown.add(error);return false;}}
        public boolean registerDownload(String id,File file){if(!id.equals(resource)||!owner.commit(id,file))return false;output=file;return true;}
        public boolean safeDownloadPartial(String id,File file){return id.equals(resource)&&owner.safeFile(id,file);}
        public boolean discardOwnedPartialSettled(String id,File file){return id.equals(resource)&&owner.release(id);}
        File committed()throws IOException{if(output==null||resource==null||!owner.safeFile(resource,output))throw new IOException();return output;}
        boolean release(){return resource==null||owner.release(resource);}
    }
}
