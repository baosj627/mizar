// Adapted from mizar-mmkv/adapter.ts's warmed namespace memory mirror. Unlike
// its optimistic fallback, a Mizar mirror commits only confirmed backend writes.
import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
interface Port {getStorage<T>(key:string):Promise<T|null>;setStorage(key:string,value:unknown):Promise<void>;removeStorage(key:string):Promise<void>}
export interface StorageMirrorOptions {keys:string[]}
export interface StorageMirror {
  getSync<T=unknown>(key:string):T|null;
  setStorage(key:string,value:unknown):Promise<void>;
  removeStorage(key:string):Promise<void>;
  refresh():Promise<void>;
  dispose():void;
}
const failure = (code:'INVALID_ARGUMENT'|'RESOURCE_EXHAUSTED'|'CANCELLED'|'STORAGE_ERROR', message:string) => new MizarError(code,message);
export function createStorageMirrorFactory(port:Port) {
  const owners = new Set<StorageMirror>(); let disposed = false;
  async function create(input:StorageMirrorOptions):Promise<StorageMirror> {
    const options = sandboxFields(input,['keys']);
    if (!Array.isArray(options.keys) || options.keys.length > 4096) throw failure('INVALID_ARGUMENT','Mirror keys must be a bounded array');
    const keys:string[] = [];
    for (let index=0;index<options.keys.length;index++) {
      const descriptor = Object.getOwnPropertyDescriptor(options.keys,String(index));
      if (!descriptor || !Object.prototype.hasOwnProperty.call(descriptor,'value') || typeof descriptor.value !== 'string' || !descriptor.value.trim() || sandboxUtf8Size(descriptor.value)>4096) throw failure('INVALID_ARGUMENT','Mirror keys must be data strings');
      keys.push(descriptor.value);
    }
    if (new Set(keys).size !== keys.length || sandboxUtf8Size(JSON.stringify(keys))>1024*1024) throw failure('INVALID_ARGUMENT','Mirror keys must be unique and bounded');
    if (disposed) throw failure('CANCELLED','Storage mirror factory disposed');
    const values = new Map<string,string>(); let closed=false, tail:Promise<unknown>=Promise.resolve();
    const active = () => {if (disposed || closed) throw failure('CANCELLED','Storage mirror disposed');};
    const select = (key:string) => {active();if (!keys.includes(key)) throw failure('INVALID_ARGUMENT','Key was not selected for this mirror');};
    const snapshot = (value:unknown) => {
      let json:string|undefined;try {json=JSON.stringify(value);}catch {throw failure('INVALID_ARGUMENT','Mirror values must be JSON serializable');}
      if (json===undefined) throw failure('INVALID_ARGUMENT','Mirror values must be JSON serializable');
      if (sandboxUtf8Size(json)>1024*1024) throw failure('RESOURCE_EXHAUSTED','Storage mirror exceeds 1 MiB');return json;
    };
    const validate = (next:Map<string,string>) => {let bytes=0;for(const [key,json] of next) bytes+=sandboxUtf8Size(key)+sandboxUtf8Size(json);if(bytes>1024*1024) throw failure('RESOURCE_EXHAUSTED','Storage mirror exceeds 1 MiB');};
    const queued = <T>(work:()=>Promise<T>):Promise<T> => {
      active();const task=tail.catch(()=>{}).then(async()=>{active();return work();});tail=task;return task;
    };
    async function hydrate() {
      const next = new Map<string,string>();
      for(const key of keys) {active();const value=await port.getStorage(key);active();next.set(key,snapshot(value));validate(next);}
      active();values.clear();for(const [key,json] of next) values.set(key,json);
    }
    const mirror:StorageMirror = {
      getSync<T>(key:string):T|null {select(key);if(!values.has(key)) throw failure('STORAGE_ERROR','Mirror hydration is incomplete');return JSON.parse(values.get(key)!) as T|null;},
      setStorage(key,value) {try {select(key);const json=snapshot(value);return queued(async()=>{const next=new Map(values);next.set(key,json);validate(next);await port.setStorage(key,JSON.parse(json));active();values.set(key,json);});}catch(error){return Promise.reject(error);}},
      removeStorage(key) {try {select(key);return queued(async()=>{await port.removeStorage(key);active();values.set(key,'null');});}catch(error){return Promise.reject(error);}},
      refresh() {try{return queued(hydrate);}catch(error){return Promise.reject(error);}},
      dispose() {if(closed)return;closed=true;values.clear();keys.length=0;owners.delete(mirror);},
    };
    owners.add(mirror);
    try {await queued(hydrate);active();return mirror;}catch(error){mirror.dispose();throw error;}
  }
  return {create,dispose(){if(disposed)return;disposed=true;for(const owner of [...owners])owner.dispose();owners.clear();}};
}
