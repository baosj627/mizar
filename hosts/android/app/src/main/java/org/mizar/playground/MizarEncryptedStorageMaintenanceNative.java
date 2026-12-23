package org.mizar.playground;

import android.content.Context;
import android.system.*;
import com.tencent.mmkv.MMKV;
import java.io.*;
import java.security.MessageDigest;
import java.nio.charset.StandardCharsets;
import java.util.*;
import org.json.JSONObject;

/** Original MMKV single-store APIs + isolated AndroidKeyStore purpose. IO
 * follows original owned-FD/no-follow/digest policy, never JSON export. */
final class MizarEncryptedStorageMaintenanceNative implements MizarEncryptedStorageMaintenance.Port {
    /** Includes constructor/resolver FD failures before transaction policy can
     * retain its port. A callback/quota alone is not ownership of the FD. */
    private static final Set<Throwable> UNKNOWN=Collections.newSetFromMap(new IdentityHashMap<>());
    private static synchronized void retainUnknown(Throwable error){UNKNOWN.add(error);}
    private final Context context;private final File original,container;private final String slotHash,store,namespace,id;
    MizarEncryptedStorageMaintenanceNative(Context context,String namespace,String id)throws Exception{
        this.context=context.getApplicationContext();this.namespace=namespace;this.id=id;original=new File(MizarMmkvStorage.maintenanceOriginalRoot(this.context));slotHash=MizarEncryptedStorageMaintenance.hash(namespace+"\0"+id);store="mizar.encrypted.v1."+slotHash;
        File base=this.context.getNoBackupFilesDir();directory(base,false);File parent=new File(base,"mizar-encrypted-snapshots-v1");directory(parent,true);container=new File(parent,slotHash);directory(container,true);
    }
    static synchronized boolean available(){return UNKNOWN.isEmpty()&&MizarSecureStorage.maintenanceAvailable();}
    /** SDK calls are synchronous, but an exception before an owned handle is
     * returned is not evidence of its retirement. Retain the exact native port
     * or original owner and slot; explicit false/null remains a known result. */
    static MMKV sdkOpen(Object owner,String store,String key,String root){try{return MMKV.mmkvWithID(store,MMKV.SINGLE_PROCESS_MODE,key,root);}catch(Throwable failure){MizarEncryptedStorageMaintenance.PhysicalUnknown unknown=new MizarEncryptedStorageMaintenance.PhysicalUnknown(owner);unknown.addSuppressed(failure);throw unknown;}}
    static boolean sdkBackup(Object owner,String store,String target,String source){try{return MMKV.backupOneToDirectory(store,target,source);}catch(Throwable failure){MizarEncryptedStorageMaintenance.PhysicalUnknown unknown=new MizarEncryptedStorageMaintenance.PhysicalUnknown(owner);unknown.addSuppressed(failure);throw unknown;}}
    static boolean sdkRestore(Object owner,String store,String source,String target){try{return MMKV.restoreOneMMKVFromDirectory(store,source,target);}catch(Throwable failure){MizarEncryptedStorageMaintenance.PhysicalUnknown unknown=new MizarEncryptedStorageMaintenance.PhysicalUnknown(owner);unknown.addSuppressed(failure);throw unknown;}}
    static Map<String,Object> perform(Context context,String action,String json,long entered){
        try{if(!available())return MizarEncryptedStorageMaintenance.failed("UNSUPPORTED",true);if(!MizarSecureStoragePolicy.validWire(json,8192))return MizarEncryptedStorageMaintenance.failed("INVALID_ARGUMENT",true);JSONObject object=new JSONObject(json);Map<String,Object> fields=new LinkedHashMap<>();for(Iterator<String> names=object.keys();names.hasNext();){String name=names.next();Object value=object.opt(name);fields.put(name,value==JSONObject.NULL?null:value);}String namespace=fields.get("namespace") instanceof String?(String)fields.get("namespace"):null;MizarSecureStoragePolicy.namespace(namespace);
            if(fields.containsKey("timeout")){Object value=fields.get("timeout");if(!(value instanceof Number)||((Number)value).doubleValue()!=((Number)value).longValue()||((Number)value).longValue()<1||((Number)value).longValue()>120000)return MizarEncryptedStorageMaintenance.failed("INVALID_ARGUMENT",true);long remaining=((Number)value).longValue()-(System.nanoTime()-entered)/1000000L;if(remaining<1)return MizarEncryptedStorageMaintenance.failed("TIMEOUT",true);fields.put("timeout",remaining);}
            if("getEncryptedStorageMaintenanceCapabilities".equals(action)){if(fields.size()!=1)return MizarEncryptedStorageMaintenance.failed("INVALID_ARGUMENT",true);MizarMmkvStorage.maintenanceOriginalRoot(context);Map<String,Object> packet=BridgeResult.success(MizarEncryptedStorageMaintenance.capabilities());packet.put("maintenancePhysicalComplete",true);return packet;}
            if(!MizarEncryptedStorageMaintenance.validId(fields.get("id")))return MizarEncryptedStorageMaintenance.failed("INVALID_ARGUMENT",true);
            String id=(String)fields.get("id"),registered=MizarMmkvStorage.maintenanceSlotFingerprint(context,namespace,id);if(registered==null)return MizarEncryptedStorageMaintenance.failed("INVALID_ARGUMENT",true);
            Object supplied="rotateEncryptedStorageKey".equals(action)?fields.get("oldKey"):"restoreEncryptedStorageBackup".equals(action)&&fields.containsKey("currentKey")?fields.get("currentKey"):fields.get("key");
            if(supplied instanceof String&&((String)supplied).matches("[!-~]{16}")&&!hasFootprint(context,MizarEncryptedStorageMaintenance.hash(namespace+"\0"+id))&&!registered.equals(MizarEncryptedStorageMaintenance.hash((String)supplied)))return MizarEncryptedStorageMaintenance.failed("STORAGE_ERROR",true);
            MizarEncryptedStorageMaintenanceNative port=new MizarEncryptedStorageMaintenanceNative(context,namespace,id);return new MizarEncryptedStorageMaintenance(namespace,id,port).perform(action,fields);
        }catch(MizarEncryptedStorageMaintenance.PhysicalUnknown|MizarSecureStorage.MaintenanceUnknown error){retainUnknown(error);return MizarEncryptedStorageMaintenance.failed("STORAGE_ERROR",false);}catch(MizarSecureStoragePolicy.Failure error){return MizarEncryptedStorageMaintenance.failed(error.code,true);}catch(Exception error){return MizarEncryptedStorageMaintenance.failed("STORAGE_ERROR",true);}
    }
    static String resolve(Context context,String namespace,String id)throws Exception{return selection(context,namespace,id).root;}
    static MizarEncryptedStorageMaintenance.Selection selection(Context context,String namespace,String id)throws Exception{synchronized(MizarEncryptedStorageMaintenance.class){try{
        if(!available())throw new MizarEncryptedStorageMaintenance.Failure("STORAGE_ERROR");String hash=MizarEncryptedStorageMaintenance.hash(namespace+"\0"+id),store="mizar.encrypted.v1."+hash;
        // Ordinary original CRUD does not initialize the new private purpose.
        // Files alone are insufficient: a surviving OS alias is also a binding
        // footprint. Once any footprint exists, authenticate the real pointer.
        if(!hasFootprint(context,hash)){boolean leased=MizarMmkvStorage.maintenanceLease(store,true);if(!leased)throw new MizarEncryptedStorageMaintenance.Failure("RESOURCE_EXHAUSTED");try{return new MizarEncryptedStorageMaintenance.Selection(MizarMmkvStorage.maintenanceOriginalRoot(context),MizarMmkvStorage.maintenanceSlotFingerprint(context,namespace,id));}finally{if(!MizarMmkvStorage.maintenanceLease(store,false))throw new MizarEncryptedStorageMaintenance.PhysicalUnknown(store);}}
        MizarEncryptedStorageMaintenanceNative port=new MizarEncryptedStorageMaintenanceNative(context,namespace,id);return new MizarEncryptedStorageMaintenance(namespace,id,port).resolveCurrentSelection();
    }catch(MizarEncryptedStorageMaintenance.PhysicalUnknown|MizarSecureStorage.MaintenanceUnknown error){retainUnknown(error);throw error;}}}
    private static boolean hasFootprint(Context context,String slot)throws Exception{
        File base=context.getApplicationContext().getNoBackupFilesDir();directory(base,false);File snapshots=new File(base,"mizar-encrypted-snapshots-v1");StructStat snapshotStat=stat(snapshots);if(snapshotStat!=null){directory(snapshots,false);if(stat(new File(snapshots,slot))!=null)return true;}
        File vault=new File(base,"mizar-encrypted-maintenance-v1");if(stat(vault)!=null){directory(vault,false);File[] files=vault.listFiles();if(files==null)throw new IOException();for(File file:files)if(file.getName().startsWith(slot+"."))return true;}
        return MizarSecureStorage.maintenanceHasKey(slot);
    }
    @Override public byte[] protectedState()throws Exception{return MizarSecureStorage.maintenanceRecord(context,slotHash,null,null,false);}
    @Override public void replaceProtectedState(byte[] expected,byte[] next)throws Exception{MizarSecureStorage.maintenanceRecord(context,slotHash,expected,next,true);}
    @Override public boolean installationExists()throws Exception{return stat(new File(container,"installation"))!=null;}
    @Override public void installation(String uuid,boolean create)throws Exception{
        if(!MizarEncryptedStorageMaintenance.uuid(uuid))throw new IOException();File file=new File(container,"installation");StructStat info=stat(file);byte[] expected=uuid.getBytes(StandardCharsets.US_ASCII);
        if(info==null){if(!create)throw new IOException();FileDescriptor fd=Os.open(file.getPath(),OsConstants.O_WRONLY|OsConstants.O_CREAT|OsConstants.O_EXCL|OsConstants.O_NOFOLLOW,0600);try{regular(fd,0);int offset=0;while(offset<expected.length){int wrote=Os.write(fd,expected,offset,expected.length-offset);if(wrote<=0)throw new IOException();offset+=wrote;}Os.fsync(fd);}finally{close(fd);}syncDirectory(container);}
        byte[] current=read(file,36);if(!Arrays.equals(current,expected))throw new IOException();
    }
    @Override public String root(String location)throws Exception{
        directory(container,false);if("original".equals(location)){directory(original,false);return original.getAbsolutePath();}
        if(location==null||!location.matches("[bg]:[0-9a-f]{8}-[0-9a-f]{4}-4[0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}"))throw new IOException();
        return new File(container,(location.charAt(0)=='b'?"backup-":"generation-")+location.substring(2)).getAbsolutePath();
    }
    @Override public void prepare(String location)throws Exception{File root=new File(root(location));if(stat(root)!=null)throw new IOException();directory(root,true);syncDirectory(container);}
    @Override public void remove(String location)throws Exception{
        if(location==null||!(location.startsWith("b:")||location.startsWith("g:")))throw new IOException();
        File root=new File(root(location));if(stat(root)==null)return;directory(root,false);File[] files=root.listFiles();if(files==null)throw new IOException();
        // Policy.load authenticates the journal and rejects a restore target
        // already present in committed generations before selecting g: here.
        // Older failed 1.3.17 restores may have used the SDK's exact custom-root
        // MD5 filename (including a CRC-only interrupted copy). This exception
        // is cleanup-only: never accept that layout as current or as a backup.
        String legacy=location.startsWith("g:")?legacyRestoreName(root,store):null;boolean canonical=false,historical=false;
        for(File file:files){String name=file.getName();if(name.equals(store)||name.equals(store+".crc"))canonical=true;else if(legacy!=null&&(name.equals(legacy)||name.equals(legacy+".crc")))historical=true;else throw new IOException();StructStat info=stat(file);if(info==null||!OsConstants.S_ISREG(info.st_mode)||info.st_nlink!=1)throw new IOException();}
        if(canonical&&historical)throw new IOException();
        for(File file:files)Os.remove(file.getPath());syncDirectory(root);Os.remove(root.getPath());syncDirectory(container);
    }
    @Override public MizarEncryptedStorageMaintenance.Pair pair(String location)throws Exception{File root=new File(root(location));directory(root,false);File[] files=root.listFiles();if(files==null)throw new IOException();if(!"original".equals(location)){for(File file:files)if(!file.getName().equals(store)&&!file.getName().equals(store+".crc"))throw new IOException();}
        MizarEncryptedStorageMaintenance.Pair pair=new MizarEncryptedStorageMaintenance.Pair(digest(new File(root,store)),digest(new File(root,store+".crc")));if(!MMKV.isFileValid(store,root.getPath()))throw new IOException();return pair;}
    @Override public void backup(String source,String destination)throws Exception{pair(source);File target=new File(root(destination));directory(target,false);if(!sdkBackup(this,store,target.getPath(),root(source)))throw new IOException();syncPair(destination);}
    @Override public void restore(String source,String destination)throws Exception{
        pair(source);if(destination==null||!destination.startsWith("g:"))throw new IOException();File target=new File(root(destination));directory(target,false);File[] files=target.listFiles();if(files==null||files.length!=0)throw new IOException();
        // Pinned MMKV 1.3.17 chooses its historical MD5 destination if the
        // logical data file does not exist in a custom root. In this freshly
        // prepared, exclusive candidate only, a closed zero-byte logical file
        // selects the SDK's existing correctPath branch. Do not open an MMKV,
        // pre-create a CRC, rename files, or alter original/committed snapshots.
        FileDescriptor placeholder=Os.open(new File(target,store).getPath(),OsConstants.O_WRONLY|OsConstants.O_CREAT|OsConstants.O_EXCL|OsConstants.O_NOFOLLOW,0600);
        try{regular(placeholder,0);Os.fsync(placeholder);}finally{close(placeholder);}syncDirectory(target);
        if(!sdkRestore(this,store,root(source),target.getPath()))throw new IOException();syncPair(destination);
    }
    private static String legacyRestoreName(File root,String store)throws Exception{byte[] digest=MessageDigest.getInstance("MD5").digest((root.getAbsolutePath()+"/"+store).getBytes(StandardCharsets.UTF_8));StringBuilder name=new StringBuilder();for(byte value:digest)name.append(String.format(Locale.ROOT,"%02x",value&255));return name.toString();}
    private void syncPair(String location)throws Exception{File root=new File(root(location));for(String name:Arrays.asList(store,store+".crc")){FileDescriptor fd=Os.open(new File(root,name).getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{regular(fd,MizarEncryptedStorageMaintenance.MAX_PAIR);Os.fsync(fd);}finally{close(fd);}}syncDirectory(root);}
    @Override public void validate(String location,String namespace,String key)throws Exception{
        String root=root(location);if(!MMKV.isFileValid(store,root))throw new IOException();MMKV kv=sdkOpen(this,store,key,root);if(kv==null)throw new IOException();Throwable failure=null;
        try{if(!"mizar.encrypted.v1".equals(kv.decodeString("@format",null)))throw new IOException();String[] keys=kv.allKeys();long total=0;int count=0;if(keys!=null)for(String name:keys){if("@format".equals(name))continue;if(!name.startsWith(namespace)||!StorageMigration.validNamespacedKey(name))throw new IOException();String value=kv.decodeString(name,null);if(value==null||!StorageMigration.validJson(value))throw new IOException();int size=MizarSecureStoragePolicy.utf8(value).length;if(size>2097152||(total+=size)>33554432||++count>4096)throw new IOException();}}
        catch(Exception|Error error){failure=error;throw error;}finally{try{kv.close();}catch(Throwable error){MizarEncryptedStorageMaintenance.PhysicalUnknown unknown=new MizarEncryptedStorageMaintenance.PhysicalUnknown(kv);if(failure!=null)unknown.addSuppressed(failure);throw unknown;}}
        // MMKV 1.3.17 has no public readonly flag. Policy compares every byte of
        // this disposable candidate before/after decode; original/backup stay
        // untouched and any changed candidate can never become current.
    }
    @Override public String registeredKeyHash()throws Exception{return MizarMmkvStorage.maintenanceSlotFingerprint(context,namespace,id);}
    private String logicalDigest(MMKV kv,String namespace)throws Exception{
        if(!"mizar.encrypted.v1".equals(kv.decodeString("@format",null)))throw new IOException();String[] names=kv.allKeys();if(names==null||names.length>4097)throw new IOException();Arrays.sort(names);MessageDigest digest=MessageDigest.getInstance("SHA-256");long total=0;int count=0;Set<String> seen=new HashSet<>();
        for(String name:names){if("@format".equals(name))continue;if(!seen.add(name)||!name.startsWith(namespace)||!StorageMigration.validNamespacedKey(name))throw new IOException();String value=kv.decodeString(name,null);if(value==null||!StorageMigration.validJson(value))throw new IOException();byte[] bytes=MizarSecureStoragePolicy.utf8(value),key=MizarSecureStoragePolicy.utf8(name);if(bytes.length>2097152||(total+=bytes.length)>33554432||++count>4096)throw new IOException();for(byte[] field:Arrays.asList(key,bytes)){digest.update(java.nio.ByteBuffer.allocate(4).putInt(field.length).array());digest.update(field);}}
        StringBuilder out=new StringBuilder();for(byte value:digest.digest())out.append(String.format(Locale.ROOT,"%02x",value&255));return out.toString();
    }
    @Override public void rotate(String location,String namespace,String oldKey,String newKey)throws Exception{
        if(location==null||!location.startsWith("g:"))throw new IOException();String root=root(location);MMKV kv=sdkOpen(this,store,oldKey,root);if(kv==null)throw new IOException();Throwable failure=null;
        String before=null;try{before=logicalDigest(kv,namespace);if(!kv.reKey(newKey)||!newKey.equals(kv.cryptKey())||!before.equals(logicalDigest(kv,namespace)))throw new IOException();kv.sync();}
        catch(Exception|Error error){failure=error;throw error;}finally{try{kv.close();}catch(Throwable error){MizarEncryptedStorageMaintenance.PhysicalUnknown unknown=new MizarEncryptedStorageMaintenance.PhysicalUnknown(kv);if(failure!=null)unknown.addSuppressed(failure);throw unknown;}}
        kv=sdkOpen(this,store,newKey,root);if(kv==null)throw new IOException();failure=null;try{if(!before.equals(logicalDigest(kv,namespace)))throw new IOException();}catch(Exception|Error error){failure=error;throw error;}finally{try{kv.close();}catch(Throwable error){MizarEncryptedStorageMaintenance.PhysicalUnknown unknown=new MizarEncryptedStorageMaintenance.PhysicalUnknown(kv);if(failure!=null)unknown.addSuppressed(failure);throw unknown;}}syncPair(location);
    }
    @Override public boolean lease(boolean acquire)throws Exception{return MizarMmkvStorage.maintenanceLease(store,acquire);}
    private static StructStat stat(File path)throws Exception{try{return Os.lstat(path.getPath());}catch(ErrnoException error){if(error.errno==OsConstants.ENOENT)return null;throw error;}}
    private static void directory(File path,boolean create)throws Exception{StructStat info=stat(path);if(info==null&&create){Os.mkdir(path.getPath(),0700);info=stat(path);}if(info==null||!OsConstants.S_ISDIR(info.st_mode))throw new IOException();}
    private static StructStat regular(FileDescriptor fd,long maximum)throws Exception{StructStat info=Os.fstat(fd);if(!OsConstants.S_ISREG(info.st_mode)||info.st_nlink!=1||info.st_size<0||info.st_size>maximum)throw new IOException();return info;}
    private static void close(FileDescriptor fd){try{Os.close(fd);}catch(Exception error){throw new MizarEncryptedStorageMaintenance.PhysicalUnknown(fd);}}
    private static void syncDirectory(File root)throws Exception{FileDescriptor fd=Os.open(root.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{if(!OsConstants.S_ISDIR(Os.fstat(fd).st_mode))throw new IOException();Os.fsync(fd);}finally{close(fd);}}
    private static byte[] read(File path,int maximum)throws Exception{StructStat before=stat(path);if(before==null||before.st_size<1||before.st_size>maximum||!OsConstants.S_ISREG(before.st_mode)||before.st_nlink!=1)throw new IOException();FileDescriptor fd=Os.open(path.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{StructStat opened=regular(fd,maximum);if(before.st_ino!=opened.st_ino||before.st_dev!=opened.st_dev||before.st_size!=opened.st_size)throw new IOException();byte[] out=new byte[(int)opened.st_size];int offset=0;while(offset<out.length){int count=Os.read(fd,out,offset,out.length-offset);if(count<=0)throw new IOException();offset+=count;}byte[] tail=new byte[1];if(Os.read(fd,tail,0,1)!=0)throw new IOException();return out;}finally{close(fd);}}
    private static MizarEncryptedStorageMaintenance.FileDigest digest(File path)throws Exception{StructStat before=stat(path);if(before==null||before.st_size<1||before.st_size>MizarEncryptedStorageMaintenance.MAX_PAIR||!OsConstants.S_ISREG(before.st_mode)||before.st_nlink!=1)throw new IOException();FileDescriptor fd=Os.open(path.getPath(),OsConstants.O_RDONLY|OsConstants.O_NOFOLLOW,0);try{StructStat opened=regular(fd,MizarEncryptedStorageMaintenance.MAX_PAIR);if(before.st_ino!=opened.st_ino||before.st_dev!=opened.st_dev||before.st_size!=opened.st_size)throw new IOException();MessageDigest digest=MessageDigest.getInstance("SHA-256");byte[] buffer=new byte[32768];long count=0;int read;while((read=Os.read(fd,buffer,0,buffer.length))>0){count+=read;if(count>opened.st_size)throw new IOException();digest.update(buffer,0,read);}StructStat after=regular(fd,MizarEncryptedStorageMaintenance.MAX_PAIR);if(read<0||count!=opened.st_size||after.st_size!=opened.st_size||after.st_ino!=opened.st_ino||after.st_dev!=opened.st_dev)throw new IOException();StringBuilder result=new StringBuilder();for(byte item:digest.digest())result.append(String.format(Locale.ROOT,"%02x",item&255));return new MizarEncryptedStorageMaintenance.FileDigest(count,result.toString());}finally{close(fd);}}
}
