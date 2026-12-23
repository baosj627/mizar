package org.mizar.playground;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.util.*;

/** Durable private media ownership. The OS lock is kept for the whole process,
 * not a JS runtime. No PID/age guesses and no deletion outside this exact root. */
final class ManagedMediaStore {
    static final long MAX_BYTES=256L*1024*1024;
    static final long MAX_SAFE_BYTES=9007199254740991L;
    static final int MAX_RESOURCES=128;
    /** Long.toUnsignedString is API26; preserve actual uint64 stat bits at API23. */
    static String unsignedDecimal(long bits){return bits>=0?Long.toString(bits):java.math.BigInteger.valueOf(bits).add(java.math.BigInteger.ONE.shiftLeft(64)).toString();}
    private static final Set<String> LOCAL_LOCKS=new HashSet<>();
    private static final String MAGIC="MIZAR-MEDIA-OWNER-1", CHECKPOINT_MAGIC="MIZAR-MEDIA-OWNER-2", RETIRED="MIZAR-MEDIA-RETIRED-1";
    private static final long CHECKPOINT_MAX=50L*1024*1024+16384;
    private static final String UUID_PATTERN="[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}";
    private static final java.util.regex.Pattern PAYLOAD=java.util.regex.Pattern.compile("mizar-(?:camera|image|pixels|media|document|transfer|record|frame)-("+UUID_PATTERN+")\\.[a-z0-9]{1,12}");
    private static final java.util.regex.Pattern EDITOR_PAYLOAD=java.util.regex.Pattern.compile("mizar-editor-("+UUID_PATTERN+")\\.image");
    interface Fs {
        boolean directory(File file); boolean regular(File file);
        void syncFile(File file)throws IOException; void syncDirectory(File directory)throws IOException;
        void replace(File from,File to)throws IOException; boolean delete(File file)throws IOException;
        Closeable lock(File file)throws IOException;
        default boolean supportsIdentity(){return false;}
        /** Canonical inode/device from a real OS stat, not a filename guess. */
        default String[] identity(File file)throws IOException{return null;}
    }
    interface CheckpointAuthentication { Map<String,Object> readProtected(String namespaceHash,String checkpointId)throws IOException; }
    static final class Entry {
        final long bytes; final char state; final boolean streaming;
        Entry(long bytes,char state){this(bytes,state,false);}
        Entry(long bytes,char state,boolean streaming){this.bytes=bytes;this.state=state;this.streaming=streaming;}
    }
    final class Owner {
        final String id;final File directory;final String namespaceHash;final Map<String,Entry> entries=new LinkedHashMap<>();private boolean checkpointHeld;private final Map<String,String[]> checkpointIdentities=new HashMap<>();
        Owner(String id,File directory){this(id,directory,null,false);}
        Owner(String id,File directory,String namespaceHash,boolean held){this.id=id;this.directory=directory;this.namespaceHash=namespaceHash;checkpointHeld=held;}
        String ownerId(){return id;}
        File directory(){return directory;}
        boolean reserve(String resource,long bytes){return reserve(resource,bytes,false);}
        /** 网络下载单独按实际写入增长；图片、上传准备和断点记录仍保留原有配额。 */
        boolean reserveStreaming(String resource,long bytes){return reserve(resource,bytes,true);}
        private boolean reserve(String resource,long bytes,boolean streaming){synchronized(ManagedMediaStore.this){
            if(!uuid(resource)||bytes<0||bytes>(streaming?MAX_SAFE_BYTES:MAX_BYTES)||!validDirectory(directory)||streaming&&namespaceHash!=null)return false;
            if(namespaceHash!=null&&(!checkpointHeld||bytes<1||bytes>CHECKPOINT_MAX||!entries.isEmpty()&&!entries.containsKey(resource)))return false;
            Entry previous=entries.get(resource);
            if(previous!=null){if(previous.state!='r'||previous.streaming!=streaming)return false;if(bytes<=previous.bytes)return true;}
            if(streaming&&bytes-(previous==null?0:previous.bytes)>directory.getUsableSpace())return false;
            entries.put(resource,new Entry(bytes,'r',streaming));
            try{long[] used=budget(false);if(!streaming&&used[0]>MAX_BYTES||used[1]>MAX_RESOURCES)throw new IOException("Media quota");write(this);return true;}
            catch(IOException failure){if(previous==null)entries.remove(resource);else entries.put(resource,previous);return false;}
        }}
        boolean commit(String resource,File file){synchronized(ManagedMediaStore.this){
            Entry previous=entries.get(resource);
            try{
                if(previous==null||file==null||!directory.equals(file.getParentFile())||!payload(file,resource)||!fs.regular(file)||file.length()>previous.bytes) return false;
                if(namespaceHash!=null){if(!checkpointHeld||!file.getName().equals("mizar-transfer-"+resource+".part"))return false;String[] identity=fs.identity(file);if(!identity(identity))return false;checkpointIdentities.put(resource,identity.clone());}
                fs.syncFile(file);fs.syncDirectory(directory);
                entries.put(resource,new Entry(namespaceHash!=null?previous.bytes:file.length(),'c',previous.streaming));
                try{write(this);}catch(IOException failed){entries.put(resource,previous);return false;}
                return true;
            }catch(IOException failure){return false;}
        }}
        boolean release(String resource){synchronized(ManagedMediaStore.this){
            if(!uuid(resource)||!validDirectory(directory))return false;
            if(namespaceHash!=null&&!checkpointHeld)return false;
            Entry previous=entries.get(resource);try{if(previous==null&&resourceFiles(this,resource).isEmpty())return true;}catch(IOException failure){return false;}
            // Record intent before unlink. An interrupted/failed journal keeps its
            // prior reservation and actual file bytes in the global budget.
            entries.put(resource,new Entry(previous==null?0:previous.bytes,'d',previous!=null&&previous.streaming));
            try{write(this);}catch(IOException failure){if(previous==null)entries.remove(resource);else entries.put(resource,previous);return false;}
            try{
                for(File file:resourceFiles(this,resource)){if(namespaceHash!=null&&!sameIdentity(checkpointIdentities.get(resource),fs.identity(file)))return false;if(!fs.regular(file)||!fs.delete(file))return false;}
                fs.syncDirectory(directory);Entry retained=entries.remove(resource);
                try{write(this);}catch(IOException failure){entries.put(resource,retained);return false;}checkpointIdentities.remove(resource);
                return true;
            }catch(IOException failure){return false;}
        }}
        boolean safeFile(String resource,File file){synchronized(ManagedMediaStore.this){try{return entries.containsKey(resource)&&directory.equals(file.getParentFile())&&payload(file,resource)&&fs.regular(file)&&(namespaceHash==null||checkpointHeld&&sameIdentity(checkpointIdentities.get(resource),fs.identity(file)));}catch(IOException failure){return false;}}}
        /** Caller invokes only after all real source descriptors close. Metadata
         * lease retirement never refunds nonempty checkpoint byte reservations. */
        boolean closeCheckpointLease(){synchronized(ManagedMediaStore.this){if(namespaceHash==null||!checkpointHeld)return false;if(entries.isEmpty())try{if(!retireCheckpoint(this))return false;}catch(IOException failure){return false;}checkpointHeld=false;return true;}}
    }
    private final File root,cache;private final Fs fs;private final String epoch;
    private final Closeable physicalLock;private final Map<String,Owner> owners=new LinkedHashMap<>();
    ManagedMediaStore(File cache,Fs fs)throws IOException{
        this.cache=cache.getCanonicalFile();this.fs=fs;epoch=UUID.randomUUID().toString();
        // Context supplies the cache root; canonicalize trusted ancestor aliases
        // (e.g. /data/user/0), but never accept a symlink at the cache leaf.
        if(!fs.directory(cache)||!fs.directory(this.cache))throw new IOException("Unsafe cache directory");
        root=new File(this.cache,"mizar-managed-media-v1");
        if(!root.exists()&&!root.mkdir())throw new IOException("Media root unavailable");
        if(!validDirectory(root))throw new IOException("Unsafe media root");
        fs.syncDirectory(this.cache);
        File lockFile=new File(root,".process-lock");
        if(lockFile.exists()&&!fs.regular(lockFile))throw new IOException("Unsafe media lock");
        // POSIX record locks can be released when *another* descriptor for the
        // same inode is closed. Reject local duplicates before opening that FD.
        synchronized(LOCAL_LOCKS){if(!LOCAL_LOCKS.add(root.getPath()))throw new IOException("Media process root already active");}
        Closeable acquired=null;
        try{acquired=fs.lock(lockFile);if(acquired==null)throw new IOException("Media is owned by another process");}
        catch(IOException error){synchronized(LOCAL_LOCKS){LOCAL_LOCKS.remove(root.getPath());}throw error;}
        physicalLock=acquired;
        try{recover();}catch(IOException error){try{physicalLock.close();}finally{synchronized(LOCAL_LOCKS){LOCAL_LOCKS.remove(root.getPath());}}throw error;}
    }
    synchronized Owner owner()throws IOException{
        return createOwner(null);
    }
    synchronized Owner createCheckpointOwner(String namespaceHash)throws IOException{
        if(!hash(namespaceHash)||!fs.supportsIdentity())throw new IOException("Checkpoint identity provider unavailable");long[] used=budget(false);if(used[1]>=MAX_RESOURCES||used[0]>=MAX_BYTES)throw new IOException("Media quota");return createOwner(namespaceHash);
    }
    private Owner createOwner(String namespaceHash)throws IOException{
        String id=UUID.randomUUID().toString();File directory=new File(root,id);
        // Durable zero-payload receipt makes an interrupted owner initialization
        // distinguishable from an unrelated unmarked directory.
        File receipt=new File(root,".retired-"+id);atomic(root,receipt,RETIRED+"\n"+id+"\n");
        if(!directory.mkdir()||!validDirectory(directory))throw new IOException("Media owner unavailable");
        fs.syncDirectory(root);Owner owner=new Owner(id,directory,namespaceHash,namespaceHash!=null);if(namespaceHash!=null)owners.put(id,owner);write(owner);
        if(!fs.delete(receipt))throw new IOException("Owner initialization receipt unavailable");
        fs.syncDirectory(root);owners.put(id,owner);return owner;
    }
    // Test-only host shutdown receipt; production never closes this process lease.
    void closeProcess()throws IOException{try{physicalLock.close();}finally{synchronized(LOCAL_LOCKS){LOCAL_LOCKS.remove(root.getPath());}}}
    synchronized long[] usage()throws IOException{return budget();}
    synchronized String processEpoch(){return epoch;}
    synchronized Set<String> checkpointNamespaceHashes(){Set<String> values=new LinkedHashSet<>();for(Owner owner:owners.values())if(owner.namespaceHash!=null)values.add(owner.namespaceHash);return values;}
    synchronized boolean isOwnerFullyRetired(String id)throws IOException{if(!uuid(id))return false;return !owners.containsKey(id)&&!new File(root,id).exists()&&!new File(root,".retired-"+id).exists();}
    Owner adoptCheckpoint(String namespaceHash,String checkpointId,CheckpointAuthentication authentication)throws IOException{
        if(!hash(namespaceHash)||!uuid(checkpointId)||authentication==null||!fs.supportsIdentity())throw new IOException("Checkpoint authentication unavailable");
        // OS-vault authentication is called here, never replaced with a marker,
        // a caller boolean or a validated-but-unauthenticated wire dictionary.
        Map<String,Object> returned=authentication.readProtected(namespaceHash,checkpointId);if(returned==null)throw new IOException("Checkpoint authentication did not finish");Map<String,Object> record=new LinkedHashMap<>(returned);validateCheckpointRecord(record,namespaceHash,checkpointId);
        synchronized(this){Owner owner=owners.get((String)record.get("ownerId"));String resource=(String)record.get("resourceId");if(owner==null||owner.namespaceHash==null||!owner.namespaceHash.equals(namespaceHash)||owner.checkpointHeld||owner.entries.size()!=1||!owner.entries.containsKey(resource)||owner.entries.get(resource).bytes!=((Number)record.get("chargedBytes")).longValue())throw new IOException("Checkpoint owner mismatch");
            File part=new File(owner.directory,"mizar-transfer-"+resource+".part");File[] children=owner.directory.listFiles();if(children==null)throw new IOException("Checkpoint owner unreadable");for(File file:children)if(!file.getName().equals(".owner-v2")&&!file.equals(part))throw new IOException("Unknown checkpoint payload");
            String[] actual=fs.identity(part),expected={(String)record.get("fileInode"),(String)record.get("fileDevice")};if(!fs.regular(part)||!sameIdentity(expected,actual)||part.length()!=((Number)record.get("receivedBytes")).longValue())throw new IOException("Checkpoint file identity mismatch");owner.checkpointIdentities.put(resource,actual.clone());owner.checkpointHeld=true;return owner;
        }
    }
    private boolean validDirectory(File directory){try{return fs.directory(directory)&&directory.getAbsoluteFile().equals(directory.getCanonicalFile())&&(directory.equals(root)||directory.getParentFile().equals(root));}catch(IOException failure){return false;}}
    private boolean payload(File file,String id)throws IOException{return file!=null&&file.getParentFile().equals(new File(root,file.getParentFile().getName()))&&validDirectory(file.getParentFile())&&file.getAbsoluteFile().equals(file.getCanonicalFile())&&(PAYLOAD.matcher(file.getName()).matches()||EDITOR_PAYLOAD.matcher(file.getName()).matches())&&id.equals(resource(file.getName()));}
    private static boolean uuid(String value){return value!=null&&value.matches(UUID_PATTERN);}
    private static boolean hash(String value){return value!=null&&value.matches("[0-9a-f]{64}");}
    private static boolean decimal(Object value){return value instanceof String&&((String)value).matches("0|[1-9][0-9]{0,19}");}
    private static boolean identity(String[] value){return value!=null&&value.length==2&&decimal(value[0])&&!"0".equals(value[0])&&decimal(value[1]);}
    private static boolean sameIdentity(String[] left,String[] right){return identity(left)&&identity(right)&&Arrays.equals(left,right);}
    private static long integer(Object value,long low,long high)throws IOException{if(!(value instanceof Number))throw new IOException("Invalid checkpoint number");Number n=(Number)value;long result=n.longValue();if(n.doubleValue()!=result||result<low||result>high)throw new IOException("Invalid checkpoint number");return result;}
    Owner adoptRetiringCheckpoint(String namespaceHash,String checkpointId,CheckpointAuthentication authentication)throws IOException{
        if(!hash(namespaceHash)||!uuid(checkpointId)||authentication==null||!fs.supportsIdentity())throw new IOException("Checkpoint authentication unavailable");Map<String,Object> returned=authentication.readProtected(namespaceHash,checkpointId);if(returned==null)throw new IOException("Checkpoint authentication incomplete");Map<String,Object> record=new LinkedHashMap<>(returned);validateCheckpointRecord(record,namespaceHash,checkpointId);if(!"retiring".equals(record.get("state")))throw new IOException("Checkpoint is not retiring");
        synchronized(this){Owner owner=owners.get((String)record.get("ownerId"));if(owner==null||!namespaceHash.equals(owner.namespaceHash)||owner.checkpointHeld||!validDirectory(owner.directory))throw new IOException("Checkpoint retirement owner mismatch");Entry entry=owner.entries.get(checkpointId);if(!owner.entries.isEmpty()&&(owner.entries.size()!=1||entry==null||entry.state!='d'||entry.bytes!=((Number)record.get("chargedBytes")).longValue()))throw new IOException("Checkpoint retirement charge mismatch");File[] children=owner.directory.listFiles();if(children==null)throw new IOException("Checkpoint retirement directory unknown");for(File child:children)if(!child.getName().equals(".owner-v2"))throw new IOException("Checkpoint retirement contains a payload");owner.checkpointHeld=true;return owner;}
    }
    static void validateCheckpointRecord(Map<String,Object> record,String namespaceHash,String checkpointId)throws IOException{
        List<String> fields=Arrays.asList("format","checkpointId","namespaceHash","productHash","ownerId","resourceId","bindingHash","urlHash","headersHash","hadCredentials","maximumBytes","receivedBytes","totalBytes","strongETag","prefixHash","fileInode","fileDevice","createdAt","expiresAt","chargedBytes","tokenHash","state","claimEpoch","claimOwnerId","claimResourceId","revision");if(record.size()!=fields.size()||!record.keySet().containsAll(fields)||!"MIZAR-DOWNLOAD-CHECKPOINT-2".equals(record.get("format"))||!checkpointId.equals(record.get("checkpointId"))||!checkpointId.equals(record.get("resourceId"))||!namespaceHash.equals(record.get("namespaceHash"))||!(record.get("ownerId") instanceof String)||!uuid((String)record.get("ownerId"))||!(record.get("hadCredentials") instanceof Boolean))throw new IOException("Invalid checkpoint authority");
        for(String key:Arrays.asList("namespaceHash","productHash","bindingHash","urlHash","headersHash","prefixHash","tokenHash"))if(!(record.get(key) instanceof String)||!hash((String)record.get(key)))throw new IOException("Invalid checkpoint digest");
        long maximum=integer(record.get("maximumBytes"),1,50L*1024*1024),received=integer(record.get("receivedBytes"),1,maximum-1);integer(record.get("totalBytes"),received+1,maximum);if(integer(record.get("chargedBytes"),1,CHECKPOINT_MAX)!=maximum+16384)throw new IOException("Invalid checkpoint charge");long created=integer(record.get("createdAt"),1,9007199254740991L);integer(record.get("expiresAt"),created+1000,Math.min(9007199254740991L,created+3600000));integer(record.get("revision"),0,9007199254740991L);Object etag=record.get("strongETag");if(!(etag instanceof String)||!((String)etag).matches("\"[^\"\\x00-\\x20\\x7f]*\"")||((String)etag).getBytes(StandardCharsets.UTF_8).length>2048||!decimal(record.get("fileInode"))||"0".equals(record.get("fileInode"))||!decimal(record.get("fileDevice")))throw new IOException("Invalid checkpoint identity");
        Object state=record.get("state");if(!Arrays.asList("preparing","ready","claimed","retiring").contains(state))throw new IOException("Invalid checkpoint state");boolean allNull=true,allUuid=true;for(String key:Arrays.asList("claimEpoch","claimOwnerId","claimResourceId")){Object v=record.get(key);allNull&=v==null;allUuid&=v instanceof String&&uuid((String)v);}if("claimed".equals(state)?!allUuid:"retiring".equals(state)?!allNull&&!allUuid:!allNull)throw new IOException("Invalid checkpoint claim");
    }
    private static String resource(String name){java.util.regex.Matcher match=PAYLOAD.matcher(name);if(match.matches())return match.group(1);match=EDITOR_PAYLOAD.matcher(name);return match.matches()?match.group(1):null;}
    private List<File> resourceFiles(Owner owner,String id)throws IOException{
        File[] children=owner.directory.listFiles();if(children==null)throw new IOException("Media directory unreadable");
        List<File> result=new ArrayList<>();for(File file:children)if(id.equals(resource(file.getName()))){if(owner.namespaceHash!=null&&!file.getName().equals("mizar-transfer-"+id+".part"))throw new IOException("Uncurated checkpoint payload");result.add(file);}return result;
    }
    private void write(Owner owner)throws IOException{
        StringBuilder text=new StringBuilder((owner.namespaceHash!=null?CHECKPOINT_MAGIC:MAGIC)+"\n"+owner.id+"\n"+epoch+"\n"+(owner.namespaceHash!=null?owner.namespaceHash+"\n":""));
        for(Map.Entry<String,Entry> entry:owner.entries.entrySet())text.append(entry.getKey()).append('\t').append(entry.getValue().bytes).append('\t').append(entry.getValue().streaming?Character.toUpperCase(entry.getValue().state):entry.getValue().state).append('\n');
        atomic(owner.directory,new File(owner.directory,owner.namespaceHash!=null?".owner-v2":".owner-v1"),text.toString());
    }
    private void atomic(File directory,File destination,String value)throws IOException{
        byte[] data=value.getBytes(StandardCharsets.US_ASCII);if(data.length>65536)throw new IOException("Media journal limit");
        File temporary=new File(directory,".journal-"+UUID.randomUUID()+".tmp");
        if(!temporary.createNewFile()||!fs.regular(temporary))throw new IOException("Media journal stage unavailable");
        try{
            try(FileOutputStream output=new FileOutputStream(temporary)){output.write(data);output.flush();output.getFD().sync();}
            if(destination.exists()&&!fs.regular(destination))throw new IOException("Unsafe journal");
            fs.replace(temporary,destination);fs.syncDirectory(directory);
        }finally{if(temporary.exists()&&fs.regular(temporary))fs.delete(temporary);}
    }
    private String read(File file)throws IOException{
        if(!fs.regular(file)||file.length()>65536)throw new IOException("Unsafe media identity");
        try(InputStream input=new FileInputStream(file);ByteArrayOutputStream output=new ByteArrayOutputStream()){
            byte[] buffer=new byte[4096];int n;while((n=input.read(buffer))!=-1){if(output.size()+n>65536)throw new IOException("Journal limit");output.write(buffer,0,n);}return new String(output.toByteArray(),StandardCharsets.US_ASCII);
        }
    }
    private Owner parse(File directory)throws IOException{
        boolean checkpoint=new File(directory,".owner-v2").exists();if(checkpoint&&new File(directory,".owner-v1").exists())throw new IOException("Mixed owner purposes");String[] lines=read(new File(directory,checkpoint?".owner-v2":".owner-v1")).split("\n",-1);
        if(lines.length<(checkpoint?5:4)||!(checkpoint?CHECKPOINT_MAGIC:MAGIC).equals(lines[0])||!directory.getName().equals(lines[1])||!uuid(lines[1])||!uuid(lines[2])||checkpoint&&!hash(lines[3])||!lines[lines.length-1].isEmpty())throw new IOException("Invalid media identity");
        Owner owner=new Owner(lines[1],directory,checkpoint?lines[3]:null,false);
        for(int i=checkpoint?4:3;i<lines.length-1;i++){
            String[] parts=lines[i].split("\t",-1);if(parts.length!=3||!uuid(parts[0])||!parts[1].matches("0|[1-9][0-9]{0,15}")||!parts[2].matches("[rcdaRCD]")||owner.entries.containsKey(parts[0]))throw new IOException("Invalid media entry");
            char state=parts[2].charAt(0);boolean streaming=Character.isUpperCase(state);long bytes=Long.parseLong(parts[1]);if(checkpoint&&streaming||bytes>(checkpoint?CHECKPOINT_MAX:streaming?MAX_SAFE_BYTES:MAX_BYTES)||owner.entries.size()>=(checkpoint?1:MAX_RESOURCES))throw new IOException("Invalid media budget");owner.entries.put(parts[0],new Entry(bytes,Character.toLowerCase(state),streaming));
        }return owner;
    }
    private void recover()throws IOException{
        File[] children=root.listFiles();if(children==null)throw new IOException("Media root unreadable");
        // Receipts take precedence: a previous metadata unlink may have already
        // removed .owner-v1 while rmdir failed.
        for(File item:children)if(item.getName().startsWith(".retired-"))retireReceipt(item);
        for(File item:children){
            String name=item.getName();if(".process-lock".equals(name))continue;
            if(!item.exists())continue;
            if(name.matches("\\.journal-"+UUID_PATTERN+"\\.tmp")){if(!fs.regular(item)||!fs.delete(item))throw new IOException("Journal cleanup failed");continue;}
            if(name.startsWith(".retired-"))continue;
            if(!uuid(name)||!validDirectory(item))throw new IOException("Unknown media root entry");
            Owner owner=parse(item);owners.put(owner.id,owner);
            // The exclusive physical lock proves a prior process cannot still be
            // using these files. A live runtime is never judged from weak refs.
            if(owner.namespaceHash==null)cleanupRecovered(owner); // v2 remains authenticated-pending and fully charged.
        }
    }
    private void cleanupRecovered(Owner owner)throws IOException{
        File[] children=owner.directory.listFiles();if(children==null)throw new IOException("Owner unreadable");
        for(File file:children){String name=file.getName();if(".owner-v1".equals(name))continue;
            if(resource(name)==null&&!name.matches("\\.journal-"+UUID_PATTERN+"\\.tmp"))throw new IOException("Unknown owned media entry");
            if(!fs.regular(file))throw new IOException("Unsafe owned media entry");
        }
        boolean removed=true;for(File file:children)if(!".owner-v1".equals(file.getName()))try{removed&=fs.delete(file);}catch(IOException failure){removed=false;}
        if(!removed)return;
        fs.syncDirectory(owner.directory);
        // Root receipt remains if metadata unlink or rmdir fails. Identity is
        // never lost merely because the last payload unlink succeeded.
        File receipt=new File(root,".retired-"+owner.id);atomic(root,receipt,RETIRED+"\n"+owner.id+"\n");
        if(!fs.delete(new File(owner.directory,".owner-v1")))return;
        fs.syncDirectory(owner.directory);if(!fs.delete(owner.directory))return;
        fs.syncDirectory(root);owners.remove(owner.id);if(fs.delete(receipt))fs.syncDirectory(root);
    }
    private void retireReceipt(File receipt)throws IOException{
        String id=receipt.getName().substring(".retired-".length());
        if(!uuid(id)||!read(receipt).equals(RETIRED+"\n"+id+"\n"))throw new IOException("Invalid cleanup receipt");
        File directory=new File(root,id);if(directory.exists()){
            if(!validDirectory(directory))throw new IOException("Unsafe retired owner");
            File[] files=directory.listFiles();if(files==null)throw new IOException("Retired owner unreadable");
            for(File file:files)if(!".owner-v1".equals(file.getName())&&!".owner-v2".equals(file.getName())&&!file.getName().matches("\\.journal-"+UUID_PATTERN+"\\.tmp"))throw new IOException("Retired owner has payload");
            for(File file:files)if(!fs.regular(file)||!fs.delete(file))return;
            fs.syncDirectory(directory);if(!fs.delete(directory))return;fs.syncDirectory(root);
        }if(fs.delete(receipt))fs.syncDirectory(root);
    }
    private long[] budget()throws IOException{return budget(true);}
    private long[] budget(boolean includeStreaming)throws IOException{
        long bytes=0,count=0;
        for(Owner owner:owners.values()){
            Map<String,Long> actual=new HashMap<>();File[] children=owner.directory.listFiles();if(children==null)throw new IOException("Owner unreadable");
            for(File file:children){String id=resource(file.getName());if(owner.namespaceHash!=null){String name=file.getName();if(name.equals(".owner-v2")||name.matches("\\.journal-"+UUID_PATTERN+"\\.tmp"))continue;if(id==null||!owner.entries.containsKey(id)||!name.equals("mizar-transfer-"+id+".part"))throw new IOException("Uncurated checkpoint owner");}if(id==null)continue;if(!fs.regular(file))throw new IOException("Unsafe owned payload");actual.put(id,add(value(actual,id),file.length()));}
            Set<String> resources=new HashSet<>(owner.entries.keySet());resources.addAll(actual.keySet());count=add(count,resources.size());
            for(String id:resources){Entry entry=owner.entries.get(id);if(includeStreaming||entry==null||!entry.streaming)bytes=add(bytes,Math.max(value(actual,id),entry==null?0:entry.bytes));}
            if(owner.namespaceHash!=null&&resources.isEmpty()){count=add(count,1);bytes=add(bytes,1);}
        }
        // Previous versions used these exact random owned names at cache root.
        // Count them, but never remove an unmarked legacy file by prefix alone.
        Map<String,Long> legacy=new HashMap<>();File[] old=cache.listFiles();if(old==null)throw new IOException("Cache unreadable");
        for(File file:old){String id=resource(file.getName());if(id==null)continue;if(!fs.regular(file))throw new IOException("Unsafe legacy media");legacy.put(id,add(value(legacy,id),file.length()));}
        for(long size:legacy.values())bytes=add(bytes,size);count=add(count,legacy.size());return new long[]{bytes,count};
    }
    private static long add(long a,long b){return b>Long.MAX_VALUE-a?Long.MAX_VALUE:a+b;}
    private boolean retireCheckpoint(Owner owner)throws IOException{File[] children=owner.directory.listFiles();if(children==null)return false;for(File file:children)if(!".owner-v2".equals(file.getName()))return false;File receipt=new File(root,".retired-"+owner.id);atomic(root,receipt,RETIRED+"\n"+owner.id+"\n");if(!fs.delete(new File(owner.directory,".owner-v2")))return false;fs.syncDirectory(owner.directory);if(!fs.delete(owner.directory))return false;fs.syncDirectory(root);if(!fs.delete(receipt))return false;fs.syncDirectory(root);owners.remove(owner.id);return true;}
    private static long value(Map<String,Long> values,String key){Long value=values.get(key);return value==null?0:value;}
}
