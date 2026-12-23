import { MizarError } from '@mizar/core';
import type { Mizar, EncryptedStorage } from '@mizar/core';

type API = Pick<Mizar, 'getEncryptedStorageMaintenanceCapabilities' | 'getEncryptedStorageMaintenanceInfo' | 'createEncryptedStorage' | 'createEncryptedStorageBackup' | 'rotateEncryptedStorageKey' | 'restoreEncryptedStorageBackup' | 'releaseEncryptedStorageBackup'>;
const id = 'mizar_demo_rotation_v1';
// Deliberately public, synthetic keys for this one dedicated demo slot only.
const oldKey = 'MizarRotateOld01', newKey = 'MizarRotateNew01';
const owner = 'Mizar non-secret key rotation fixture v1';

export type RotationDemoStep = 'prepared' | 'backed-up' | 'rotated' | 'verified' | 'restored';
export async function runEncryptedStorageRotationDemo(api: API, active: () => void, onStep?: (step: RotationDemoStep, value?: unknown) => void): Promise<unknown> {
  active();
  const capabilities = await api.getEncryptedStorageMaintenanceCapabilities();
  active();
  if (!capabilities?.keyRotation) throw new MizarError('UNSUPPORTED', '此端未登记本机密钥轮换能力');
  async function opened<T>(key: string, body: (store: EncryptedStorage) => Promise<T>): Promise<T> {
    active();
    const store = await api.createEncryptedStorage({ id, key });
    try { active(); return await body(store); } finally { await store.dispose(); }
  }
  const value = { message: '换了钥匙，内容还是这句话。', version: 1 };
  await opened(oldKey, async store => {
    const marker = await store.getStorage('owner'), keys = await store.getStorageKeys();
    active();
    if (marker !== null && marker !== owner || marker !== owner && keys.keys.length || keys.keys.some(key => !['owner', 'value'].includes(key))) {
      throw new MizarError('STORAGE_ERROR', '演示 slot 含非演示内容，拒绝修改');
    }
    await store.setStorage('owner', owner);
    await store.setStorage('value', value);
  });
  const before = await api.getEncryptedStorageMaintenanceInfo({ id });
  active();
  onStep?.('prepared', value);
  // Rotation and restoration each retain one real generation. Never erase a
  // previous interrupted fixture or business data just to make this demo run.
  if (before.generationCount + 2 > capabilities.maxGenerations || before.backups.length) {
    throw new MizarError('RESOURCE_EXHAUSTED', '演示保留代或未释放备份已达边界；不自动删除旧数据');
  }
  const backup = await api.createEncryptedStorageBackup({ id, key: oldKey, expectedRevision: before.revision });
  active();
  onStep?.('backed-up');
  const latest = await api.getEncryptedStorageMaintenanceInfo({ id });
  active();
  const rotation = await api.rotateEncryptedStorageKey({ id, oldKey, newKey, expectedRevision: latest.revision });
  active();
  onStep?.('rotated');
  const verifiedRead = async (store: EncryptedStorage) => {
    const result = await store.getStorage('value');
    active();
    if (JSON.stringify(result) !== JSON.stringify(value)) throw new MizarError('STORAGE_ERROR', '密钥维护后原始 MMKV 回读不匹配');
    return result;
  };
  const rotatedReadBack = await opened(newKey, verifiedRead);
  onStep?.('verified', rotatedReadBack);
  const rotatedInfo = await api.getEncryptedStorageMaintenanceInfo({ id });
  active();
  // The backup keeps its original key; prove both the current key and backup
  // key explicitly before restoring, instead of silently re-keying backups.
  const restore = await api.restoreEncryptedStorageBackup({ id, key: oldKey, currentKey: newKey, token: backup.token, expectedRevision: rotatedInfo.revision });
  active();
  const readBack = await opened(oldKey, verifiedRead);
  const restoredInfo = await api.getEncryptedStorageMaintenanceInfo({ id });
  active();
  const release = await api.releaseEncryptedStorageBackup({ id, token: backup.token, expectedRevision: restoredInfo.revision });
  active();
  const after = await api.getEncryptedStorageMaintenanceInfo({ id });
  active();
  onStep?.('restored', readBack);
  return { fixture: 'stable non-secret rotation demo slot only', capabilities, backup, rotation, rotatedReadBack, restore, readBack, release, after };
}
