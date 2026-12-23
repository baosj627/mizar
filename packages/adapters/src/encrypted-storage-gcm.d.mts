import type {EncryptedStoragePort} from '../../core/src/encrypted-storage.ts';
export function createGCMEncryptedRuntime(input:any):{supported:boolean;open(input:{namespace:string;id:string;key:string}):Promise<EncryptedStoragePort>;dispose():void};
export function encryptedBytesBase64(bytes:Uint8Array):string;
export function encryptedBase64Bytes(value:string,max?:number):Uint8Array;
export function createEncryptedStorageWire(manager:ReturnType<typeof createGCMEncryptedRuntime>):{supported:boolean;methods:Record<string,(input:any)=>Promise<unknown>>;dispose():void};
