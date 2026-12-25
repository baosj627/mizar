package org.mizar.playground;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.*;
import java.util.*;
import java.util.concurrent.*;
import java.util.function.Consumer;

/** Native-only checkpoint coordinator. Paths, tokens and marker metadata never
 * grant file access: every adoption authenticates the fixed OS-vault purpose.
 * The ordinary engine keeps its transport and exact entity/range policy. */
final class MizarDownloadCheckpoint {
    static final List<String> OPERATIONS=Collections.unmodifiableList(Arrays.asList("getDownloadCheckpointCapabilities","saveDownloadCheckpoint","restoreDownloadCheckpoint","releaseDownloadCheckpoint","cancelDownloadCheckpointOperation"));
    static final long FILE_BYTES=50L*1024*1024,METADATA_BYTES=16384,MAX_TTL=3600000;
    static final String SOURCE="android-owned-checkpoint";
    static final class Failure extends IOException { final String code;Failure(String code){super("Owned checkpoint did not complete.");this.code=code;} }
    /** Real close/unlink/provider retirement unknown: caller must keep the
     * original job, objects and physical slot, not manufacture an error ACK. */
    static final class Unknown extends IOException { final Object obligation;Unknown(){this(null);}Unknown(Object obligation){super("Checkpoint physical retirement is unknown.");this.obligation=obligation;} }
    static final class Identity {final String inode,device;final long size;Identity(String inode,String device,long size){this.inode=inode;this.device=device;this.size=size;}}
    interface Source extends Closeable { InputStream stream();Identity identity(); }
    interface Destination extends Closeable { OutputStream stream();Identity identity();void sync()throws IOException; }
    interface IO {
        Identity identity(File file)throws IOException;
        Source read(File file,Identity expected)throws IOException;
        Destination writeExclusive(File file)throws IOException;
        void syncDirectory(File directory)throws IOException;
        boolean absent(File file)throws IOException;
    }
    interface Vault {
        boolean available();
        Map<String,Object> get(String namespaceHash,String checkpointId)throws IOException;
        List<Map<String,Object>> list(String namespaceHash)throws IOException;
        void put(String namespace,String checkpointId,Map<String,Object> record)throws IOException;
        void remove(String namespaceHash,String checkpointId)throws IOException;
        void markRetiring(String namespaceHash,String checkpointId,long expectedRevision)throws IOException;
    }
    static final class Request {
        final String url;final Map<String,String> headers;final long maximum,timeout;final boolean insecure;
        Request(String url,Map<String,String> headers,long maximum,long timeout,boolean insecure){this.url=url;this.headers=Collections.unmodifiableMap(new LinkedHashMap<>(headers));this.maximum=maximum;this.timeout=timeout;this.insecure=insecure;}
    }
    interface Paused {
        boolean active();
        File part();String ownerId();long received();long total();String etag();Request request();
        /** ACK only after original prefix AND journal physically retired. */
        boolean retire()throws IOException;
        boolean unpin();
    }
    interface Restored {
        String taskId();String ownerId();String resourceId();File part();
        /** Actual normal-owned prefix/journal creation, then paused task attach. */
        void attach(long received,long total,String etag,Claim claim)throws IOException;
        boolean discard()throws IOException;
        default void retired(){}
    }
    interface Host {
        boolean active();String productId();ManagedMediaStore store()throws IOException;
        Paused pinPaused(String taskId)throws IOException;
        Restored prepareRestore(String taskId,Request request)throws IOException;
        Request request(Map<String,Object> wire)throws IOException;
    }
    static final class Claim {
        final MizarDownloadCheckpoint coordinator;final String namespace,namespaceHash,id,taskId;final ManagedMediaStore.Owner owner;Map<String,Object> record;boolean finishing,finished;final List<Runnable> callbacks=new ArrayList<>();
        Claim(MizarDownloadCheckpoint c,String namespace,String nsHash,String id,String taskId,ManagedMediaStore.Owner owner,Map<String,Object> record){coordinator=c;this.namespace=namespace;namespaceHash=nsHash;this.id=id;this.taskId=taskId;this.owner=owner;this.record=record;}
        /** Only ordinary engine's true physical completion calls this. */
        void finish(boolean downloaded,Runnable actualRetired){coordinator.finishClaim(this,downloaded,actualRetired);}
        void finishNow(boolean downloaded)throws Exception{synchronized(this){if(finished)return;if(finishing)throw new Unknown(this);finishing=true;}coordinator.performClaim(this,downloaded);coordinator.claimFinished(this);}
    }
    private static final ExecutorService WORK=Executors.newFixedThreadPool(4,r->{Thread t=new Thread(r,"mizar-checkpoint");t.setDaemon(true);return t;});
    private static final Set<Job> PHYSICAL=Collections.newSetFromMap(new IdentityHashMap<>());
    private static final Deque<CleanupWork> CLEANUP_QUEUE=new ArrayDeque<>();
    private static final class CleanupWork {final Job job;final Runnable work;CleanupWork(Job job,Runnable work){this.job=job;this.work=work;}}
    private static final Object[] GATES=new Object[64];static{for(int i=0;i<GATES.length;i++)GATES[i]=new Object();}
    private static Object gate(String namespaceHash,String id){return GATES[(namespaceHash+id).hashCode()&63];}
    private static final class Job {
        final MizarDownloadCheckpoint owner;final String requestId,namespace,namespaceHash;final long deadline;volatile boolean cancelled;boolean unknown,cleanupOnly;Paused paused;Restored restored;ManagedMediaStore.Owner durable;String id;Map<String,Object> record;boolean prepared,retired,ready;Source heldSource;Destination heldDestination;Identity targetIdentity;File target;Exception uncertain;ManagedMediaStore.Owner maintenanceOwner;
        Job(MizarDownloadCheckpoint owner,String id,String ns,long timeout){this.owner=owner;requestId=id;namespace=ns;namespaceHash=hash(ns);deadline=System.nanoTime()+TimeUnit.MILLISECONDS.toNanos(timeout);}
    }
    private final Host host;private final IO io;private final Vault vault;private final Map<String,Job> pending=new HashMap<>();private volatile boolean disposed;
    MizarDownloadCheckpoint(Host host,IO io,Vault vault){this.host=host;this.io=io;this.vault=vault;}
    void invoke(String action,Map<String,Object> args,Consumer<Map<String,Object>> callback){
        Job job;
        try{
            Map<String,Object> wire=new LinkedHashMap<>(args);String namespace=MizarSecureStoragePolicy.namespace(text(wire,"namespace",1024));String requestId=text(wire,"requestId",160);if(!requestId.matches("[A-Za-z0-9_.:-]{1,160}"))throw new Failure("INVALID_ARGUMENT");
            if(action.equals("cancelDownloadCheckpointOperation")){exact(wire,"namespace","requestId");Job original;synchronized(pending){original=pending.get(requestId);if(original!=null&&!original.namespace.equals(namespace))throw new Failure("INVALID_ARGUMENT");if(original!=null)original.cancelled=true;}callback.accept(BridgeResult.success(map("requested",original!=null)));return;}
            long timeout=integer(wire,"timeout",1,120000);job=new Job(this,requestId,namespace,timeout);job.cleanupOnly=action.equals("releaseDownloadCheckpoint");
            synchronized(PHYSICAL){if(PHYSICAL.size()>=4)throw new Failure("RESOURCE_EXHAUSTED");synchronized(pending){if(pending.containsKey(requestId))throw new Failure("INVALID_ARGUMENT");pending.put(requestId,job);}PHYSICAL.add(job);}
            try{WORK.execute(()->work(action,wire,job,callback));}catch(RuntimeException failure){retireSlot(job);throw new Failure("SYSTEM_ERROR");}
        }catch(Exception failure){callback.accept(BridgeResult.failure(code(failure),"Owned checkpoint could not start; retained files were not reset."));}
    }
    private void work(String action,Map<String,Object> args,Job job,Consumer<Map<String,Object>> callback){
        Object result=null;Exception failure=null;
        try{
            check(job);if(!vault.available())throw new Failure("UNSUPPORTED");
            if(action.equals("getDownloadCheckpointCapabilities")){exact(args,"namespace","requestId","timeout");host.store();vault.list(job.namespaceHash);maintenance(job);check(job);result=map("requestId",job.requestId,"capabilities",map("version",1,"save",true,"restore",true,"release",true,"source",SOURCE,"scope","process-restart","authentication","os-vault","background",false,"maxCheckpoints",16,"maxFileBytes",FILE_BYTES,"metadataReservationBytes",METADATA_BYTES,"defaultTtlMs",900000,"maxTtlMs",MAX_TTL,"maxPhysicalTasks",4));}
            else if(action.equals("saveDownloadCheckpoint"))result=save(job,args);
            else if(action.equals("restoreDownloadCheckpoint"))result=restore(job,args);
            else if(action.equals("releaseDownloadCheckpoint")){exact(args,"namespace","requestId","timeout","token");release(job,token(args));}
            else throw new Failure("UNSUPPORTED");
            if(!job.cleanupOnly)check(job); // Successful exact cleanup is a physical receipt even if the consumer stopped waiting.
        }catch(Exception error){failure=error;}
        if(failure instanceof Unknown)job.unknown=true;
        if(failure!=null&&!job.unknown)try{cleanup(job);}catch(Exception physical){failure=physical;job.unknown=true;}
        if(job.paused!=null&&!job.unknown&&!job.paused.unpin()){job.unknown=true;failure=new Unknown(job.paused);}
        if(failure instanceof Unknown)job.unknown=true;
        if(job.unknown){job.uncertain=failure;return;} // Original strong job/FD/owner obligation remains.
        retireSlot(job);callback.accept(failure==null?BridgeResult.success(result):BridgeResult.failure(code(failure),"Owned checkpoint did not complete; no credential replay or plaintext fallback."));
    }
    private Object save(Job job,Map<String,Object> args)throws Exception{
        exact(args,"namespace","requestId","timeout","taskId","bindingId","ttlMs");String binding=binding(args);long ttl=integer(args,"ttlMs",1000,MAX_TTL);job.paused=host.pinPaused(text(args,"taskId",256));Paused source=job.paused;Request request=source.request();
        if(source.received()<1||source.received()>=source.total()||source.total()>request.maximum||MizarDownloadPolicy.strongETag(source.etag())==null)throw new Failure("INVALID_ARGUMENT");
        maintenance(job);if(vault.list(job.namespaceHash).size()>=16)throw new Failure("RESOURCE_EXHAUSTED");check(job);job.id=UUID.randomUUID().toString();job.durable=host.store().createCheckpointOwner(job.namespaceHash);if(!job.durable.reserve(job.id,request.maximum+METADATA_BYTES))throw new Failure("RESOURCE_EXHAUSTED");
        File target=new File(job.durable.directory(),"mizar-transfer-"+job.id+".part");Identity before=io.identity(source.part());if(before.size!=source.received())throw new Failure("MEDIA_ERROR");String prefix=copy(job,source.part(),before,target,source.received());verifyTarget(job);if(!job.durable.commit(job.id,target))throw new Failure("MEDIA_ERROR");Identity identity=io.identity(target);if(identity.size!=source.received())throw new Failure("MEDIA_ERROR");
        byte[] random=new byte[32];new SecureRandom().nextBytes(random);String secret="dc1."+encodeToken(random);Arrays.fill(random,(byte)0);long created=System.currentTimeMillis();
        job.record=map("format","MIZAR-DOWNLOAD-CHECKPOINT-2","checkpointId",job.id,"namespaceHash",job.namespaceHash,"productHash",hash(host.productId()),"ownerId",job.durable.ownerId(),"resourceId",job.id,"bindingHash",hash(binding),"urlHash",hash(request.url),"headersHash",headersHash(request.headers),"hadCredentials",credentials(request.headers),"maximumBytes",request.maximum,"receivedBytes",source.received(),"totalBytes",source.total(),"strongETag",source.etag(),"prefixHash",prefix,"fileInode",identity.inode,"fileDevice",identity.device,"createdAt",created,"expiresAt",created+ttl,"chargedBytes",request.maximum+METADATA_BYTES,"tokenHash",hash(secret),"state","preparing","claimEpoch",null,"claimOwnerId",null,"claimResourceId",null,"revision",0L);
        ManagedMediaStore.validateCheckpointRecord(job.record,job.namespaceHash,job.id);check(job);vault.put(job.namespace,job.id,job.record);job.prepared=true;check(job);
        if(!source.retire())throw new Unknown();job.retired=true;check(job);job.record.put("state","ready");job.record.put("revision",1L);vault.put(job.namespace,job.id,job.record);job.ready=true;
        if(!job.durable.closeCheckpointLease())throw new Unknown();job.durable=null;check(job);
        return map("requestId",job.requestId,"checkpoint",map("token",secret,"expiresAt",created+ttl,"receivedBytes",source.received(),"totalBytes",source.total(),"maxBytes",request.maximum,"source",SOURCE));
    }
    private Object restore(Job job,Map<String,Object> args)throws Exception{
        exact(args,"namespace","requestId","timeout","taskId","token","bindingId","request","refreshCredentials");String secret=token(args),binding=binding(args),taskId=text(args,"taskId",256);Object refresh=args.get("refreshCredentials");if(!(refresh instanceof Boolean)||!(args.get("request") instanceof Map))throw new Failure("INVALID_ARGUMENT");Request request=host.request(cast(args.get("request")));
        Map<String,Object> initial=find(job,secret);job.id=(String)initial.get("checkpointId");synchronized(gate(job.namespaceHash,job.id)){
            check(job);Map<String,Object> record=authenticated(job.namespaceHash,job.id);verifyToken(record,secret);if(!hash(host.productId()).equals(record.get("productHash"))||!hash(binding).equals(record.get("bindingHash"))||!hash(request.url).equals(record.get("urlHash"))||!headersHash(request.headers).equals(record.get("headersHash"))||request.maximum!=((Number)record.get("maximumBytes")).longValue()||credentials(request.headers)&&!((Boolean)refresh)||Boolean.TRUE.equals(record.get("hadCredentials"))&&(!((Boolean)refresh)||!nonemptyCredentials(request.headers)))throw new Failure("INVALID_ARGUMENT");
            long now=System.currentTimeMillis();if(((Number)record.get("expiresAt")).longValue()<=now||now<((Number)record.get("createdAt")).longValue())throw new Failure("INVALID_ARGUMENT");
            reclaimPrevious(record,host.store());if(!record.get("state").equals("ready"))throw new Failure("RESOURCE_EXHAUSTED");
            job.restored=host.prepareRestore(taskId,request);record.put("state","claimed");record.put("claimEpoch",host.store().processEpoch());record.put("claimOwnerId",job.restored.ownerId());record.put("claimResourceId",job.restored.resourceId());increment(record);vault.put(job.namespace,job.id,record);job.record=record;job.prepared=true;
            job.durable=host.store().adoptCheckpoint(job.namespaceHash,job.id,(ns,id)->authenticated(ns,id));check(job);
            File source=new File(job.durable.directory(),"mizar-transfer-"+job.id+".part");Identity identity=new Identity((String)record.get("fileInode"),(String)record.get("fileDevice"),((Number)record.get("receivedBytes")).longValue());String prefix=copy(job,source,identity,job.restored.part(),identity.size);if(!prefix.equals(record.get("prefixHash")))throw new Failure("MEDIA_ERROR");verifyTarget(job);check(job);
            Claim claim=new Claim(this,job.namespace,job.namespaceHash,job.id,taskId,job.durable,record);job.restored.attach(identity.size,((Number)record.get("totalBytes")).longValue(),(String)record.get("strongETag"),claim);job.ready=true;check(job);
            return map("requestId",job.requestId,"taskId",taskId,"snapshot",map("state","paused","receivedBytes",identity.size,"totalBytes",record.get("totalBytes"),"canResume",true,"errorCode",null),"source",SOURCE);
        }
    }
    private void release(Job job,String secret)throws Exception{Map<String,Object> row=find(job,secret);job.id=(String)row.get("checkpointId");synchronized(gate(job.namespaceHash,job.id)){job.record=authenticated(job.namespaceHash,job.id);verifyToken(job.record,secret);if(!hash(host.productId()).equals(job.record.get("productHash")))throw new Failure("INVALID_ARGUMENT");reclaimPrevious(job.record,host.store());if(job.record.get("state").equals("claimed"))throw new Failure("RESOURCE_EXHAUSTED");if(job.record.get("state").equals("retiring")&&host.store().isOwnerFullyRetired((String)job.record.get("ownerId"))){vault.remove(job.namespaceHash,job.id);return;}try{job.durable=host.store().adoptCheckpoint(job.namespaceHash,job.id,(ns,id)->authenticated(ns,id));}catch(IOException noSource){job.durable=host.store().adoptRetiringCheckpoint(job.namespaceHash,job.id,(ns,id)->authenticated(ns,id));}job.record.put("state","retiring");increment(job.record);vault.put(job.namespace,job.id,job.record);job.prepared=true;retireDurable(job);}}
    private void reclaimPrevious(Map<String,Object> record,ManagedMediaStore store)throws IOException{if(!record.get("state").equals("claimed"))return;if(record.get("claimEpoch").equals(store.processEpoch())||!store.isOwnerFullyRetired((String)record.get("claimOwnerId")))throw new Failure("RESOURCE_EXHAUSTED");record.put("state","ready");clearClaim(record);}
    private void cleanup(Job job)throws Exception{
        if(job.maintenanceOwner!=null){if(!job.maintenanceOwner.closeCheckpointLease())throw new Unknown(job.maintenanceOwner);job.maintenanceOwner=null;}
        if(job.restored!=null){verifyTarget(job);String normalOwner=job.restored.ownerId(),normalResource=job.restored.resourceId();if(!job.restored.discard())throw new Unknown();if(job.prepared){synchronized(gate(job.namespaceHash,job.id)){Map<String,Object> record=authenticated(job.namespaceHash,job.id);if(!Objects.equals(record.get("claimEpoch"),host.store().processEpoch())||!Objects.equals(record.get("claimOwnerId"),normalOwner)||!Objects.equals(record.get("claimResourceId"),normalResource))throw new Unknown();record.put("state","ready");clearClaim(record);increment(record);vault.put(job.namespace,job.id,record);job.record=record;}}
            if(job.durable!=null){if(!job.durable.closeCheckpointLease())throw new Unknown();job.durable=null;}job.restored.retired();job.restored=null;return;}
        if(job.durable!=null){if(job.target!=null){verifyTarget(job);if(!job.durable.commit(job.id,job.target))throw new Unknown();}if(job.prepared){job.record.put("state","retiring");increment(job.record);vault.put(job.namespace,job.id,job.record);}if(!job.durable.release(job.id)||!job.durable.closeCheckpointLease())throw new Unknown();job.durable=null;if(job.prepared)vault.remove(job.namespaceHash,job.id);}
        else if(job.ready&&job.paused!=null){retireLateSaved(job);}
    }
    private void retireLateSaved(Job job)throws Unknown{ // Save passed ready but public result is late: cleanup uses authenticated ID, never token reconstruction.
        synchronized(gate(job.namespaceHash,job.id)){try{job.record=authenticated(job.namespaceHash,job.id);job.durable=host.store().adoptCheckpoint(job.namespaceHash,job.id,(ns,id)->authenticated(ns,id));job.record.put("state","retiring");increment(job.record);vault.put(job.namespace,job.id,job.record);retireDurable(job);}catch(Exception error){throw new Unknown();}}
    }
    private void retireDurable(Job job)throws Exception{if(!job.durable.release(job.id)||!job.durable.closeCheckpointLease())throw new Unknown();job.durable=null;vault.remove(job.namespaceHash,job.id);job.ready=false;}
    /** Explicit native work, bounded by the curated v2 registry (128 owners)
     * and protected table (16 records). Never scans unrelated user directories. */
    private void maintenance(Job job)throws Exception{
        ManagedMediaStore store=host.store();Set<String> hashes=store.checkpointNamespaceHashes();if(hashes.size()>128)throw new Failure("STORAGE_ERROR");
        for(String ns:hashes){check(job);List<Map<String,Object>> records=vault.list(ns);if(records.size()>16)throw new Failure("STORAGE_ERROR");for(Map<String,Object> candidate:records){check(job);String id=(String)candidate.get("checkpointId");ManagedMediaStore.validateCheckpointRecord(candidate,ns,id);if(!hash(host.productId()).equals(candidate.get("productHash")))throw new Failure("STORAGE_ERROR");synchronized(gate(ns,id)){
            Map<String,Object> record=authenticated(ns,id);check(job);long now=System.currentTimeMillis();if(now<((Number)record.get("createdAt")).longValue()||!"retiring".equals(record.get("state"))&&now<((Number)record.get("expiresAt")).longValue())continue;
            if("claimed".equals(record.get("state"))&&(record.get("claimEpoch").equals(store.processEpoch())||!store.isOwnerFullyRetired((String)record.get("claimOwnerId"))))continue;
            if(store.isOwnerFullyRetired((String)record.get("ownerId"))){vault.markRetiring(ns,id,((Number)record.get("revision")).longValue());check(job);vault.remove(ns,id);continue;}
            try{job.maintenanceOwner=store.adoptCheckpoint(ns,id,(hash,key)->authenticated(hash,key));}catch(IOException noSource){try{job.maintenanceOwner=store.adoptRetiringCheckpoint(ns,id,(hash,key)->authenticated(hash,key));}catch(IOException unavailable){if(noSource instanceof Unknown)throw noSource;if(unavailable instanceof Unknown)throw unavailable;continue;}}
            check(job);vault.markRetiring(ns,id,((Number)record.get("revision")).longValue());check(job);if(!job.maintenanceOwner.release(id)||!job.maintenanceOwner.closeCheckpointLease())throw new Unknown(job.maintenanceOwner);job.maintenanceOwner=null;vault.remove(ns,id);
        }}}
    }
    private void finishClaim(Claim claim,boolean downloaded,Runnable actualRetired){synchronized(claim){if(claim.finished){if(actualRetired!=null)actualRetired.run();return;}if(actualRetired!=null)claim.callbacks.add(actualRetired);if(claim.finishing)return;claim.finishing=true;}Job held=new Job(this,"claim-"+claim.id,claim.namespace,120000);held.id=claim.id;held.durable=claim.owner;held.record=claim.record;Runnable work=()->{try{performClaim(claim,downloaded);retireSlot(held);claimFinished(claim);}catch(Exception failure){held.unknown=true;held.uncertain=failure;}};synchronized(PHYSICAL){if(PHYSICAL.size()<4){PHYSICAL.add(held);WORK.execute(work);}else if(CLEANUP_QUEUE.size()<32)CLEANUP_QUEUE.addLast(new CleanupWork(held,work));else synchronized(claim){claim.finishing=false;/* No IO started; exact owner/callbacks remain held for a later explicit cleanup attempt. */}}}
    private void performClaim(Claim claim,boolean downloaded)throws Exception{synchronized(gate(claim.namespaceHash,claim.id)){Map<String,Object> current=authenticated(claim.namespaceHash,claim.id);if(!Objects.equals(current.get("claimEpoch"),host.store().processEpoch())||!Objects.equals(current.get("claimOwnerId"),claim.record.get("claimOwnerId"))||!Objects.equals(current.get("claimResourceId"),claim.record.get("claimResourceId")))throw new Unknown(claim);if(downloaded){current.put("state","retiring");increment(current);vault.put(claim.namespace,claim.id,current);if(!claim.owner.release(claim.id)||!claim.owner.closeCheckpointLease())throw new Unknown(claim);vault.remove(claim.namespaceHash,claim.id);}else{current.put("state","ready");clearClaim(current);increment(current);vault.put(claim.namespace,claim.id,current);if(!claim.owner.closeCheckpointLease())throw new Unknown(claim);}claim.record=current;}}
    private void claimFinished(Claim claim){List<Runnable> callbacks;synchronized(claim){claim.finished=true;callbacks=new ArrayList<>(claim.callbacks);claim.callbacks.clear();}for(Runnable callback:callbacks)try{callback.run();}catch(RuntimeException ignored){/* Consumer callback is not file/OS cleanup authority. */}}
    private static MessageDigest prefixDigest() throws NoSuchAlgorithmException {
        try {
            Class<?> bridge = Class.forName("org.mizar.playground.MizarRustFile");
            return (MessageDigest)bridge.getDeclaredMethod("checkpoint").invoke(null);
        } catch (ReflectiveOperationException | SecurityException | LinkageError unavailable) {
            return MessageDigest.getInstance("SHA-256");
        }
    }
    private String copy(Job job,File from,Identity identity,File to,long expected)throws Exception{
        Source source=null;Destination destination=null;Exception failure=null;MessageDigest digest=prefixDigest();
        try{source=io.read(from,identity);job.heldSource=source;destination=io.writeExclusive(to);job.heldDestination=destination;job.target=to;job.targetIdentity=destination.identity();byte[] buffer=new byte[32768];long size=0;int count;while((count=source.stream().read(buffer))!=-1){check(job);if(count>expected-size)throw new Failure("MEDIA_ERROR");destination.stream().write(buffer,0,count);digest.update(buffer,0,count);size+=count;}if(size!=expected)throw new Failure("MEDIA_ERROR");destination.stream().flush();destination.sync();}
        catch(Exception error){failure=error;}
        boolean unknown=false;if(destination!=null)try{destination.close();job.heldDestination=null;}catch(Exception close){unknown=true;}if(source!=null)try{source.close();job.heldSource=null;}catch(Exception close){unknown=true;}if(unknown)throw new Unknown();if(failure!=null)throw failure;io.syncDirectory(to.getParentFile());return hex(digest.digest());
    }
    private void verifyTarget(Job job)throws IOException{if(job.target==null||io.absent(job.target))return;Identity actual=io.identity(job.target);if(job.targetIdentity==null||!actual.inode.equals(job.targetIdentity.inode)||!actual.device.equals(job.targetIdentity.device))throw new Unknown();}
    private Map<String,Object> find(Job job,String token)throws IOException{String digest=hash(token);Map<String,Object> result=null;List<Map<String,Object>> rows=vault.list(job.namespaceHash);if(rows.size()>16)throw new Failure("STORAGE_ERROR");for(Map<String,Object> row:rows){Object id=row.get("checkpointId");if(!(id instanceof String))throw new Failure("STORAGE_ERROR");ManagedMediaStore.validateCheckpointRecord(row,job.namespaceHash,(String)id);if(digest.equals(row.get("tokenHash"))){if(result!=null)throw new Failure("STORAGE_ERROR");result=new LinkedHashMap<>(row);}}if(result==null)throw new Failure("INVALID_ARGUMENT");return result;}
    private Map<String,Object> authenticated(String ns,String id)throws IOException{Map<String,Object> row=vault.get(ns,id);if(row==null)throw new Failure("STORAGE_ERROR");Map<String,Object> copy=new LinkedHashMap<>(row);ManagedMediaStore.validateCheckpointRecord(copy,ns,id);return copy;}
    private static void verifyToken(Map<String,Object> record,String token)throws Failure{if(!hash(token).equals(record.get("tokenHash")))throw new Failure("INVALID_ARGUMENT");}
    private static void clearClaim(Map<String,Object> record){record.put("claimEpoch",null);record.put("claimOwnerId",null);record.put("claimResourceId",null);}
    private static void increment(Map<String,Object> record)throws Failure{long value=((Number)record.get("revision")).longValue();if(value>=9007199254740991L)throw new Failure("STORAGE_ERROR");record.put("revision",value+1);}
    private void check(Job job)throws Failure{if(job.cancelled||!job.cleanupOnly&&(disposed||!host.active()||job.paused!=null&&!job.retired&&!job.paused.active()))throw new Failure("CANCELLED");if(System.nanoTime()>=job.deadline)throw new Failure("TIMEOUT");}
    private void retireSlot(Job job){CleanupWork next=null;synchronized(PHYSICAL){PHYSICAL.remove(job);if(PHYSICAL.size()<4&&!CLEANUP_QUEUE.isEmpty()){next=CLEANUP_QUEUE.removeFirst();PHYSICAL.add(next.job);}}synchronized(pending){if(pending.get(job.requestId)==job)pending.remove(job.requestId);}if(next!=null)WORK.execute(next.work);}
    void dispose(){disposed=true;synchronized(pending){for(Job job:pending.values())job.cancelled=true;}}
    private static final String TOKEN_ALPHABET="ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789_-";
    private static String encodeToken(byte[] data){StringBuilder result=new StringBuilder();int bits=0,value=0;for(byte item:data){value=(value<<8)|(item&255);bits+=8;while(bits>=6){bits-=6;result.append(TOKEN_ALPHABET.charAt((value>>>bits)&63));}}if(bits>0)result.append(TOKEN_ALPHABET.charAt((value<<(6-bits))&63));return result.toString();}
    private static String token(Map<String,Object> args)throws Failure{String token=text(args,"token",47);if(!token.matches("dc1\\.[A-Za-z0-9_-]{43}")||(TOKEN_ALPHABET.indexOf(token.charAt(46))&3)!=0)throw new Failure("INVALID_ARGUMENT");return token;}
    private static String binding(Map<String,Object> args)throws Failure{String value=text(args,"bindingId",256);if(value.trim().isEmpty()||value.matches("(?s).*[\\x00-\\x1f\\x7f-\\x9f].*"))throw new Failure("INVALID_ARGUMENT");return value;}
    static String headersHash(Map<String,String> headers)throws IOException{TreeMap<String,String> sorted=new TreeMap<>();for(Map.Entry<String,String> header:headers.entrySet()){String name=header.getKey().toLowerCase(Locale.ROOT);if(Arrays.asList("authorization","proxy-authorization","accept-encoding").contains(name))continue;if(sorted.put(name,header.getValue())!=null)throw new Failure("INVALID_ARGUMENT");}StringBuilder value=new StringBuilder();for(Map.Entry<String,String> header:sorted.entrySet()){String name=header.getKey(),text=header.getValue();value.append(name.getBytes(StandardCharsets.UTF_8).length).append(':').append(name).append(text.getBytes(StandardCharsets.UTF_8).length).append(':').append(text);}return hash(value.toString());}
    private static boolean credentials(Map<String,String> headers){for(String name:headers.keySet())if(name.equalsIgnoreCase("authorization")||name.equalsIgnoreCase("proxy-authorization"))return true;return false;}
    private static boolean nonemptyCredentials(Map<String,String> headers){for(Map.Entry<String,String> entry:headers.entrySet())if((entry.getKey().equalsIgnoreCase("authorization")||entry.getKey().equalsIgnoreCase("proxy-authorization"))&&!entry.getValue().trim().isEmpty())return true;return false;}
    static String hash(String text){try{return hex(MessageDigest.getInstance("SHA-256").digest(text.getBytes(StandardCharsets.UTF_8)));}catch(NoSuchAlgorithmException error){throw new AssertionError(error);}}
    private static String hex(byte[] bytes){StringBuilder result=new StringBuilder();for(byte value:bytes)result.append(String.format(Locale.ROOT,"%02x",value&255));return result.toString();}
    private static String text(Map<String,Object> args,String key,int bytes)throws Failure{Object value=args.get(key);if(!(value instanceof String)||((String)value).isEmpty())throw new Failure("INVALID_ARGUMENT");try{if(MizarSecureStoragePolicy.utf8((String)value).length>bytes)throw new Failure("INVALID_ARGUMENT");}catch(MizarSecureStoragePolicy.Failure invalid){throw new Failure("INVALID_ARGUMENT");}return(String)value;}
    private static long integer(Map<String,Object> args,String key,long minimum,long maximum)throws Failure{Object value=args.get(key);if(!(value instanceof Number)||((Number)value).doubleValue()!=((Number)value).longValue()||((Number)value).longValue()<minimum||((Number)value).longValue()>maximum)throw new Failure("INVALID_ARGUMENT");return((Number)value).longValue();}
    private static void exact(Map<String,Object> value,String...fields)throws Failure{Set<String> allowed=new HashSet<>(Arrays.asList(fields));if(!value.keySet().equals(allowed))throw new Failure("INVALID_ARGUMENT");}
    @SuppressWarnings("unchecked")private static Map<String,Object> cast(Object value){return(Map<String,Object>)value;}
    static Map<String,Object> map(Object...items){Map<String,Object> result=new LinkedHashMap<>();for(int i=0;i<items.length;i+=2)result.put((String)items[i],items[i+1]);return result;}
    private static String code(Exception failure){return failure instanceof Failure?((Failure)failure).code:failure instanceof MizarSecureStoragePolicy.Failure?((MizarSecureStoragePolicy.Failure)failure).code:"MEDIA_ERROR";}
}
