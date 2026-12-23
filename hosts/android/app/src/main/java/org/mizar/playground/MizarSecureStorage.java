package org.mizar.playground;

import android.content.Context;
import android.security.keystore.KeyGenParameterSpec;
import android.security.keystore.KeyProperties;
import android.system.*;
import org.json.JSONObject;
import java.io.*;
import java.nio.channels.FileLock;
import java.security.*;
import javax.crypto.*;
import javax.crypto.spec.GCMParameterSpec;
import java.util.*;

/** AndroidKeyStore protects keys; a whole namespace is authenticated before any mutation.
 * No MMKV migration, plaintext fallback, exported key, biometric prompt or key repair. */
final class MizarSecureStorage {
    static final List<String> OPERATIONS = MizarSecureStoragePolicy.OPERATIONS;
    static boolean available() { try { return Security.getProvider("AndroidKeyStore") != null && Cipher.getInstance("AES/GCM/NoPadding") != null; } catch (Exception error) { return false; } }
    /** Private purpose only: unknown close retains exact FD/lock objects. */
    static final class CheckpointUnknown extends RuntimeException {final Object physical;CheckpointUnknown(Object physical){super("Private checkpoint physical close is unknown.");this.physical=physical;}}
    private static final Set<CheckpointUnknown> CHECKPOINT_UNKNOWN=Collections.newSetFromMap(new IdentityHashMap<>());
    /** Public legacy replies remain typed STORAGE_ERROR. Unknown physical
     * retirement is held separately, never cleared across the private purpose. */
    static final class StorageCloseUnknown extends RuntimeException {final Object physical;StorageCloseUnknown(Object physical){super("Protected storage physical close is unknown.");this.physical=physical;}}
    private static final Set<StorageCloseUnknown> STORAGE_CLOSE_UNKNOWN=Collections.newSetFromMap(new IdentityHashMap<>());
    /** An isolated native-only purpose, not public KV or download checkpoints. */
    static final class MaintenanceUnknown extends RuntimeException { final Object physical; MaintenanceUnknown(Object value){super("Local maintenance physical retirement is unknown.");physical=value;} }
    private static final Set<MaintenanceUnknown> MAINTENANCE_UNKNOWN=Collections.newSetFromMap(new IdentityHashMap<>());
    private static final ThreadLocal<Boolean> MAINTENANCE_PURPOSE=new ThreadLocal<>();
    /** Native OS jobs have a third isolated purpose; public KV and maintenance
     * can neither authenticate nor clear this task table. */
    static final class BackgroundUnknown extends RuntimeException {final Object physical;BackgroundUnknown(Object value){super("Background task physical retirement is unknown.");physical=value;}}
    private static final Set<BackgroundUnknown> BACKGROUND_UNKNOWN=Collections.newSetFromMap(new IdentityHashMap<>());
    private static final ThreadLocal<Boolean> BACKGROUND_PURPOSE=new ThreadLocal<>();
    static synchronized boolean backgroundAvailable(){return BACKGROUND_UNKNOWN.isEmpty()&&available();}
    static synchronized boolean maintenanceAvailable(){return MAINTENANCE_UNKNOWN.isEmpty()&&available();}
    /** Read-only identity probe for the original MMKV open path. No alias or
     * record is created; a lost file with a surviving key is never mistaken for
     * an untouched legacy slot. This is native-only, not a public vault API. */
    static synchronized boolean maintenanceHasKey(String slot)throws Exception{if(!slot.matches("[0-9a-f]{64}"))throw MizarSecureStoragePolicy.invalid();if(!maintenanceAvailable())throw MizarSecureStoragePolicy.corrupt();KeyStore keys=KeyStore.getInstance("AndroidKeyStore");keys.load(null);return keys.containsAlias("mizar.encrypted.maintenance.v1."+slot);}
    private static RuntimeException purposeUnknown(Object physical){if(Boolean.TRUE.equals(BACKGROUND_PURPOSE.get())){BackgroundUnknown error=new BackgroundUnknown(physical);synchronized(MizarSecureStorage.class){BACKGROUND_UNKNOWN.add(error);}return error;}if(Boolean.TRUE.equals(MAINTENANCE_PURPOSE.get())){MaintenanceUnknown error=new MaintenanceUnknown(physical);synchronized(MizarSecureStorage.class){MAINTENANCE_UNKNOWN.add(error);}return error;}return rememberStorageUnknown(physical);}
    /** Reuses the original authenticated CAS/FD writer, with a fixed native-only
     * root, alias and AAD. No URL, headers or raw token belongs in this table. */
    static synchronized byte[] backgroundRecord(Context context,String slot,byte[] expected,byte[] next,boolean replace)throws Exception{
        if(!backgroundAvailable())throw MizarSecureStoragePolicy.corrupt();
        BACKGROUND_PURPOSE.set(Boolean.TRUE);
        try{return isolatedRecord(context,slot,expected,next,replace,true);}finally{BACKGROUND_PURPOSE.remove();}
    }
    /** Authenticated record CAS reuses the actual OS vault's original provider,
     * no-follow owned descriptors and durable atomic writer. Neither public
     * clear nor checkpoint actions can select this root/alias/AAD. No export. */
    static synchronized byte[] maintenanceRecord(Context context,String slot,byte[] expected,byte[] next,boolean replace)throws Exception{
        if(!slot.matches("[0-9a-f]{64}"))throw MizarSecureStoragePolicy.invalid();
        if(!maintenanceAvailable())throw MizarSecureStoragePolicy.corrupt();
        if(next!=null&&(next.length<1||next.length>65536))throw MizarSecureStoragePolicy.invalid();
        MAINTENANCE_PURPOSE.set(Boolean.TRUE);
        try{return isolatedRecord(context,slot,expected,next,replace,false);}finally{MAINTENANCE_PURPOSE.remove();}
    }
    private static byte[] isolatedRecord(Context context,String slot,byte[] expected,byte[] next,boolean replace,boolean background)throws Exception{
        if(!slot.matches("[0-9a-f]{64}"))throw MizarSecureStoragePolicy.invalid();
        if(next!=null&&(next.length<1||next.length>65536))throw MizarSecureStoragePolicy.invalid();
            File base=context.getNoBackupFilesDir();directory(base);File root=new File(base,background?"mizar-background-downloads-v1":"mizar-encrypted-maintenance-v1");directory(root);
            String alias=(background?"mizar.background.download.v1.":"mizar.encrypted.maintenance.v1.")+slot;File target=new File(root,slot+".store"),lockPath=new File(root,slot+".lock");
            FileDescriptor lockFd=Os.open(lockPath.getPath(),OsConstants.O_RDWR|OsConstants.O_CREAT|OsConstants.O_NOFOLLOW,0600);
            try(FileOutputStream lock=output(lockFd,false);AutoCloseable held=heldLock(lock.getChannel().lock(),false)){
                regularFd(lockFd,0);directory(root);File[] files=root.listFiles();if(files==null)throw MizarSecureStoragePolicy.corrupt();
                for(File file:files)if(file.getName().startsWith(slot+".")&&!file.equals(target)&&!file.equals(lockPath))throw MizarSecureStoragePolicy.corrupt();
                KeyStore keys=KeyStore.getInstance("AndroidKeyStore");keys.load(null);boolean keyExists=keys.containsAlias(alias),exists=stat(target)!=null;
                if(keyExists!=exists)throw MizarSecureStoragePolicy.corrupt();SecretKey secret=null;byte[] clear=null;
                byte[] aad=MizarSecureStoragePolicy.utf8((background?"MIZAR-BACKGROUND-DOWNLOAD-AEAD-1\n":"MIZAR-ENCRYPTED-MAINTENANCE-AEAD-1\n")+slot);
                if(exists){Key nativeKey=keys.getKey(alias,null);if(!(nativeKey instanceof SecretKey))throw MizarSecureStoragePolicy.corrupt();secret=(SecretKey)nativeKey;byte[] packet=read(target,false);try{if(packet.length<33||packet[0]!=1)throw MizarSecureStoragePolicy.corrupt();Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.DECRYPT_MODE,secret,new GCMParameterSpec(128,Arrays.copyOfRange(packet,1,13)));cipher.updateAAD(aad);clear=cipher.doFinal(packet,13,packet.length-13);if(clear.length<1||clear.length>65536)throw MizarSecureStoragePolicy.corrupt();}finally{Arrays.fill(packet,(byte)0);}}
                if(!replace)return clear;
                try{
                    if(!Arrays.equals(clear,expected)||next==null)throw MizarSecureStoragePolicy.corrupt();
                    if(secret==null){KeyGenerator generator=KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore");generator.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT|KeyProperties.PURPOSE_DECRYPT).setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build());secret=generator.generateKey();}
                    Cipher cipher=Cipher.getInstance("AES/GCM/NoPadding");cipher.init(Cipher.ENCRYPT_MODE,secret);byte[] nonce=cipher.getIV();if(nonce==null||nonce.length!=12)throw MizarSecureStoragePolicy.corrupt();cipher.updateAAD(aad);byte[] ciphertext=cipher.doFinal(next),packet=new byte[13+ciphertext.length];packet[0]=1;System.arraycopy(nonce,0,packet,1,12);System.arraycopy(ciphertext,0,packet,13,ciphertext.length);try{atomic(root,target,packet,false);}finally{Arrays.fill(packet,(byte)0);Arrays.fill(ciphertext,(byte)0);}return null;
                }finally{if(clear!=null)Arrays.fill(clear,(byte)0);}
            }
    }
    static synchronized boolean checkpointAvailable(){return CHECKPOINT_UNKNOWN.isEmpty()&&available();}
    private static CheckpointUnknown rememberUnknown(Object physical){CheckpointUnknown failure=new CheckpointUnknown(physical);synchronized(MizarSecureStorage.class){CHECKPOINT_UNKNOWN.add(failure);}return failure;}
    private static StorageCloseUnknown rememberStorageUnknown(Object physical){StorageCloseUnknown failure=new StorageCloseUnknown(physical);synchronized(MizarSecureStorage.class){STORAGE_CLOSE_UNKNOWN.add(failure);}return failure;}
    private static CheckpointUnknown unknown(Throwable error){if(error instanceof CheckpointUnknown)return(CheckpointUnknown)error;for(Throwable suppressed:error.getSuppressed()){CheckpointUnknown found=unknown(suppressed);if(found!=null)return found;}return error.getCause()==null?null:unknown(error.getCause());}
    static synchronized Map<String,Object> perform(Context context, String action, String json) {
        if(!STORAGE_CLOSE_UNKNOWN.isEmpty())return BridgeResult.failure("STORAGE_ERROR","Protected storage physical retirement is unknown; existing data was not cleared.");
        try { return BridgeResult.success(run(context.getNoBackupFilesDir(), action, json)); }
        catch (MizarSecureStoragePolicy.Failure failure) { return BridgeResult.failure(failure.code, "Protected storage operation did not complete; existing data was not cleared."); }
        catch (Exception error) { return BridgeResult.failure("STORAGE_ERROR", "Protected storage operation did not complete; no plaintext fallback."); }
        catch (OutOfMemoryError error) { return BridgeResult.failure("RESOURCE_EXHAUSTED", "Protected storage memory budget exceeded."); }
    }
    /** Native-only reserved purpose. Never registered in OPERATIONS and never
     * reachable through public clearSecureStorage or arbitrary public keys. */
    static synchronized Map<String,Object> checkpointPerform(Context context,String action,String json) {
        return checkpointPurpose(context,action,json,false);
    }
    /** Only native bounded expiry maintenance; JS never selects a hashed purpose. */
    static synchronized Map<String,Object> checkpointPerformHash(Context context,String action,String json) {
        if(!Arrays.asList("list","get","remove","markRetiring").contains(action))return BridgeResult.failure("UNSUPPORTED","Hashed checkpoint maintenance cannot create or clear a purpose.");
        return checkpointPurpose(context,action,json,true);
    }
    private static Map<String,Object> checkpointPurpose(Context context,String action,String json,boolean hashed) {
        if(!checkpointAvailable())return BridgeResult.failure("STORAGE_ERROR","Private checkpoint provider is blocked; existing ownership stays retained.");
        try { return BridgeResult.success(run(context.getNoBackupFilesDir(),action,json,true,hashed)); }
        catch (MizarSecureStoragePolicy.Failure failure) { CheckpointUnknown close=unknown(failure);if(close!=null)throw close;return BridgeResult.failure(failure.code,"Protected checkpoint authentication did not complete; retained media stays charged."); }
        catch (Exception error) { CheckpointUnknown close=unknown(error);if(close!=null)throw close;return BridgeResult.failure("STORAGE_ERROR","Protected checkpoint authentication did not complete; no plaintext fallback."); }
        catch (OutOfMemoryError error) { return BridgeResult.failure("RESOURCE_EXHAUSTED","Protected checkpoint budget exceeded."); }
    }
    private static Object run(File base, String action, String json) throws Exception {
        return run(base,action,json,false);
    }
    private static Object run(File base, String action, String json,boolean checkpoint) throws Exception {
        return run(base,action,json,checkpoint,false);
    }
    private static Object run(File base, String action, String json,boolean checkpoint,boolean hashed) throws Exception {
        if (!(checkpoint?Arrays.asList("list","get","put","remove","markRetiring"):OPERATIONS).contains(action)) throw new MizarSecureStoragePolicy.Failure("UNSUPPORTED");
        boolean retiring=checkpoint&&hashed&&"markRetiring".equals(action);if("markRetiring".equals(action)&&!retiring)throw new MizarSecureStoragePolicy.Failure("UNSUPPORTED");
        boolean list=checkpoint&&"list".equals(action),set=checkpoint?"put".equals(action):"setSecureStorage".equals(action),get=checkpoint?"get".equals(action):"getSecureStorage".equals(action),remove=checkpoint?"remove".equals(action):"removeSecureStorage".equals(action);
        // Validate depth/Unicode/duplicate fields before JSONObject recursion.
        if (!MizarSecureStoragePolicy.validWire(json,checkpoint?65536:32768)) throw MizarSecureStoragePolicy.invalid(); JSONObject args = new JSONObject(json);
        String namespaceField=hashed?"namespaceHash":"namespace";
        List<String> allowed = list||"clearSecureStorage".equals(action) ? Collections.singletonList(namespaceField) : set ? Arrays.asList(namespaceField,"key","valueJson") : retiring?Arrays.asList(namespaceField,"key","expectedRevision"):Arrays.asList(namespaceField,"key");
        if (args.length() != allowed.size()) throw MizarSecureStoragePolicy.invalid(); Iterator<String> names = args.keys(); while (names.hasNext()) if (!allowed.contains(names.next())) throw MizarSecureStoragePolicy.invalid();
        String namespace = text(args.opt(namespaceField));if(hashed){if(!namespace.matches("[0-9a-f]{64}"))throw MizarSecureStoragePolicy.invalid();}else namespace=MizarSecureStoragePolicy.namespace(namespace);String key = allowed.contains("key") ? MizarSecureStoragePolicy.key(text(args.opt("key"))) : null;
        String value = allowed.contains("valueJson") ? MizarSecureStoragePolicy.value(text(args.opt("valueJson")),checkpoint?16384:MizarSecureStoragePolicy.VALUE_BYTES) : null;
        if (!available()) throw new MizarSecureStoragePolicy.Failure("UNSUPPORTED");
        directory(base); File root = new File(base,checkpoint?"mizar-download-checkpoints-v1":"mizar-secure-v1"); directory(root); String digest = hashed?namespace:hash(namespace),boundNamespace=checkpoint?digest:namespace, alias = (checkpoint?"mizar.download.checkpoint.v1.":"mizar.secure.v1.") + digest;
        File target = new File(root,digest + ".store"), lockPath = new File(root,digest + ".lock");
        FileDescriptor lockFd = Os.open(lockPath.getPath(), OsConstants.O_RDWR | OsConstants.O_CREAT | OsConstants.O_NOFOLLOW,0600);
        try (FileOutputStream lock = output(lockFd,checkpoint);AutoCloseable held=heldLock(lock.getChannel().lock(),checkpoint)) {
            regularFd(lockFd, 0); directory(root);
            File[] files = root.listFiles(); if (files == null) throw MizarSecureStoragePolicy.corrupt();
            for (File file : files) if (file.getName().startsWith(digest + ".") && !file.equals(target) && !file.equals(lockPath)) throw MizarSecureStoragePolicy.corrupt();
            KeyStore keys = KeyStore.getInstance("AndroidKeyStore"); keys.load(null); boolean keyExists = keys.containsAlias(alias), exists = stat(target) != null;
            if (keyExists != exists) throw MizarSecureStoragePolicy.corrupt();
            LinkedHashMap<String,String> entries = new LinkedHashMap<>(); SecretKey secret = null;
            if (exists) {
                Key nativeKey = keys.getKey(alias,null); if (!(nativeKey instanceof SecretKey)) throw MizarSecureStoragePolicy.corrupt(); secret = (SecretKey)nativeKey;
                byte[] packet = read(target,checkpoint), clear = null;
                try { if (packet.length < 33 || packet[0] != 1) throw MizarSecureStoragePolicy.corrupt(); Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.DECRYPT_MODE,secret,new GCMParameterSpec(128,Arrays.copyOfRange(packet,1,13))); cipher.updateAAD(aad(boundNamespace,checkpoint)); clear = cipher.doFinal(packet,13,packet.length-13); entries = MizarSecureStoragePolicy.decode(boundNamespace,clear,checkpoint); }
                finally { Arrays.fill(packet,(byte)0); if (clear != null) Arrays.fill(clear,(byte)0); }
            }
            if(list){List<Map<String,Object>> rows=new ArrayList<>();for(Map.Entry<String,String> entry:entries.entrySet())rows.add(map("key",entry.getKey(),"valueJson",entry.getValue()));return map("purpose","download-checkpoint-v1","namespaceHash",digest,"entries",rows);}
            if (get) return checkpoint?map("purpose","download-checkpoint-v1","namespaceHash",digest,"valueJson",entries.get(key)):map("valueJson",entries.get(key));
            if(retiring){String stored=entries.get(key);if(stored==null)throw MizarSecureStoragePolicy.corrupt();JSONObject record=new JSONObject(stored);Map<String,Object> fields=new LinkedHashMap<>();for(Iterator<String> fieldNames=record.keys();fieldNames.hasNext();){String name=fieldNames.next();Object item=record.get(name);fields.put(name,item==JSONObject.NULL?null:item);}Map<String,Object> next=checkpointRetiringRecord(fields,digest,key,args.opt("expectedRevision"));if("retiring".equals(fields.get("state")))return null;entries.put(key,new JSONObject(next).toString());}
            if (remove && !entries.containsKey(key)) return map("removed",false);
            int oldCount = entries.size(); boolean removed = false;
            if (set) entries.put(key,value); else if (remove) removed = entries.remove(key) != null; else if(!retiring) entries.clear();
            MizarSecureStoragePolicy.quota(entries,checkpoint?16384:MizarSecureStoragePolicy.VALUE_BYTES,checkpoint?16:MizarSecureStoragePolicy.ENTRIES);
            if (!exists && !set) return map("removedCount",0,"scope","namespace");
            // Full quota and serialization preflight precedes the first irreversible OS key creation.
            byte[] clear = MizarSecureStoragePolicy.encode(boundNamespace,entries,checkpoint), ciphertext = null, packet = null;
            try {
                if (secret == null) { KeyGenerator generator = KeyGenerator.getInstance(KeyProperties.KEY_ALGORITHM_AES,"AndroidKeyStore"); generator.init(new KeyGenParameterSpec.Builder(alias,KeyProperties.PURPOSE_ENCRYPT | KeyProperties.PURPOSE_DECRYPT).setKeySize(256).setBlockModes(KeyProperties.BLOCK_MODE_GCM).setEncryptionPaddings(KeyProperties.ENCRYPTION_PADDING_NONE).setRandomizedEncryptionRequired(true).build()); secret = generator.generateKey(); }
                Cipher cipher = Cipher.getInstance("AES/GCM/NoPadding"); cipher.init(Cipher.ENCRYPT_MODE,secret); byte[] nonce = cipher.getIV(); if (nonce == null || nonce.length != 12) throw MizarSecureStoragePolicy.corrupt(); cipher.updateAAD(aad(boundNamespace,checkpoint)); ciphertext = cipher.doFinal(clear);
                packet = new byte[13 + ciphertext.length]; packet[0] = 1; System.arraycopy(nonce,0,packet,1,12); System.arraycopy(ciphertext,0,packet,13,ciphertext.length); if (packet.length > MizarSecureStoragePolicy.FILE_BYTES) throw MizarSecureStoragePolicy.corrupt(); atomic(root,target,packet,checkpoint);
            } finally { Arrays.fill(clear,(byte)0); if (ciphertext != null) Arrays.fill(ciphertext,(byte)0); if (packet != null) Arrays.fill(packet,(byte)0); }
            return set||retiring ? null : remove ? map("removed",removed) : map("removedCount",oldCount,"scope","namespace");
        }
    }
    private static byte[] aad(String namespace,boolean checkpoint) throws Exception { return MizarSecureStoragePolicy.utf8((checkpoint?"MIZAR-DOWNLOAD-CHECKPOINT-AEAD-1\n":"MIZAR-SECURE-AEAD-1\n") + namespace); }
    /** Pure transition only; run() calls this AFTER actual purpose auth/lock.
     * This helper is never registered as a public operation or file authority. */
    static Map<String,Object> checkpointRetiringRecord(Map<String,Object> fields,String namespaceHash,String id,Object expected)throws Exception{ManagedMediaStore.validateCheckpointRecord(fields,namespaceHash,id);Object revision=fields.get("revision");if(!(expected instanceof Number)||((Number)expected).doubleValue()!=((Number)expected).longValue()||((Number)expected).longValue()<0||((Number)expected).longValue()>9007199254740991L||((Number)revision).longValue()!=((Number)expected).longValue())throw MizarSecureStoragePolicy.corrupt();Map<String,Object> copy=new LinkedHashMap<>(fields);if(!"retiring".equals(fields.get("state"))){if(((Number)revision).longValue()==9007199254740991L)throw MizarSecureStoragePolicy.corrupt();copy.put("state","retiring");copy.put("revision",((Number)revision).longValue()+1);}return copy;}
    private static String text(Object value) throws Exception { if (!(value instanceof String)) throw MizarSecureStoragePolicy.invalid(); return (String)value; }
    private static Map<String,Object> map(Object... args) { Map<String,Object> result = new LinkedHashMap<>(); for (int i=0;i<args.length;i+=2) result.put((String)args[i],args[i+1]); return result; }
    private static String hash(String value) throws Exception { byte[] digest = MessageDigest.getInstance("SHA-256").digest(MizarSecureStoragePolicy.utf8(value)); StringBuilder out = new StringBuilder(); for (byte b:digest) out.append(String.format(java.util.Locale.ROOT,"%02x",b & 255)); return out.toString(); }
    private static StructStat stat(File file) throws Exception { try { return Os.lstat(file.getPath()); } catch (ErrnoException error) { if (error.errno == OsConstants.ENOENT) return null; throw error; } }
    private static void directory(File file) throws Exception { StructStat info = stat(file); if (info == null) { Os.mkdir(file.getPath(),0700); info = Os.lstat(file.getPath()); } if (!OsConstants.S_ISDIR(info.st_mode)) throw MizarSecureStoragePolicy.corrupt(); }
    private static StructStat regularFd(FileDescriptor fd, int maximum) throws Exception { StructStat info = Os.fstat(fd); if (!OsConstants.S_ISREG(info.st_mode) || info.st_nlink != 1 || info.st_size < 0 || info.st_size > maximum) throw MizarSecureStoragePolicy.corrupt(); return info; }
    // Android's public stream(FileDescriptor) constructors borrow, rather than
    // own, the Os.open descriptor. Channel.close may legitimately reenter its
    // parent stream on this same thread; only the outer close owns Os.close.
    private static FileInputStream input(FileDescriptor fd,boolean checkpoint){return new FileInputStream(fd){private boolean taken;private Thread retiring;private RuntimeException uncertain;@Override public synchronized void close()throws IOException{if(retiring==Thread.currentThread())return;if(taken){if(uncertain!=null)throw uncertain;return;}taken=true;retiring=Thread.currentThread();try{super.close();closeDescriptor(fd,checkpoint);}catch(CheckpointUnknown|StorageCloseUnknown|MaintenanceUnknown|BackgroundUnknown failure){uncertain=failure;throw failure;}catch(Exception failure){uncertain=checkpoint?rememberUnknown(this):purposeUnknown(this);throw uncertain;}finally{retiring=null;}}};}
    private static FileOutputStream output(FileDescriptor fd,boolean checkpoint){return new FileOutputStream(fd){private boolean taken;private Thread retiring;private RuntimeException uncertain;@Override public synchronized void close()throws IOException{if(retiring==Thread.currentThread())return;if(taken){if(uncertain!=null)throw uncertain;return;}taken=true;retiring=Thread.currentThread();try{super.close();closeDescriptor(fd,checkpoint);}catch(CheckpointUnknown|StorageCloseUnknown|MaintenanceUnknown|BackgroundUnknown failure){uncertain=failure;throw failure;}catch(Exception failure){uncertain=checkpoint?rememberUnknown(this):purposeUnknown(this);throw uncertain;}finally{retiring=null;}}};}
    private static AutoCloseable heldLock(FileLock lock,boolean checkpoint){if(!checkpoint&&!Boolean.TRUE.equals(MAINTENANCE_PURPOSE.get())&&!Boolean.TRUE.equals(BACKGROUND_PURPOSE.get()))return lock;return new AutoCloseable(){private boolean taken;public void close()throws IOException{if(taken)throw checkpoint?rememberUnknown(this):purposeUnknown(this);taken=true;try{lock.release();}catch(IOException failure){throw checkpoint?rememberUnknown(lock):purposeUnknown(lock);}}};}
    private static void closeDescriptor(FileDescriptor fd,boolean checkpoint)throws Exception{try{Os.close(fd);}catch(Exception failure){if(checkpoint)throw rememberUnknown(fd);throw purposeUnknown(fd);}}
    private static byte[] read(File file,boolean checkpoint) throws Exception {
        StructStat expected = stat(file); if (expected == null || !OsConstants.S_ISREG(expected.st_mode) || expected.st_nlink != 1 || expected.st_size < 1 || expected.st_size > MizarSecureStoragePolicy.FILE_BYTES) throw MizarSecureStoragePolicy.corrupt();
        FileDescriptor fd = Os.open(file.getPath(),OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW,0);
        try (FileInputStream input = input(fd,checkpoint)) { StructStat actual = regularFd(fd,MizarSecureStoragePolicy.FILE_BYTES); if (actual.st_ino != expected.st_ino || actual.st_dev != expected.st_dev || actual.st_size != expected.st_size) throw MizarSecureStoragePolicy.corrupt(); byte[] out = new byte[(int)actual.st_size]; int offset=0; while (offset<out.length) { int read=input.read(out,offset,out.length-offset); if(read<=0)throw MizarSecureStoragePolicy.corrupt();offset+=read; } if(input.read()!=-1)throw MizarSecureStoragePolicy.corrupt();return out; }
    }
    private static void atomic(File root, File target, byte[] data,boolean checkpoint) throws Exception {
        File partial = new File(root,target.getName().replace(".store", ".stage-") + UUID.randomUUID()); boolean committed=false;
        try { FileDescriptor fd = Os.open(partial.getPath(),OsConstants.O_WRONLY | OsConstants.O_CREAT | OsConstants.O_EXCL | OsConstants.O_NOFOLLOW,0600);
            try(FileOutputStream output = output(fd,checkpoint)) { regularFd(fd,0); output.write(data);output.flush();output.getFD().sync(); }
            directory(root); if(stat(target)!=null) { FileDescriptor current=Os.open(target.getPath(),OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW,0);try{regularFd(current,MizarSecureStoragePolicy.FILE_BYTES);}finally{closeDescriptor(current,checkpoint);} }
            Os.rename(partial.getPath(),target.getPath());committed=true; FileDescriptor parent=Os.open(root.getPath(),OsConstants.O_RDONLY | OsConstants.O_NOFOLLOW,0);try{if(!OsConstants.S_ISDIR(Os.fstat(parent).st_mode))throw MizarSecureStoragePolicy.corrupt();Os.fsync(parent);}finally{closeDescriptor(parent,checkpoint);}
        } finally { if(!committed && (checkpoint?CHECKPOINT_UNKNOWN.isEmpty():Boolean.TRUE.equals(MAINTENANCE_PURPOSE.get())?MAINTENANCE_UNKNOWN.isEmpty():STORAGE_CLOSE_UNKNOWN.isEmpty()) && stat(partial)!=null) { StructStat info=stat(partial);if(!OsConstants.S_ISREG(info.st_mode)||info.st_nlink!=1)throw MizarSecureStoragePolicy.corrupt();Os.remove(partial.getPath()); } }
    }
}
