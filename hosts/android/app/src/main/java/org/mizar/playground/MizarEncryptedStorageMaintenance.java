package org.mizar.playground;

import java.io.*;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;
import java.util.*;

/** Same-install authenticated MMKV maintenance. Original SDK/files/OS-vault
 * ports below are private native authority; public callers only receive opaque
 * tokens and revisions, never roots, keys or fingerprints. Not cloud export. */
final class MizarEncryptedStorageMaintenance {
    static final List<String> OPERATIONS=Collections.unmodifiableList(Arrays.asList("getEncryptedStorageMaintenanceCapabilities","getEncryptedStorageMaintenanceInfo","createEncryptedStorageBackup","restoreEncryptedStorageBackup","releaseEncryptedStorageBackup","rotateEncryptedStorageKey"));
    static final long MAX_REVISION=9007199254740990L,MAX_PAIR=67108864L;
    static final class Failure extends Exception { final String code; Failure(String code){super("Local protected maintenance did not complete.");this.code=code;} }
    static final class PhysicalUnknown extends RuntimeException { final Object physical; PhysicalUnknown(Object value){super("Local maintenance physical retirement is unknown.");physical=value;} }
    interface Port {
        byte[] protectedState() throws Exception;
        void replaceProtectedState(byte[] expected,byte[] next) throws Exception;
        boolean installationExists() throws Exception;
        void installation(String uuid,boolean create) throws Exception;
        void prepare(String location) throws Exception;
        void remove(String location) throws Exception;
        Pair pair(String location) throws Exception;
        void backup(String source,String destination) throws Exception;
        void restore(String source,String destination) throws Exception;
        void validate(String location,String namespace,String key) throws Exception;
        default String registeredKeyHash() throws Exception { return null; }
        default void rotate(String location,String namespace,String oldKey,String newKey) throws Exception { throw new Failure("UNSUPPORTED"); }
        String root(String location) throws Exception;
        boolean lease(boolean acquire) throws Exception;
    }
    static final class FileDigest {
        final long bytes; final String sha256;
        FileDigest(long bytes,String sha256){this.bytes=bytes;this.sha256=sha256;}
        boolean valid(){return bytes>0&&bytes<=MAX_PAIR&&sha256!=null&&sha256.matches("[0-9a-f]{64}");}
        @Override public boolean equals(Object other){return other instanceof FileDigest&&bytes==((FileDigest)other).bytes&&sha256.equals(((FileDigest)other).sha256);}
        @Override public int hashCode(){return Objects.hash(bytes,sha256);}
    }
    static final class Pair {
        final FileDigest data,crc; Pair(FileDigest data,FileDigest crc){this.data=data;this.crc=crc;}
        boolean valid(){return data!=null&&crc!=null&&data.valid()&&crc.valid()&&data.bytes+crc.bytes<=MAX_PAIR;}
        long bytes(){return data.bytes+crc.bytes;}
        @Override public boolean equals(Object other){return other instanceof Pair&&data.equals(((Pair)other).data)&&crc.equals(((Pair)other).crc);}
        @Override public int hashCode(){return Objects.hash(data,crc);}
    }
    static final class Backup { String token,keyHash; long revision,bytes,createdAt; Pair pair; }
    static final class Journal { String kind,target,keyHash;long baseRevision;Pair pair; }
    static final class State { int version=1;String installation,current="original",currentKeyHash;long revision;final List<String> generations=new ArrayList<>();final List<Backup> backups=new ArrayList<>();Journal journal; }
    static final class Selection { final String root,keyHash; Selection(String root,String keyHash){this.root=root;this.keyHash=keyHash;} }
    private static final Map<String,Object> BLOCKED=new LinkedHashMap<>();
    private final String namespace,id,slot;private final Port port;private long deadline;private boolean physicalUnknown;
    MizarEncryptedStorageMaintenance(String namespace,String id,Port port)throws Exception{this.namespace=MizarSecureStoragePolicy.namespace(namespace);if(!validId(id))throw new Failure("INVALID_ARGUMENT");this.id=id;this.slot=hash(namespace+"\0"+id);this.port=port;}
    static String hash(String value)throws Exception{byte[] bytes=MessageDigest.getInstance("SHA-256").digest(MizarSecureStoragePolicy.utf8(value));StringBuilder out=new StringBuilder();for(byte item:bytes)out.append(String.format(Locale.ROOT,"%02x",item&255));return out.toString();}
    static boolean validId(Object value){return value instanceof String&&((String)value).matches("[A-Za-z0-9_-]{1,64}");}
    static boolean uuid(Object value){return value instanceof String&&((String)value).matches("[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}");}
    static boolean token(Object value){return value instanceof String&&((String)value).startsWith("eb1.")&&uuid(((String)value).substring(4));}
    private static String location(String token){return "b:"+token.substring(4);}
    static synchronized boolean blocked(String namespace,String id)throws Exception{return BLOCKED.containsKey(hash(namespace+"\0"+id));}
    static Map<String,Object> capabilities(){return map("version",1,"backup",true,"restore",true,"release",true,"keyRotation",true,"source","android-owned-encrypted-storage","scope","same-install","authentication","os-vault","maxBackups",4,"maxGenerations",8,"maxPairBytes",MAX_PAIR,"maxPhysicalTasks",4);}
    static Map<String,Object> map(Object...args){Map<String,Object> result=new LinkedHashMap<>();for(int i=0;i<args.length;i+=2)result.put((String)args[i],args[i+1]);return result;}
    static Map<String,Object> failed(String code,boolean physical){Map<String,Object> packet=BridgeResult.failure(code,"Local protected maintenance did not complete; existing data was not cleared.");packet.put("maintenancePhysicalComplete",physical);return packet;}
    private static Map<String,Object> success(Object data){Map<String,Object> packet=BridgeResult.success(data);packet.put("maintenancePhysicalComplete",true);return packet;}
    private static boolean unknown(Throwable error){if(error instanceof PhysicalUnknown||error instanceof MizarSecureStorage.MaintenanceUnknown)return true;for(Throwable suppressed:error.getSuppressed())if(unknown(suppressed))return true;return error.getCause()!=null&&unknown(error.getCause());}
    private boolean timeAvailable(){return System.nanoTime()<deadline;}
    private void check()throws Failure{if(!timeAvailable())throw new Failure("TIMEOUT");}
    private static long number(Object value,long maximum)throws Failure{if(!(value instanceof Number)||((Number)value).doubleValue()!=((Number)value).longValue()||((Number)value).longValue()<0||((Number)value).longValue()>maximum)throw new Failure("INVALID_ARGUMENT");return ((Number)value).longValue();}
    private static void exact(Map<String,Object> fields,String...names)throws Failure{if(fields.size()!=names.length||!fields.keySet().equals(new HashSet<>(Arrays.asList(names))))throw new Failure("INVALID_ARGUMENT");}
    private void stateValid(State state)throws Failure{
        if(!uuid(state.installation)||state.revision<0||state.revision>MAX_REVISION||state.generations.size()>8||state.backups.size()>4)throw new Failure("STORAGE_ERROR");
        if(state.version!=1&&state.version!=2||state.version==2&&(state.currentKeyHash==null||!state.currentKeyHash.matches("[0-9a-f]{64}")))throw new Failure("STORAGE_ERROR");
        Set<String> seen=new HashSet<>();for(String generation:state.generations)if(!uuid(generation)||!seen.add(generation))throw new Failure("STORAGE_ERROR");
        if(!"original".equals(state.current)&&(!uuid(state.current)||!seen.contains(state.current)))throw new Failure("STORAGE_ERROR");
        seen.clear();for(Backup backup:state.backups)if(!token(backup.token)||!seen.add(backup.token)||backup.revision<1||backup.revision>state.revision||backup.createdAt<1||backup.createdAt>9007199254740991L||backup.pair==null||!backup.pair.valid()||backup.bytes!=backup.pair.bytes()||backup.keyHash==null||!backup.keyHash.matches("[0-9a-f]{64}"))throw new Failure("STORAGE_ERROR");
        Journal journal=state.journal;if(journal==null)return;
        if(journal.baseRevision!=state.revision||(journal.pair==null)!=(journal.keyHash==null)||journal.pair!=null&&(!journal.pair.valid()||!journal.keyHash.matches("[0-9a-f]{64}")))throw new Failure("STORAGE_ERROR");
        if("initialize".equals(journal.kind)){if(journal.pair!=null||!journal.target.equals(state.installation)||state.revision!=0||!state.backups.isEmpty()||!state.generations.isEmpty()||!"original".equals(state.current))throw new Failure("STORAGE_ERROR");}
        else if("backup".equals(journal.kind)){if(!token(journal.target)||seen.contains(journal.target)||state.backups.size()>=4)throw new Failure("STORAGE_ERROR");}
        else if("restore".equals(journal.kind)||"rotate".equals(journal.kind)){if(!uuid(journal.target)||state.generations.contains(journal.target)||state.generations.size()>=8||"rotate".equals(journal.kind)&&state.version!=2)throw new Failure("STORAGE_ERROR");}
        else if("release".equals(journal.kind)){if(!token(journal.target)||!seen.contains(journal.target)||journal.pair!=null)throw new Failure("STORAGE_ERROR");}
        else throw new Failure("STORAGE_ERROR");
    }
    private static void text(DataOutputStream out,String value)throws Exception{byte[] bytes=MizarSecureStoragePolicy.utf8(value);if(bytes.length>1024)throw new Failure("STORAGE_ERROR");out.writeInt(bytes.length);out.write(bytes);}
    private static String text(DataInputStream in)throws Exception{int length=in.readInt();if(length<0||length>1024||length>in.available())throw new Failure("STORAGE_ERROR");byte[] bytes=new byte[length];in.readFully(bytes);String value=new String(bytes,StandardCharsets.UTF_8);if(!Arrays.equals(bytes,MizarSecureStoragePolicy.utf8(value)))throw new Failure("STORAGE_ERROR");return value;}
    private static void pair(DataOutputStream out,Pair pair)throws Exception{out.writeBoolean(pair!=null);if(pair!=null){out.writeLong(pair.data.bytes);text(out,pair.data.sha256);out.writeLong(pair.crc.bytes);text(out,pair.crc.sha256);}}
    private static Pair pair(DataInputStream in)throws Exception{if(!in.readBoolean())return null;return new Pair(new FileDigest(in.readLong(),text(in)),new FileDigest(in.readLong(),text(in)));}
    private byte[] encode(State state)throws Exception{stateValid(state);ByteArrayOutputStream buffer=new ByteArrayOutputStream();DataOutputStream out=new DataOutputStream(buffer);out.writeInt(state.version==2?0x4d5a4502:0x4d5a4501);text(out,hash(namespace));text(out,hash(id));text(out,slot);text(out,state.installation);out.writeLong(state.revision);text(out,state.current);if(state.version==2)text(out,state.currentKeyHash);out.writeInt(state.generations.size());for(String generation:state.generations)text(out,generation);out.writeInt(state.backups.size());for(Backup backup:state.backups){text(out,backup.token);out.writeLong(backup.revision);out.writeLong(backup.bytes);out.writeLong(backup.createdAt);text(out,backup.keyHash);pair(out,backup.pair);}out.writeBoolean(state.journal!=null);if(state.journal!=null){text(out,state.journal.kind);text(out,state.journal.target);out.writeLong(state.journal.baseRevision);pair(out,state.journal.pair);if(state.journal.pair!=null)text(out,state.journal.keyHash);}out.flush();byte[] bytes=buffer.toByteArray();if(bytes.length>65536)throw new Failure("RESOURCE_EXHAUSTED");return bytes;}
    private State decode(byte[] bytes)throws Exception{if(bytes.length<1||bytes.length>65536)throw new Failure("STORAGE_ERROR");DataInputStream in=new DataInputStream(new ByteArrayInputStream(bytes));int magic=in.readInt();if((magic!=0x4d5a4501&&magic!=0x4d5a4502)||!text(in).equals(hash(namespace))||!text(in).equals(hash(id))||!text(in).equals(slot))throw new Failure("STORAGE_ERROR");State state=new State();state.version=magic==0x4d5a4502?2:1;state.installation=text(in);state.revision=in.readLong();state.current=text(in);if(state.version==2)state.currentKeyHash=text(in);int count=in.readInt();if(count<0||count>8)throw new Failure("STORAGE_ERROR");for(int i=0;i<count;i++)state.generations.add(text(in));count=in.readInt();if(count<0||count>4)throw new Failure("STORAGE_ERROR");for(int i=0;i<count;i++){Backup backup=new Backup();backup.token=text(in);backup.revision=in.readLong();backup.bytes=in.readLong();backup.createdAt=in.readLong();backup.keyHash=text(in);backup.pair=pair(in);state.backups.add(backup);}if(in.readBoolean()){Journal journal=new Journal();journal.kind=text(in);journal.target=text(in);journal.baseRevision=in.readLong();journal.pair=pair(in);if(journal.pair!=null)journal.keyHash=text(in);state.journal=journal;}if(in.read()!=-1)throw new Failure("STORAGE_ERROR");stateValid(state);return state;}
    private void write(State state,byte[] previous)throws Exception{check();port.replaceProtectedState(previous,encode(state));}
    private Journal journal(String kind,String target,long revision){Journal value=new Journal();value.kind=kind;value.target=target;value.baseRevision=revision;return value;}
    private State load()throws Exception{
        byte[] bytes=port.protectedState();State state;
        if(bytes==null){if(port.installationExists())throw new Failure("STORAGE_ERROR");state=new State();state.installation=UUID.randomUUID().toString();state.journal=journal("initialize",state.installation,0);write(state,null);bytes=encode(state);}else state=decode(bytes);
        Journal journal=state.journal;boolean initializing=journal!=null&&"initialize".equals(journal.kind);port.installation(state.installation,initializing);
        if(journal!=null){if(!initializing){port.remove("restore".equals(journal.kind)||"rotate".equals(journal.kind)?"g:"+journal.target:location(journal.target));if("release".equals(journal.kind)){state.backups.removeIf(row->row.token.equals(journal.target));state.revision++;}}
            state.journal=null;write(state,bytes);}
        return state;
    }
    private void auth(String location,Pair expected,String key)throws Exception{check();Pair before=port.pair(location);if(before==null||!before.valid()||!before.equals(expected))throw new Failure("STORAGE_ERROR");port.validate(location,namespace,key);Pair after=port.pair(location);if(!before.equals(after))throw new Failure("STORAGE_ERROR");check();}
    private static Map<String,Object> publicBackup(Backup backup){return map("token",backup.token,"revision",backup.revision,"bytes",backup.bytes,"createdAt",backup.createdAt);}
    private Map<String,Object> info(State state){List<Map<String,Object>> rows=new ArrayList<>();for(Backup backup:state.backups)rows.add(publicBackup(backup));return map("revision",state.revision,"generationCount",state.generations.size(),"backups",rows,"source","android-owned-encrypted-storage","scope","same-install","authentication","os-vault");}
    private String currentKeyHash(State state)throws Exception{return state.version==2?state.currentKeyHash:port.registeredKeyHash();}
    private void verifyCurrent(State state,String key)throws Exception{String expected=currentKeyHash(state);if(expected==null||!expected.equals(hash(key)))throw new Failure("STORAGE_ERROR");}
    private Object rotate(Map<String,Object> args,State state)throws Exception{
        long revision=state.revision;if(number(args.get("expectedRevision"),MAX_REVISION)!=revision)throw new Failure("STORAGE_ERROR");if(revision>=MAX_REVISION||state.generations.size()>=8)throw new Failure("RESOURCE_EXHAUSTED");
        String oldKey=(String)args.get("oldKey"),newKey=(String)args.get("newKey");verifyCurrent(state,oldKey);
        byte[] before=encode(state);state.version=2;state.currentKeyHash=hash(oldKey);String target=UUID.randomUUID().toString(),destination="g:"+target;state.journal=journal("rotate",target,revision);write(state,before);byte[] prepared=encode(state);
        port.prepare(destination);port.backup("original".equals(state.current)?"original":"g:"+state.current,destination);Pair original=port.pair(destination);if(original==null||!original.valid())throw new Failure("STORAGE_ERROR");state.journal.pair=original;state.journal.keyHash=hash(oldKey);write(state,prepared);prepared=encode(state);auth(destination,original,oldKey);
        port.rotate(destination,namespace,oldKey,newKey);check();Pair candidate=port.pair(destination);if(candidate==null||!candidate.valid())throw new Failure("STORAGE_ERROR");state.journal.pair=candidate;state.journal.keyHash=hash(newKey);write(state,prepared);prepared=encode(state);auth(destination,candidate,newKey);
        state.generations.add(target);state.current=target;state.currentKeyHash=hash(newKey);state.revision=revision+1;state.journal=null;write(state,prepared);
        return map("requestId",args.get("requestId"),"rotated",true,"revision",state.revision,"source","android-owned-encrypted-storage","scope","same-install","authentication","os-vault");
    }
    private Object mutation(String action,Map<String,Object> args,State state)throws Exception{
        long revision=state.revision;if(number(args.get("expectedRevision"),MAX_REVISION)!=revision)throw new Failure("STORAGE_ERROR");if(revision>=MAX_REVISION)throw new Failure("RESOURCE_EXHAUSTED");
        boolean backup=action.equals(OPERATIONS.get(2)),restore=action.equals(OPERATIONS.get(3));if(backup&&state.backups.size()>=4||restore&&state.generations.size()>=8)throw new Failure("RESOURCE_EXHAUSTED");Backup selected=null;if(!backup){for(Backup row:state.backups)if(row.token.equals(args.get("token")))selected=row;if(selected==null)throw new Failure("INVALID_ARGUMENT");}
        String key=(String)args.get("key"),target=backup?"eb1."+UUID.randomUUID():restore?UUID.randomUUID().toString():(String)args.get("token"),kind=backup?"backup":restore?"restore":"release",destination=restore?"g:"+target:location(target);
        if(backup)verifyCurrent(state,key);if(restore)verifyCurrent(state,args.containsKey("currentKey")?(String)args.get("currentKey"):key);
        if(restore){if(!selected.keyHash.equals(hash(key)))throw new Failure("STORAGE_ERROR");check();Pair authenticated=port.pair(location(selected.token));if(authenticated==null||!authenticated.valid()||!authenticated.equals(selected.pair))throw new Failure("STORAGE_ERROR");check();}
        byte[] before=encode(state);state.journal=journal(kind,target,revision);write(state,before);byte[] prepared=encode(state);
        if(backup||restore){port.prepare(destination);if(backup)port.backup("original".equals(state.current)?"original":"g:"+state.current,destination);else port.restore(location(selected.token),destination);Pair pair=port.pair(destination);if(pair==null||!pair.valid()||restore&&!pair.equals(selected.pair))throw new Failure("STORAGE_ERROR");
            state.journal.pair=pair;state.journal.keyHash=hash(key);write(state,prepared);prepared=encode(state);auth(destination,pair,key);
            if(backup){selected=new Backup();selected.token=target;selected.revision=revision+1;selected.bytes=pair.bytes();selected.createdAt=System.currentTimeMillis();selected.keyHash=hash(key);selected.pair=pair;state.backups.add(selected);}else{state.generations.add(target);state.current=target;}
        }else{port.remove(destination);final String released=target;state.backups.removeIf(row->row.token.equals(released));}
        if(restore&&state.version==2)state.currentKeyHash=hash(key);state.revision=revision+1;state.journal=null;write(state,prepared);
        if(backup){Map<String,Object> row=publicBackup(selected);row.putAll(map("source","android-owned-encrypted-storage","scope","same-install","authentication","os-vault"));return map("requestId",args.get("requestId"),"backup",row);}
        return map("requestId",args.get("requestId"),restore?"restored":"released",true,"revision",state.revision,"source","android-owned-encrypted-storage","scope","same-install","authentication","os-vault");
    }
    Map<String,Object> perform(String action,Map<String,Object> args){synchronized(MizarEncryptedStorageMaintenance.class){
        boolean acquired=false;physicalUnknown=false;Map<String,Object> packet=null;
        try{
            int index=OPERATIONS.indexOf(action);if(index<0)throw new Failure("UNSUPPORTED");
            if(index==0)exact(args,"namespace");else if(index==1)exact(args,"namespace","id");else if(index==2)exact(args,"namespace","id","key","expectedRevision","requestId","timeout");else if(index==3){if(args.containsKey("currentKey"))exact(args,"namespace","id","key","currentKey","token","expectedRevision","requestId","timeout");else exact(args,"namespace","id","key","token","expectedRevision","requestId","timeout");}else if(index==5)exact(args,"namespace","id","oldKey","newKey","expectedRevision","requestId","timeout");else exact(args,"namespace","id","token","expectedRevision","requestId","timeout");
            if(!namespace.equals(args.get("namespace"))||index>0&&!id.equals(args.get("id")))throw new Failure("INVALID_ARGUMENT");
            if(index==0)return packet=success(capabilities());
            long timeout=index==1?30000:number(args.get("timeout"),120000);if(timeout<1)throw new Failure("INVALID_ARGUMENT");deadline=System.nanoTime()+timeout*1000000L;
            if(index>1){Object request=args.get("requestId");if(!(request instanceof String)||((String)request).length()>96||!((String)request).matches("encrypted-maintenance-[1-9][0-9]*-[1-9][0-9]*"))throw new Failure("INVALID_ARGUMENT");number(args.get("expectedRevision"),MAX_REVISION);if((index==2||index==3)&&!validKey(args.get("key"))||args.containsKey("currentKey")&&!validKey(args.get("currentKey"))||index==5&&(!validKey(args.get("oldKey"))||!validKey(args.get("newKey"))||args.get("oldKey").equals(args.get("newKey"))))throw new Failure("INVALID_ARGUMENT");if((index==3||index==4)&&!token(args.get("token")))throw new Failure("INVALID_ARGUMENT");}
            if(BLOCKED.containsKey(slot))return packet=failed("STORAGE_ERROR",false);acquired=port.lease(true);if(!acquired)throw new Failure("RESOURCE_EXHAUSTED");State state=load();Object result=index==1?info(state):index==5?rotate(args,state):mutation(action,args,state);check();return packet=success(result);
        }catch(PhysicalUnknown|MizarSecureStorage.MaintenanceUnknown error){physicalUnknown=true;BLOCKED.put(slot,error);return packet=failed("STORAGE_ERROR",false);}
        catch(Failure error){if(unknown(error)){physicalUnknown=true;BLOCKED.put(slot,error);}return packet=failed(error.code,!physicalUnknown);}catch(OutOfMemoryError error){return packet=failed("RESOURCE_EXHAUSTED",true);}catch(Exception error){if(unknown(error)){physicalUnknown=true;BLOCKED.put(slot,error);}return packet=failed("STORAGE_ERROR",!physicalUnknown);}
        finally{if(acquired&&!physicalUnknown){try{if(!port.lease(false)){physicalUnknown=true;BLOCKED.put(slot,this);}}catch(Exception error){physicalUnknown=true;BLOCKED.put(slot,error);}}if(physicalUnknown&&packet!=null){packet.clear();packet.putAll(failed("STORAGE_ERROR",false));}}
    }}
    private static boolean validKey(Object key){return key instanceof String&&((String)key).matches("[!-~]{16}");}
    String resolveCurrentRoot()throws Exception{return resolveCurrentSelection().root;}
    Selection resolveCurrentSelection()throws Exception{synchronized(MizarEncryptedStorageMaintenance.class){if(BLOCKED.containsKey(slot))throw new Failure("STORAGE_ERROR");deadline=System.nanoTime()+30000000000L;boolean acquired=false;try{acquired=port.lease(true);if(!acquired)throw new Failure("RESOURCE_EXHAUSTED");byte[] bytes=port.protectedState();if(bytes==null){if(port.installationExists())throw new Failure("STORAGE_ERROR");return new Selection(port.root("original"),port.registeredKeyHash());}State state=load();return new Selection(port.root("original".equals(state.current)?"original":"g:"+state.current),currentKeyHash(state));}catch(Exception error){if(unknown(error)){physicalUnknown=true;BLOCKED.put(slot,error);}throw error;}finally{if(acquired&&!physicalUnknown){try{if(!port.lease(false))throw new PhysicalUnknown(port);}catch(Exception error){BLOCKED.put(slot,error);throw error;}}}}}
}
