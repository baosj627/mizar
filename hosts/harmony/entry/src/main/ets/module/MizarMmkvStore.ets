// Adapted from Mizar/common/MizarMmkvNativeStore.ets.
// Retains Tencent MMKV initialization/handles/verified codec/sync and validation;
// removes custom roots, encryption policy, business/session readers and clear APIs.
import { common } from '@kit.AbilityKit';
import { preferences } from '@kit.ArkData';
import { fileIo as fs } from '@kit.CoreFileKit';
import { MMKV, MMKVConfig, MMKVLogLevel, MMKVRecoverStrategic } from '@tencent/mmkv';
import { mizarMmkvRootDirectory } from './MizarMmkvRootDirectory';
import { isMizarMmkvFileValid } from './MizarMmkvFileValidation';
import { MizarPolicy } from './MizarPolicy';
import {util} from '@kit.ArkTS';
import {cryptoFramework} from '@kit.CryptoArchitectureKit';

export const MIZAR_MMKV_STORE: string = 'mizar.runtime.storage.v1';
export const MIZAR_MMKV_METADATA: string = 'mizar.runtime.storage.metadata.v1';
export const MIZAR_MMKV_MIGRATION: string = 'legacy-storage-v1';

interface MigrationEntry { key: string; value: string; existing: boolean }
interface EncryptedArgs {namespace?:string;id?:string;key?:string;handle?:string;operation?:string;value?:string;includeValues?:boolean}
interface EncryptedOpened {handle:string}
class MizarEncryptedSlot {
  store:MizarMmkvStore; fingerprint:string;references:number=0;resolvedRoot:string;closeUnknown:boolean=false;metadataIdentity:string;namespaceGroup:string;
  constructor(store:MizarMmkvStore,fingerprint:string,resolvedRoot:string,metadataIdentity:string,namespaceGroup:string){this.store=store;this.fingerprint=fingerprint;this.resolvedRoot=resolvedRoot;this.metadataIdentity=metadataIdentity;this.namespaceGroup=namespaceGroup;}
}
type MizarEncryptedSdkOpen=(id:string,config:MMKVConfig)=>MMKV;
/** Original factory invocation remains owned even when no closeable KV returns. */
class MizarEncryptedOpenAttempt {
  slot:string;metadataIdentity:string;namespaceGroup:string;config:MMKVConfig;private sdkOpen:MizarEncryptedSdkOpen;
  constructor(slot:string,identity:string,group:string,config:MMKVConfig,sdkOpen:MizarEncryptedSdkOpen){this.slot=slot;this.metadataIdentity=identity;this.namespaceGroup=group;this.config=config;this.sdkOpen=sdkOpen;}
  open():MMKV{return this.sdkOpen(this.slot,this.config);}
}
class MizarEncryptedOwned {
  slot:string; namespace:string;entry:MizarEncryptedSlot;
  constructor(slot:string,namespace:string,entry:MizarEncryptedSlot){this.slot=slot;this.namespace=namespace;this.entry=entry;}
}
function encryptedHash(value:string):string {const md=cryptoFramework.createMd('SHA256');md.updateSync({data:new util.TextEncoder().encodeInto(value)});let result='';for(const byte of md.digestSync().data)result+=byte.toString(16).padStart(2,'0');return result;}
export interface MizarStorageInspectionEntry { key: string; valueBytes: number | null }
export interface MizarStorageInspection { backend: string; entries: MizarStorageInspectionEntry[] }
export interface MizarStorageCleared { removedCount: number; scope: string }
export interface MizarStorageBackendInfo { backend: string; scope: string; totalBytes: number; actualBytes: number }
export class MizarStorageInspectionError extends Error {
  readonly code: string;
  constructor(code: string) { super('Storage inspection operation failed.'); this.code = code; }
}
/** Trusted native type, never inferred from a wire code or arbitrary properties. */
export class MizarEncryptedStoragePhysicalUnknownError extends MizarStorageInspectionError {
  constructor(){super('STORAGE_ERROR');}
}

/** Byte accounting is the original JSON string, not MMKV/protobuf/file size. */
function inspectionUtf8Bytes(value: string): number {
  let size: number = 0;
  for (let index = 0; index < value.length; index++) {
    const code = value.charCodeAt(index);
    if (code < 0x80) size++;
    else if (code < 0x800) size += 2;
    else if (code >= 0xD800 && code <= 0xDBFF) {
      const low = value.charCodeAt(++index);
      if (!(low >= 0xDC00 && low <= 0xDFFF)) throw new MizarStorageInspectionError('STORAGE_ERROR');
      size += 4;
    } else if (code >= 0xDC00 && code <= 0xDFFF) throw new MizarStorageInspectionError('STORAGE_ERROR');
    else size += 3;
  }
  if (!Number.isSafeInteger(size)) throw new MizarStorageInspectionError('RESOURCE_EXHAUSTED');
  return size;
}

function validJson(value: string | undefined): string {
  if (typeof value !== 'string') throw new Error('Stored value is not a JSON string');
  if (value.length < 4096 || value.length > 1048576 || !MizarPolicy.storageJson(value)) JSON.parse(value);
  return value;
}
function validLegacyKey(key: string): boolean {
  const parts = key.split(':');
  if (parts.length !== 4 || parts[0] !== 'mizar') return false;
  try {
    for (let index = 1; index < parts.length; index += 1) {
      if (parts[index].length === 0 || encodeURIComponent(decodeURIComponent(parts[index])) !== parts[index]) return false;
    }
    return true;
  } catch (_) { return false; }
}
/** Accept only an exact framework prefix, never a caller-chosen SDK/path root. */
export function validateMizarStorageNamespace(value: string): void {
  if (typeof value !== 'string' || value.length < 1 || value.length > 1024 ||
    /[^\x20-\x7e]/.test(value) || !value.endsWith(':') || !validLegacyKey(value + 'probe')) {
    throw new MizarStorageInspectionError('INVALID_ARGUMENT');
  }
}

/** A process-owned handle: runtime disposal never closes another runtime's KV.
 * All methods and migration are synchronous on the host JS execution thread.
 */
export class MizarMmkvStore {
  private static root: string = '';
  private static contextPath: string = '';
  private static store: MizarMmkvStore | null = null;
  private static encryptedMetadata: MMKV | null = null;
  private static encryptedCurrentKeyHashes:Map<string,string>=new Map();
  private static encryptedEntries:Map<string,MizarEncryptedSlot>=new Map();
  private static encryptedOpenAttempts:Map<string,MizarEncryptedOpenAttempt>=new Map();
  private static maintenanceLeases:Set<string>=new Set();
  private static encryptedCurrentRoots:Map<string,string>=new Map();
  private readonly kv: MMKV;
  // Keep the independent metadata handle live for the process, too.
  private readonly metadata: MMKV;
  private constructor(kv: MMKV, metadata: MMKV) { this.kv = kv; this.metadata = metadata; }

  private static rootFor(context: common.UIAbilityContext): string {
    const path = context.filesDir + '/mizar-mmkv-v1';
    if (MizarMmkvStore.root.length === 0) {
      const root = mizarMmkvRootDirectory(path);
      const initialized = MMKV.initializeWithPath(root, context.cacheDir, MMKVLogLevel.LevelNone);
      if (typeof initialized !== 'string' || initialized.length === 0) throw new Error('MMKV initialization failed');
      MizarMmkvStore.root = root; MizarMmkvStore.contextPath = path;
    }
    if (MizarMmkvStore.contextPath !== path) throw new Error('MMKV application context changed');
    return MizarMmkvStore.root;
  }
  private static checkedOpen(root: string, id: string): MMKV {
    const path = root + '/' + id;
    const dataExists = fs.accessSync(path), crcExists = fs.accessSync(path + '.crc');
    if (dataExists !== crcExists || (dataExists && !isMizarMmkvFileValid(path, (): boolean => MMKV.isFileValid(id, root)))) {
      throw new Error('MMKV data is missing or corrupt; original preserved');
    }
    return MMKV.mmkvWithConfig(id, { mode: MMKV.SINGLE_PROCESS_MODE, rootPath: root,
      recover: MMKVRecoverStrategic.OnErrorRecover });
  }

  static open(context: common.UIAbilityContext): MizarMmkvStore {
    const root = MizarMmkvStore.rootFor(context);
    if (MizarMmkvStore.store !== null) return MizarMmkvStore.store;
    const targetExisted = fs.accessSync(root + '/' + MIZAR_MMKV_STORE);
    let kv: MMKV | undefined, metadata: MMKV | undefined;
    try {
      metadata = MizarMmkvStore.checkedOpen(root, MIZAR_MMKV_METADATA);
      if (metadata.containsKey(MIZAR_MMKV_MIGRATION)) {
        if (metadata.decodeString(MIZAR_MMKV_MIGRATION) !== 'complete' || !targetExisted) throw new Error('Invalid MMKV migration metadata');
      }
      // A missing completed data file must fail before MMKV can recreate it.
      kv = MizarMmkvStore.checkedOpen(root, MIZAR_MMKV_STORE);
      if (!metadata.containsKey(MIZAR_MMKV_MIGRATION)) {
        const legacy = preferences.getPreferencesSync(context, { name: 'mizar.storage' });
        MizarMmkvStore.migrate(legacy, kv, metadata);
      }
      const result = new MizarMmkvStore(kv, metadata);
      MizarMmkvStore.store = result;
      return result;
    } catch (_) {
      try { kv?.close(); } catch (_) {}
      try { metadata?.close(); } catch (_) {}
      throw new Error('MMKV initialization or migration failed; legacy storage preserved');
    }
  }

  /** Kept separate so focused tests execute this production migration algorithm. */
  static migrate(legacy: preferences.Preferences, kv: MMKV, metadata: MMKV): void {
    if (metadata.containsKey(MIZAR_MMKV_MIGRATION)) {
      if (metadata.decodeString(MIZAR_MMKV_MIGRATION) !== 'complete') throw new Error('Invalid MMKV migration metadata');
      return;
    }
    const all = legacy.getAllSync() as Record<string, preferences.ValueType>;
    const entries: MigrationEntry[] = [];
    // Preflight the entire source and all existing target values before any copy.
    for (const key of Object.keys(all)) {
      if (!validLegacyKey(key)) continue;
      const source = all[key];
      if (typeof source !== 'string') throw new Error('Legacy value is not a JSON string');
      validJson(source);
      const existing = kv.containsKey(key);
      if (existing) validJson(kv.decodeString(key));
      entries.push({ key: key, value: source, existing: existing });
    }
    for (const entry of entries) {
      if (entry.existing) continue;
      if (!kv.encodeString(entry.key, entry.value) || kv.decodeString(entry.key) !== entry.value) throw new Error('MMKV migration copy verification failed');
    }
    kv.sync(true);
    for (const entry of entries) {
      const value = validJson(kv.decodeString(entry.key));
      if (!entry.existing && value !== entry.value) throw new Error('MMKV migration sync verification failed');
    }
    // Source Preferences is never cleared; this independent marker is last.
    try {
      if (!metadata.encodeString(MIZAR_MMKV_MIGRATION, 'complete')) throw new Error('MMKV migration marker write failed');
      metadata.sync(true);
      if (metadata.decodeString(MIZAR_MMKV_MIGRATION) !== 'complete') throw new Error('MMKV migration marker verification failed');
    } catch (_) {
      try { metadata.removeValueForKey(MIZAR_MMKV_MIGRATION); metadata.sync(true); } catch (_) {}
      throw new Error('MMKV migration marker failed; legacy storage preserved');
    }
  }

  hasSync(key: string): boolean { return this.kv.containsKey(key); }
  getSync(key: string, fallback: string): string {
    return this.kv.containsKey(key) ? validJson(this.kv.decodeString(key)) : fallback;
  }
  putSync(key: string, value: string): void {
    if (!this.kv.encodeString(key, value)) throw new Error('MMKV write failed');
    this.kv.sync(true);
    if (!this.kv.containsKey(key) || this.kv.decodeString(key) !== value) throw new Error('MMKV write verification failed');
  }
  deleteSync(key: string): void {
    this.kv.removeValueForKey(key);
    this.kv.sync(true);
    if (this.kv.containsKey(key)) throw new Error('MMKV removal verification failed');
  }

  /** Same synchronous host JS context as existing reads/writes: no await gaps. */
  inspectSync(namespace: string, includeValues: boolean): MizarStorageInspection {
    validateMizarStorageNamespace(namespace);
    if (typeof includeValues !== 'boolean') throw new MizarStorageInspectionError('INVALID_ARGUMENT');
    try {
      const keys = this.kv.allKeys();
      if (!Array.isArray(keys)) throw new MizarStorageInspectionError('STORAGE_ERROR');
      const entries: MizarStorageInspectionEntry[] = [];
      const seen: Set<string> = new Set();
      for (const key of keys) {
        if (typeof key !== 'string') throw new MizarStorageInspectionError('STORAGE_ERROR');
        // Never decode another app/environment's values or the separate metadata store.
        if (!key.startsWith(namespace)) continue;
        if (!validLegacyKey(key) || seen.has(key)) throw new MizarStorageInspectionError('STORAGE_ERROR');
        seen.add(key);
        if (entries.length >= 4096) throw new MizarStorageInspectionError('RESOURCE_EXHAUSTED');
        let valueBytes: number | null = null;
        if (includeValues) valueBytes = inspectionUtf8Bytes(validJson(this.kv.decodeString(key)));
        entries.push({ key: key, valueBytes: valueBytes });
      }
      // Raw key ordering is UTF-16 code-unit ordering, not locale collation.
      entries.sort((left: MizarStorageInspectionEntry, right: MizarStorageInspectionEntry): number =>
        left.key < right.key ? -1 : left.key > right.key ? 1 : 0);
      const result: MizarStorageInspection = { backend: 'mmkv', entries: entries };
      if (inspectionUtf8Bytes(JSON.stringify(result)) > 1024 * 1024) throw new MizarStorageInspectionError('RESOURCE_EXHAUSTED');
      return result;
    } catch (error) {
      if (error instanceof MizarStorageInspectionError) throw error;
      throw new MizarStorageInspectionError('STORAGE_ERROR');
    }
  }

  /** MMKV sync returns void: completion is not an observable fsync guarantee. */
  flushSync(namespace: string): void {
    validateMizarStorageNamespace(namespace);
    try { this.kv.sync(true); }
    catch (_) { throw new MizarStorageInspectionError('STORAGE_ERROR'); }
  }
  clearSync(namespace: string): MizarStorageCleared {
    validateMizarStorageNamespace(namespace);
    try {
      const selected = this.inspectSync(namespace, false).entries;
      for (const entry of selected) this.deleteSync(entry.key);
      this.kv.sync(true);
      if (this.inspectSync(namespace, false).entries.length) throw new Error('Storage removal verification failed');
      return {removedCount:selected.length, scope:'namespace'};
    } catch (error) { if (error instanceof MizarStorageInspectionError) throw error; throw new MizarStorageInspectionError('STORAGE_ERROR'); }
  }
  backendInfoSync(namespace: string, trim: boolean): MizarStorageBackendInfo {
    validateMizarStorageNamespace(namespace);
    try {
      if (trim) { this.kv.trim(); this.kv.sync(true); }
      const total = Number(this.kv.totalSize()), actual = Number(this.kv.actualSize());
      if (!Number.isSafeInteger(total) || !Number.isSafeInteger(actual) || actual < 0 || total < actual) throw new Error('Invalid MMKV size');
      return {backend:'mmkv', scope:'shared-store', totalBytes:total, actualBytes:actual};
    } catch (_) { throw new MizarStorageInspectionError('STORAGE_ERROR'); }
  }
  static encryptedOpen(context:common.UIAbilityContext,namespace:string,id:string,key:string):MizarEncryptedOwned {
    validateMizarStorageNamespace(namespace);
    if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)||!/^[!-~]{16}$/.test(key))throw new MizarStorageInspectionError('INVALID_ARGUMENT');
    MizarMmkvStore.open(context);const originalRoot=MizarMmkvStore.root;
    if(!MizarMmkvStore.encryptedMetadata)MizarMmkvStore.encryptedMetadata=MizarMmkvStore.checkedOpen(originalRoot,'mizar.runtime.encrypted.metadata.v1');
    const metadata=MizarMmkvStore.encryptedMetadata,group='e:'+encryptedHash(namespace)+':',identity=group+encryptedHash(id),slot='mizar.encrypted.v1.'+encryptedHash(namespace+'\0'+id),fingerprint=encryptedHash(key);
    if(MizarMmkvStore.maintenanceLeases.has(slot))throw new MizarStorageInspectionError('RESOURCE_EXHAUSTED');
    if(MizarMmkvStore.encryptedOpenAttempts.has(slot))throw new MizarEncryptedStoragePhysicalUnknownError();
    let entry=MizarMmkvStore.encryptedEntries.get(slot);if(entry?.closeUnknown)throw new MizarEncryptedStoragePhysicalUnknownError();if(entry&&entry.fingerprint!==fingerprint)throw new MizarStorageInspectionError('STORAGE_ERROR');
    const originalData=fs.accessSync(originalRoot+'/'+slot),recorded=metadata.decodeString(identity);
    const selectedKeyHash=MizarMmkvStore.encryptedCurrentKeyHashes.get(slot)??recorded;
    if((recorded!==undefined&&(selectedKeyHash!==fingerprint||!originalData))||(recorded===undefined&&originalData))throw new MizarStorageInspectionError('STORAGE_ERROR');
    if(recorded===undefined){const identities:Set<string>=new Set();for(const name of metadata.allKeys())if(name.startsWith(group))identities.add(name);for(const retained of MizarMmkvStore.encryptedEntries.values())if(retained.namespaceGroup===group)identities.add(retained.metadataIdentity);for(const attempt of MizarMmkvStore.encryptedOpenAttempts.values())if(attempt.namespaceGroup===group)identities.add(attempt.metadataIdentity);if(!identities.has(identity)&&identities.size>=8)throw new MizarStorageInspectionError('RESOURCE_EXHAUSTED');}
    const cached=MizarMmkvStore.encryptedCurrentRoots.get(slot),base=originalRoot+'/encrypted-maintenance-v1/'+encryptedHash(namespace+'\0'+id);
    if(!entry&&!cached&&fs.accessSync(base))throw new MizarStorageInspectionError('STORAGE_ERROR'); // Async protected pointer resolution is mandatory after maintenance.
    const root=entry?.resolvedRoot||cached||originalRoot,data=fs.accessSync(root+'/'+slot),crc=fs.accessSync(root+'/'+slot+'.crc');
    if(data!==crc||recorded!==undefined&&!data||(data&&!isMizarMmkvFileValid(root+'/'+slot,():boolean=>MMKV.isFileValid(slot,root))))throw new MizarStorageInspectionError('STORAGE_ERROR');
    if(!entry){
      // Configuration and original SDK method capture precede physical entry.
      // Their failures must not invent an unknown native invocation.
      const config:MMKVConfig={mode:MMKV.SINGLE_PROCESS_MODE,rootPath:root,cryptKey:key,recover:MMKVRecoverStrategic.OnErrorRecover},sdkOpen: MizarEncryptedSdkOpen=MMKV.mmkvWithConfig;
      if(typeof sdkOpen!=='function')throw new MizarStorageInspectionError('STORAGE_ERROR');
      const attempt=new MizarEncryptedOpenAttempt(slot,identity,group,config,sdkOpen);MizarMmkvStore.encryptedOpenAttempts.set(slot,attempt);let kv:MMKV|undefined=undefined;
      try{kv=attempt.open();}catch(_){throw new MizarEncryptedStoragePhysicalUnknownError();}
      // Installed SDK declares MMKV, not null. A defensive explicit nil return
      // is nevertheless a known failure, not an exception after SDK entry.
      if(!kv){MizarMmkvStore.encryptedOpenAttempts.delete(slot);throw new MizarStorageInspectionError('STORAGE_ERROR');}
      try{if(recorded===undefined){if(!kv.encodeString('@format','mizar.encrypted.v1'))throw new Error('Encrypted store initialization failed');kv.sync(true);if(!metadata.encodeString(identity,fingerprint))throw new Error('Encrypted metadata initialization failed');metadata.sync(true);if(metadata.decodeString(identity)!==fingerprint)throw new Error('Encrypted metadata verification failed');}
        if(kv.decodeString('@format')!=='mizar.encrypted.v1')throw new Error('Encrypted format verification failed');entry=new MizarEncryptedSlot(new MizarMmkvStore(kv,metadata),fingerprint,root,identity,group);MizarMmkvStore.encryptedEntries.set(slot,entry);
      }catch(error){try{kv.close();}catch(_){const unknown=new MizarEncryptedSlot(new MizarMmkvStore(kv,metadata),fingerprint,root,identity,group);unknown.closeUnknown=true;MizarMmkvStore.encryptedEntries.set(slot,unknown);MizarMmkvStore.encryptedOpenAttempts.delete(slot);throw new MizarEncryptedStoragePhysicalUnknownError();}MizarMmkvStore.encryptedOpenAttempts.delete(slot);throw error as Error;}MizarMmkvStore.encryptedOpenAttempts.delete(slot);}
    entry.references++;return new MizarEncryptedOwned(slot,namespace,entry);
  }
  static encryptedRelease(owned:MizarEncryptedOwned):void {if(owned.entry.references>0)owned.entry.references--;if(owned.entry.references===0&&!owned.entry.closeUnknown){try{owned.entry.store.kv.close();MizarMmkvStore.encryptedEntries.delete(owned.slot);}catch(error){owned.entry.closeUnknown=true;throw error as Error;}}}
  /** Internal maintenance integration; none of these native paths are wire APIs. */
  static maintenanceRoot(context:common.UIAbilityContext):string{MizarMmkvStore.open(context);return MizarMmkvStore.root;}
  static maintenanceLease(namespace:string,id:string,acquire:boolean):boolean{
    const slot='mizar.encrypted.v1.'+encryptedHash(namespace+'\0'+id);
    if(acquire){if(MizarMmkvStore.encryptedEntries.has(slot)||MizarMmkvStore.encryptedOpenAttempts.has(slot)||MizarMmkvStore.maintenanceLeases.has(slot))return false;MizarMmkvStore.maintenanceLeases.add(slot);return true;}
    return MizarMmkvStore.maintenanceLeases.delete(slot);
  }
  static maintenanceLiveEntry(namespace:string,id:string):boolean{const entry=MizarMmkvStore.encryptedEntries.get('mizar.encrypted.v1.'+encryptedHash(namespace+'\0'+id));return !!entry&&!entry.closeUnknown&&entry.references>0;}
  static maintenanceSetCurrentRoot(namespace:string,id:string,root:string):void{if(root!==MizarMmkvStore.root&&!root.startsWith(MizarMmkvStore.root+'/encrypted-maintenance-v1/'+encryptedHash(namespace+'\0'+id)+'/generation-'))throw new MizarStorageInspectionError('STORAGE_ERROR');MizarMmkvStore.encryptedCurrentRoots.set('mizar.encrypted.v1.'+encryptedHash(namespace+'\0'+id),root);}
  static maintenanceSetCurrentKeyHash(namespace:string,id:string,keyHash:string|undefined):void{const slot='mizar.encrypted.v1.'+encryptedHash(namespace+'\0'+id);if(keyHash===undefined){MizarMmkvStore.encryptedCurrentKeyHashes.delete(slot);return;}if(!/^[0-9a-f]{64}$/.test(keyHash))throw new MizarStorageInspectionError('STORAGE_ERROR');MizarMmkvStore.encryptedCurrentKeyHashes.set(slot,keyHash);}
  static maintenanceOriginalFingerprint(context:common.UIAbilityContext,namespace:string,id:string):string|undefined{MizarMmkvStore.open(context);if(!MizarMmkvStore.encryptedMetadata)MizarMmkvStore.encryptedMetadata=MizarMmkvStore.checkedOpen(MizarMmkvStore.root,'mizar.runtime.encrypted.metadata.v1');return MizarMmkvStore.encryptedMetadata.decodeString('e:'+encryptedHash(namespace)+':'+encryptedHash(id));}
  static maintenanceVerifyKey(context:common.UIAbilityContext,namespace:string,id:string,key:string):void{
    validateMizarStorageNamespace(namespace);if(!/^[A-Za-z0-9_-]{1,64}$/.test(id)||!/^[!-~]{16}$/.test(key))throw new MizarStorageInspectionError('INVALID_ARGUMENT');
    MizarMmkvStore.open(context);if(!MizarMmkvStore.encryptedMetadata)MizarMmkvStore.encryptedMetadata=MizarMmkvStore.checkedOpen(MizarMmkvStore.root,'mizar.runtime.encrypted.metadata.v1');
    if(MizarMmkvStore.encryptedMetadata.decodeString('e:'+encryptedHash(namespace)+':'+encryptedHash(id))!==encryptedHash(key))throw new MizarStorageInspectionError('STORAGE_ERROR');
  }
  static maintenanceSlotExists(context:common.UIAbilityContext,namespace:string,id:string):boolean{
    validateMizarStorageNamespace(namespace);if(typeof id!=='string'||!/^[A-Za-z0-9_-]{1,64}$/.test(id))throw new MizarStorageInspectionError('INVALID_ARGUMENT');
    MizarMmkvStore.open(context);const root=MizarMmkvStore.root,metadataID='mizar.runtime.encrypted.metadata.v1',metadataPath=root+'/'+metadataID,data=fs.accessSync(metadataPath),crc=fs.accessSync(metadataPath+'.crc');
    if(data!==crc||data&&!isMizarMmkvFileValid(metadataPath,():boolean=>MMKV.isFileValid(metadataID,root)))throw new MizarStorageInspectionError('STORAGE_ERROR');if(!data)return false;
    if(!MizarMmkvStore.encryptedMetadata)MizarMmkvStore.encryptedMetadata=MizarMmkvStore.checkedOpen(root,metadataID);
    const fingerprint=MizarMmkvStore.encryptedMetadata.decodeString('e:'+encryptedHash(namespace)+':'+encryptedHash(id));if(fingerprint===undefined)return false;
    const slot='mizar.encrypted.v1.'+encryptedHash(namespace+'\0'+id),path=root+'/'+slot;
    if(typeof fingerprint!=='string'||!/^[0-9a-f]{64}$/.test(fingerprint)||!fs.accessSync(path)||!fs.accessSync(path+'.crc')||!isMizarMmkvFileValid(path,():boolean=>MMKV.isFileValid(slot,root)))throw new MizarStorageInspectionError('STORAGE_ERROR');return true;
  }
}
/** Owner tokens rather than MMKV IDs or filesystem paths cross the private wire. */
export class MizarEncryptedStorageOwner {
  static operations:string[]=['encryptedStorageOpen','encryptedStorageInvoke','encryptedStorageClose'];
  private handles:Map<string,MizarEncryptedOwned>=new Map();private disposed:boolean=false;private context:common.UIAbilityContext;
  constructor(context:common.UIAbilityContext){this.context=context;}
  private exact(args:EncryptedArgs,allowed:string[]):void {if(Object.keys(args).length!==allowed.length||Object.keys(args).some((key:string):boolean=>!allowed.includes(key)))throw new MizarStorageInspectionError('INVALID_ARGUMENT');}
  perform(action:string,json:string):Object|null {
    if(this.disposed)throw new MizarStorageInspectionError('CANCELLED');let args:EncryptedArgs;
    try{if(json.length>3145728)throw new Error('Bounded arguments required');args=JSON.parse(json) as EncryptedArgs;if(!args||typeof args!=='object'||Array.isArray(args))throw new Error('Object arguments required');}catch(_){throw new MizarStorageInspectionError('INVALID_ARGUMENT');}
    if(action==='encryptedStorageOpen'){this.exact(args,['namespace','id','key']);if(typeof args.namespace!=='string'||typeof args.id!=='string'||typeof args.key!=='string')throw new MizarStorageInspectionError('INVALID_ARGUMENT');if(this.handles.size>=8)throw new MizarStorageInspectionError('RESOURCE_EXHAUSTED');const owned=MizarMmkvStore.encryptedOpen(this.context,args.namespace,args.id,args.key);const handle=util.generateRandomUUID(false).toLowerCase();this.handles.set(handle,owned);const result:EncryptedOpened={handle:handle};return result;}
    if(typeof args.handle!=='string')throw new MizarStorageInspectionError('INVALID_ARGUMENT');const owned=this.handles.get(args.handle);if(!owned)throw new MizarStorageInspectionError('INVALID_ARGUMENT');
    if(action==='encryptedStorageClose'){this.exact(args,['handle']);this.handles.delete(args.handle);MizarMmkvStore.encryptedRelease(owned);return null;}
    if(action!=='encryptedStorageInvoke'||args.namespace!==owned.namespace||typeof args.operation!=='string')throw new MizarStorageInspectionError('INVALID_ARGUMENT');const store=owned.entry.store;
    if(args.operation==='inspectStorage'){this.exact(args,['handle','namespace','operation','includeValues']);if(typeof args.includeValues!=='boolean')throw new MizarStorageInspectionError('INVALID_ARGUMENT');return store.inspectSync(owned.namespace,args.includeValues);}
    if(args.operation==='clearStorage'){this.exact(args,['handle','namespace','operation']);return store.clearSync(owned.namespace);}
    if(typeof args.key!=='string'||!args.key.startsWith(owned.namespace)||!validLegacyKey(args.key))throw new MizarStorageInspectionError('INVALID_ARGUMENT');
    if(args.operation==='setStorage'){this.exact(args,['handle','namespace','operation','key','value']);if(typeof args.value!=='string')throw new MizarStorageInspectionError('INVALID_ARGUMENT');try{JSON.parse(args.value);}catch(_){throw new MizarStorageInspectionError('INVALID_ARGUMENT');}const bytes=inspectionUtf8Bytes(args.value);if(bytes>2097152)throw new MizarStorageInspectionError('RESOURCE_EXHAUSTED');const entries=store.inspectSync(owned.namespace,true).entries;let total=bytes,existing=false;for(const entry of entries){if(entry.key===args.key)existing=true;else total+=entry.valueBytes??0;}if(total>33554432||!existing&&entries.length>=4096)throw new MizarStorageInspectionError('RESOURCE_EXHAUSTED');store.putSync(args.key,args.value);return null;}
    this.exact(args,['handle','namespace','operation','key']);if(args.operation==='getStorage')return store.hasSync(args.key)?store.getSync(args.key,''):null;if(args.operation==='removeStorage'){store.deleteSync(args.key);return null;}throw new MizarStorageInspectionError('INVALID_ARGUMENT');
  }
  dispose():void {if(this.disposed)return;this.disposed=true;for(const owned of this.handles.values()){try{MizarMmkvStore.encryptedRelease(owned);}catch(_){/* Unknown original MMKV close remains globally held. */}}this.handles.clear();}
}
