export function storageMaintenanceOptions(input: unknown): {namespace:string};
export function storageClearResult(input: unknown): {removedCount:number;scope:'namespace'};
export function storageBackendResult(input: unknown): {backend:'mmkv';scope:'shared-store';totalBytes:number;actualBytes:number};
