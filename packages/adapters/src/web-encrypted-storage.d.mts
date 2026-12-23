import type {EncryptedStoragePort} from '../../core/src/encrypted-storage.ts';
export function createWebEncryptedStorage(browser:unknown,storage:unknown):{supported:boolean;open(input:{namespace:string;id:string;key:string}):Promise<EncryptedStoragePort>;dispose():void};
