import { storageInspectionOptions, storageInspectionKeys, storageInspectionValueBytes, storageInspectionPacket } from './storage-inspection.mjs';
export function createWebStorageInspection(storage) {
  const supported = !!storage && typeof storage.key === 'function' && typeof storage.getItem === 'function';
  let disposed = false;
  return {
    supported,
    inspect(input) {
      if (disposed) throw Object.assign(new Error('Storage owner disposed'), { code: 'CANCELLED' });
      if (!supported) throw Object.assign(new Error('Storage enumeration unavailable'), { code: 'UNSUPPORTED' });
      const { namespace, includeValues } = storageInspectionOptions(input);
      const length = storage.length;
      if (!Number.isSafeInteger(length) || length < 0) throw Object.assign(new Error('Invalid storage length'), { code: 'STORAGE_ERROR' });
      const keys = [];
      for (let index = 0; index < length; index++) {
        const key = storage.key(index);
        if (key === null) throw Object.assign(new Error('Storage changed during enumeration'), { code: 'STORAGE_ERROR' });
        keys.push(key);
      }
      const entries = storageInspectionKeys(keys, namespace).map(key => ({ key,
        valueBytes: includeValues ? storageInspectionValueBytes(storage.getItem(key)) : null }));
      return storageInspectionPacket(entries, 'local-storage');
    },
    clear(input) {
      if (disposed) throw Object.assign(new Error('Storage owner disposed'), { code: 'CANCELLED' });
      if (!supported || typeof storage.removeItem !== 'function') throw Object.assign(new Error('Storage removal unavailable'), { code: 'UNSUPPORTED' });
      const { namespace } = storageInspectionOptions(input, false);
      const length = storage.length, keys = [];
      if (!Number.isSafeInteger(length) || length < 0) throw Object.assign(new Error('Invalid storage length'), { code: 'STORAGE_ERROR' });
      for (let index = 0; index < length; index++) { const key = storage.key(index); if (key === null) throw Object.assign(new Error('Storage changed during enumeration'), {code:'STORAGE_ERROR'}); keys.push(key); }
      // Complete canonical-key preflight before the first destructive operation.
      const selected = storageInspectionKeys(keys, namespace);
      for (const key of selected) { storage.removeItem(key); if (storage.getItem(key) !== null) throw Object.assign(new Error('Storage removal was not committed'), {code:'STORAGE_ERROR'}); }
      return {removedCount:selected.length, scope:'namespace'};
    },
    dispose() { disposed = true; },
  };
}
