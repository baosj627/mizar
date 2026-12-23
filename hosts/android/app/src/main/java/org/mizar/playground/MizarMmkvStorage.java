// MMKV initialization/store/encode/decode flow adapted from the existing
// Mizar modules/MizarMmkvModule.java (Copyright 2026 Mizar).
// Modified for Mizar: private store IDs, no business/session hooks or crypt keys,
// one-time verified SharedPreferences migration, and the existing StorageOperations boundary.
package org.mizar.playground;

import android.content.Context;
import com.tencent.mmkv.MMKV;
import java.io.File;
import java.util.*;
import org.json.JSONObject;
import java.nio.charset.StandardCharsets;
import java.security.MessageDigest;

final class MizarMmkvStorage {
    static final String STORE_ID = "mizar.runtime.storage.v1";
    static final String METADATA_ID = "mizar.runtime.storage.metadata.v1";
    private static boolean initialized;
    private static String initializedRoot;
    private static StorageOperations.Store ready;
    private static MMKV encryptedMetadata;
    private static final Map<String, EncryptedEntry> encryptedEntries = new LinkedHashMap<>();
    private static final Map<String, EncryptedOpeningUnknown> encryptedOpeningUnknown=new LinkedHashMap<>();
    private static final class EncryptedOpeningUnknown {final String identity,group,root;final Object owner,physical;EncryptedOpeningUnknown(String identity,String group,String root,Object owner,Object physical){this.identity=identity;this.group=group;this.root=root;this.owner=owner;this.physical=physical;}}
    private static final Set<String> maintenanceSlots=new HashSet<>();
    static synchronized String maintenanceOriginalRoot(Context context){open(context);return initializedRoot;}
    static synchronized String maintenanceSlotFingerprint(Context context,String namespace,String id)throws Exception{open(context);String metadataID="mizar.runtime.encrypted.metadata.v1";checkFile(initializedRoot,metadataID);if(!new File(initializedRoot,metadataID).exists())return null;if(encryptedMetadata==null){encryptedMetadata=MMKV.mmkvWithID(metadataID,MMKV.SINGLE_PROCESS_MODE,null,initializedRoot);if(encryptedMetadata==null)throw new IllegalStateException();}String recorded=encryptedMetadata.decodeString("e:"+EncryptedOwner.digest(namespace)+":"+EncryptedOwner.digest(id),null);if(recorded==null)return null;if(!recorded.matches("[0-9a-f]{64}"))throw new IllegalStateException();String slot="mizar.encrypted.v1."+EncryptedOwner.digest(namespace+"\0"+id);checkFile(initializedRoot,slot);if(!new File(initializedRoot,slot).exists())throw new IllegalStateException();return recorded;}
    static synchronized boolean maintenanceSlotExists(Context context,String namespace,String id)throws Exception{return maintenanceSlotFingerprint(context,namespace,id)!=null;}
    /** All runtime handles share this original slot ledger. A close exception
     * leaves its exact MMKV entry held; neither reopen nor maintenance retries. */
    static synchronized boolean maintenanceLease(String slot,boolean acquire){if(acquire){if(encryptedEntries.containsKey(slot)||encryptedOpeningUnknown.containsKey(slot)||maintenanceSlots.contains(slot))return false;maintenanceSlots.add(slot);return true;}return maintenanceSlots.remove(slot);}

    private MizarMmkvStorage() { }

    static synchronized StorageOperations.Store open(Context context) {
        try {
            Context application = context.getApplicationContext();
            // This directory is separate from Android's shared_prefs XML source.
            String root = new File(application.getFilesDir(), "mizar-mmkv").getAbsolutePath();
            if (initialized && !root.equals(initializedRoot)) throw new IllegalStateException("MMKV application context changed.");
            if (ready != null) return ready;
            if (!initialized) {
                String actual = MMKV.initialize(application, root);
                if (actual == null || actual.isEmpty()) throw new IllegalStateException("MMKV initialization failed.");
                initialized = true;
                initializedRoot = root;
            }
            boolean targetExisted = new File(root, STORE_ID).exists();
            checkFile(root, STORE_ID);
            checkFile(root, METADATA_ID);
            MMKV metadata = MMKV.mmkvWithID(METADATA_ID, MMKV.SINGLE_PROCESS_MODE, null, root);
            if (metadata == null) throw new IllegalStateException("MMKV metadata is unavailable.");
            if (metadata.containsKey(StorageMigration.MARKER) && !targetExisted)
                throw new IllegalStateException("Migrated MMKV data is missing; original preserved.");
            // Check completion before opening a missing data file: MMKV would
            // otherwise create it, making a second attempt look like valid data.
            MMKV data = MMKV.mmkvWithID(STORE_ID, MMKV.SINGLE_PROCESS_MODE, null, root);
            if (data == null) throw new IllegalStateException("MMKV store is unavailable.");
            MmkvStore target = new MmkvStore(data);
            StorageMigration.migrate(() -> application.getSharedPreferences(STORE_ID, Context.MODE_PRIVATE).getAll(),
                    target, new MmkvStore(metadata));
            ready = target;
            return ready;
        } catch (LinkageError error) {
            // Missing/incompatible native loading is a typed storage failure, never a prefs fallback.
            throw new IllegalStateException("MMKV native backend is unavailable.", error);
        }
    }

    private static void checkFile(String root, String id) {
        boolean data = new File(root, id).exists();
        boolean crc = new File(root, id + ".crc").exists();
        if (data != crc || (data && !MMKV.isFileValid(id, root)))
            throw new IllegalStateException("MMKV data is missing or corrupt; original preserved.");
    }

    private static final class MmkvStore implements StorageMigration.Store {
        private final MMKV kv;
        MmkvStore(MMKV kv) { this.kv = kv; }
        @Override public boolean contains(String key) { return kv.containsKey(key); }
        @Override public String get(String key) {
            String value = kv.decodeString(key, null);
            if (value == null && kv.containsKey(key)) throw new IllegalStateException("MMKV value is not a string.");
            return value;
        }
        @Override public boolean set(String key, String value) {
            if (!kv.encode(key, value)) return false;
            kv.sync();
            return kv.containsKey(key) && value.equals(kv.decodeString(key, null));
        }
        @Override public boolean remove(String key) {
            kv.removeValueForKey(key);
            kv.sync();
            return !kv.containsKey(key);
        }
        // Adapted from MizarMmkvModule's prefix-filtered keys operation. Core
        // owns the namespace; migration metadata is a different physical store.
        @Override public String[] keys() { return kv.allKeys(); }
        @Override public void flush() { kv.sync(); }
        @Override public void trim() { kv.trim(); }
        @Override public long totalSize() { return kv.totalSize(); }
        @Override public long actualSize() { return kv.actualSize(); }
    }
    private static final class EncryptedEntry {
        final MMKV kv; final MmkvStore port; final String fingerprint,root; int references;
        EncryptedEntry(MMKV kv, String fingerprint,String root) { this.kv=kv;this.port=new MmkvStore(kv);this.fingerprint=fingerprint;this.root=root; }
    }
    /** Runtime-owned encrypted handles; all methods run on STORAGE_IO. Native
     * AES cryptKey is never applied to the shared default store or persisted.
     * A non-secret fingerprint rejects wrong keys BEFORE MMKV can recover/reset.
     */
    static final class EncryptedOwner {
        static final java.util.List<String> OPERATIONS=Arrays.asList("encryptedStorageOpen","encryptedStorageInvoke","encryptedStorageClose");
        private final Context context; private final Map<String,OwnedEncrypted> handles=new LinkedHashMap<>(); boolean disposed;
        EncryptedOwner(Context context){this.context=context;}
        Map<String,Object> perform(String action,String json) {synchronized(MizarEncryptedStorageMaintenance.class){return performOwned(action,json);}}
        private Map<String,Object> performOwned(String action,String json) {
            if(disposed)return BridgeResult.failure("CANCELLED","Encrypted storage owner disposed.");
            try {
                if(json==null||json.length()>3*1024*1024) return BridgeResult.failure("INVALID_ARGUMENT","Invalid encrypted storage arguments.");
                JSONObject args=new JSONObject(json);
                if("encryptedStorageOpen".equals(action))return open(args);
                if("encryptedStorageClose".equals(action)){exact(args,"handle");String handle=text(args,"handle");OwnedEncrypted owned=handles.remove(handle);if(owned==null)return BridgeResult.failure("INVALID_ARGUMENT","Unknown encrypted storage handle.");release(owned);return BridgeResult.success(null);}
                if(!"encryptedStorageInvoke".equals(action))return BridgeResult.failure("UNSUPPORTED","Unknown encrypted storage action.");
                String handle=text(args,"handle"), namespace=text(args,"namespace"),operation=text(args,"operation");OwnedEncrypted owned=handles.get(handle);
                if(owned==null||!namespace.equals(owned.namespace))return BridgeResult.failure("INVALID_ARGUMENT","Unknown encrypted storage handle.");
                StorageOperations operations=new StorageOperations(()->owned.entry.port);
                Map<String,Object> space=new LinkedHashMap<>();space.put("namespace",namespace);
                if("inspectStorage".equals(operation)){exact(args,"handle","namespace","operation","includeValues");if(!(args.opt("includeValues") instanceof Boolean))throw new IllegalArgumentException();space.put("includeValues",args.opt("includeValues"));return operations.inspect(space);}
                if("clearStorage".equals(operation)){exact(args,"handle","namespace","operation");return operations.maintain("clearStorage",space);}
                String key=text(args,"key");if(!key.startsWith(namespace)||!StorageMigration.validNamespacedKey(key))throw new IllegalArgumentException();
                if("setStorage".equals(operation)){exact(args,"handle","namespace","operation","key","value");String value=text(args,"value");if(!StorageMigration.validJson(value))throw new IllegalArgumentException();int bytes=value.getBytes(StandardCharsets.UTF_8).length;if(bytes>2*1024*1024)return BridgeResult.failure("RESOURCE_EXHAUSTED","Encrypted storage value exceeds 2 MiB.");
                    @SuppressWarnings("unchecked")List<Map<String,Object>> entries=(List<Map<String,Object>>)StorageInspection.inspect(owned.entry.port,namespace,true).get("entries");long total=bytes;boolean exists=false;for(Map<String,Object> entry:entries){if(key.equals(entry.get("key")))exists=true;else total+=((Number)entry.get("valueBytes")).longValue();}if(total>32L*1024*1024||!exists&&entries.size()>=4096)return BridgeResult.failure("RESOURCE_EXHAUSTED","Encrypted storage quota exceeded.");return operations.set(key,value);}
                exact(args,"handle","namespace","operation","key");if("getStorage".equals(operation))return operations.get(key);if("removeStorage".equals(operation))return operations.remove(key);throw new IllegalArgumentException();
            }catch(IllegalArgumentException|org.json.JSONException error){return BridgeResult.failure("INVALID_ARGUMENT","Invalid encrypted storage arguments.");}
            catch(StorageInspection.Failure error){return BridgeResult.failure(error.code,"Encrypted storage operation failed.");}
            catch(RuntimeException error){return BridgeResult.failure("STORAGE_ERROR","Encrypted storage operation failed; data preserved.");}
            catch(Exception error){return BridgeResult.failure("STORAGE_ERROR","Encrypted storage operation failed; data preserved.");}
        }
        private Map<String,Object> open(JSONObject args)throws Exception {
            exact(args,"namespace","id","key");String namespace=text(args,"namespace"),id=text(args,"id"),key=text(args,"key");
            if(!StorageInspection.validNamespace(namespace)||!id.matches("[A-Za-z0-9_-]{1,64}")||!key.matches("[!-~]{16}"))throw new IllegalArgumentException();
            if(handles.size()>=8)return BridgeResult.failure("RESOURCE_EXHAUSTED","Encrypted storage owner handle limit reached.");
            MizarMmkvStorage.open(context);
            String metadataID="mizar.runtime.encrypted.metadata.v1";checkFile(initializedRoot,metadataID);
            if(encryptedMetadata==null){encryptedMetadata=MMKV.mmkvWithID(metadataID,MMKV.SINGLE_PROCESS_MODE,null,initializedRoot);if(encryptedMetadata==null)throw new IllegalStateException();}
            String group="e:"+digest(namespace)+":", identity=group+digest(id),slot="mizar.encrypted.v1."+digest(namespace+"\0"+id),fingerprint=digest(key);
            if(maintenanceSlots.contains(slot)||encryptedOpeningUnknown.containsKey(slot)||MizarEncryptedStorageMaintenance.blocked(namespace,id))throw new IllegalStateException();
            EncryptedEntry activeEntry=encryptedEntries.get(slot);if(activeEntry!=null&&activeEntry.references<1)throw new IllegalStateException();
            MizarEncryptedStorageMaintenance.Selection selection=activeEntry!=null?new MizarEncryptedStorageMaintenance.Selection(activeEntry.root,activeEntry.fingerprint):MizarEncryptedStorageMaintenanceNative.selection(context,namespace,id);String currentRoot=selection.root;
            String recorded=encryptedMetadata.decodeString(identity,null);boolean data=new File(currentRoot,slot).exists();
            if(recorded!=null&&(!fingerprint.equals(selection.keyHash)||!data)||recorded==null&&data)throw new IllegalStateException();
            if(recorded==null){Set<String> slots=new HashSet<>();String[] keys=encryptedMetadata.allKeys();if(keys!=null)for(String item:keys)if(item.startsWith(group))slots.add(item);for(EncryptedOpeningUnknown unknown:encryptedOpeningUnknown.values())if(unknown.group.equals(group))slots.add(unknown.identity);if(slots.size()>=8)return BridgeResult.failure("RESOURCE_EXHAUSTED","Encrypted storage namespace slot limit reached.");}
            checkFile(currentRoot,slot);EncryptedEntry entry=encryptedEntries.get(slot);
            if(entry!=null&&entry.references<1)throw new IllegalStateException();
            if(entry!=null&&!entry.fingerprint.equals(fingerprint))throw new IllegalStateException();
            if(entry==null){MMKV kv;try{kv=MizarEncryptedStorageMaintenanceNative.sdkOpen(this,slot,key,currentRoot);}catch(MizarEncryptedStorageMaintenance.PhysicalUnknown unknown){encryptedOpeningUnknown.put(slot,new EncryptedOpeningUnknown(identity,group,currentRoot,this,unknown));throw unknown;}if(kv==null)throw new IllegalStateException();entry=new EncryptedEntry(kv,fingerprint,currentRoot);
                try{if(recorded==null){if(!kv.encode("@format","mizar.encrypted.v1"))throw new IllegalStateException();kv.sync();if(!encryptedMetadata.encode(identity,fingerprint))throw new IllegalStateException();encryptedMetadata.sync();if(!fingerprint.equals(encryptedMetadata.decodeString(identity,null)))throw new IllegalStateException();}
                if(!"mizar.encrypted.v1".equals(kv.decodeString("@format",null)))throw new IllegalStateException();encryptedEntries.put(slot,entry);}catch(RuntimeException error){try{kv.close();}catch(RuntimeException|LinkageError unknown){entry.references=-1;encryptedEntries.put(slot,entry);unknown.addSuppressed(error);throw unknown;}throw error;}}
            entry.references++;String handle=UUID.randomUUID().toString();handles.put(handle,new OwnedEncrypted(slot,namespace,entry));Map<String,Object> result=new LinkedHashMap<>();result.put("handle",handle);return BridgeResult.success(result);
        }
        void dispose(){synchronized(MizarEncryptedStorageMaintenance.class){if(disposed)return;disposed=true;for(OwnedEncrypted owned:handles.values())release(owned);handles.clear();}}
        private void release(OwnedEncrypted owned){if(--owned.entry.references==0){try{owned.entry.kv.close();encryptedEntries.remove(owned.slot);}catch(RuntimeException|LinkageError error){owned.entry.references=-1;throw error;}}}
        private static String text(JSONObject args,String name){Object value=args.opt(name);if(!(value instanceof String))throw new IllegalArgumentException();return (String)value;}
        private static void exact(JSONObject args,String...allowed){if(args.length()!=allowed.length)throw new IllegalArgumentException();Set<String> keys=new HashSet<>(Arrays.asList(allowed));for(Iterator<String> iterator=args.keys();iterator.hasNext();)if(!keys.contains(iterator.next()))throw new IllegalArgumentException();}
        private static String digest(String value)throws Exception{byte[] bytes=MessageDigest.getInstance("SHA-256").digest(value.getBytes(StandardCharsets.UTF_8));StringBuilder result=new StringBuilder();for(byte item:bytes)result.append(String.format(Locale.ROOT,"%02x",item&255));return result.toString();}
    }
    private static final class OwnedEncrypted {final String slot,namespace;final EncryptedEntry entry;OwnedEncrypted(String slot,String namespace,EncryptedEntry entry){this.slot=slot;this.namespace=namespace;this.entry=entry;}}
}
