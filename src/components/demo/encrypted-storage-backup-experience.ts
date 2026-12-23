import { MizarError } from '@mizar/core';
import type { EncryptedStorage, EncryptedStorageBackupInfo, EncryptedStorageBackupReceipt, EncryptedStorageMaintenanceCapabilities, EncryptedStorageMaintenanceInfo, Mizar } from '@mizar/core';

type API = Pick<Mizar, 'getEncryptedStorageMaintenanceCapabilities' | 'getEncryptedStorageMaintenanceInfo' | 'createEncryptedStorage' | 'createEncryptedStorageBackup' | 'restoreEncryptedStorageBackup' | 'releaseEncryptedStorageBackup'>;
export interface EncryptedStorageBackupExperienceState {
  prepared: boolean;
  backedUp: boolean;
  modified: boolean;
  restored: boolean;
  value: string | null;
  backupValue: string | null;
  remainingRestores: number | null;
  capabilities: EncryptedStorageMaintenanceCapabilities | null;
  existingBackups: EncryptedStorageBackupInfo[];
  backupAvailable: boolean;
  blockedByExistingBackup: boolean;
  locked: boolean;
  busy: boolean;
}

const id = 'mizar_demo_maintenance_v1';
const key = 'MizarDemoKey1234';
const owner = 'Mizar non-secret local maintenance fixture v1';

/** A visible, deliberately bounded walkthrough of the existing native API.
 * Each button advances one step, and only this controller's acknowledged
 * backup token may ever be restored or released. */
export function createEncryptedStorageBackupExperience(api: API, active: () => void) {
  const state: EncryptedStorageBackupExperienceState = {
    prepared: false, backedUp: false, modified: false, restored: false,
    value: null, backupValue: null, remainingRestores: null, capabilities: null,
    existingBackups: [], backupAvailable: false, blockedByExistingBackup: false, locked: false, busy: false,
  };
  let initialized = false, registered = false, retired = false, backupToken: string | undefined;
  let owned: EncryptedStorage | undefined, opening: Promise<EncryptedStorage> | undefined;
  const closures = new WeakMap<EncryptedStorage, Promise<void>>();
  const error = (code: 'CANCELLED' | 'INVALID_ARGUMENT' | 'RESOURCE_EXHAUSTED' | 'STORAGE_ERROR' | 'UNSUPPORTED', message: string) => new MizarError(code, message);
  const check = () => { if (retired) throw error('CANCELLED', '体验已经结束'); active(); };
  const close = (store: EncryptedStorage) => {
    let pending = closures.get(store);
    if (!pending) { pending = Promise.resolve().then(() => store.dispose()); closures.set(store, pending); }
    return pending;
  };
  const snapshot = (): EncryptedStorageBackupExperienceState => ({ ...state, existingBackups: state.existingBackups.map(row => ({ ...row })), capabilities: state.capabilities ? { ...state.capabilities } : null });
  async function task<T>(work: (mutation: () => void) => Promise<T>, readOnly = false): Promise<T> {
    check();
    if (state.busy) throw error('RESOURCE_EXHAUSTED', '上一步还没有完成');
    if (state.locked && !readOnly) throw error('STORAGE_ERROR', '上一步结果尚未确认，请重新进入后查看当前示例');
    state.busy = true; let mutated = false;
    try { return await work(() => { check(); mutated = true; }); }
    catch (cause) {
      // Never infer rollback from a missing logical response. Do not retry,
      // restore, or release anything after an uncertain physical operation.
      if (mutated) state.locked = true;
      throw cause;
    } finally { state.busy = false; }
  }
  async function info(): Promise<EncryptedStorageMaintenanceInfo> {
    check(); const value = await api.getEncryptedStorageMaintenanceInfo({ id }); check();
    state.remainingRestores = Math.max(0, state.capabilities!.maxGenerations - value.generationCount);
    state.existingBackups = value.backups.map(row => ({ ...row }));
    state.blockedByExistingBackup = value.backups.some(row => row.token !== backupToken);
    return value;
  }
  async function initializeInside(): Promise<EncryptedStorageMaintenanceCapabilities | null> {
    check();
    if (!initialized) {
      const capabilities = await api.getEncryptedStorageMaintenanceCapabilities(); check();
      state.capabilities = capabilities; initialized = true;
    }
    if (state.capabilities) {
      // Native maintenance admits only an already registered encrypted slot.
      // Opening and closing registers its format/key without writing owner or
      // value; inspect existing demo content before any later mutation.
      if (!registered) {
        const value = await withStore(storedValue); check();
        state.value = value; registered = true;
      }
      await info();
    }
    return state.capabilities ? { ...state.capabilities } : null;
  }
  async function supported() {
    if (!initialized || state.capabilities && !registered) await initializeInside();
    if (!state.capabilities) throw error('UNSUPPORTED', '本机备份与恢复请在 App 中体验');
  }
  async function withStore<T>(work: (store: EncryptedStorage) => Promise<T>): Promise<T> {
    check(); const pending = api.createEncryptedStorage({ id, key }); opening = pending;
    const store = await pending; if (opening === pending) opening = undefined; owned = store;
    try {
      check();
      const marker = await store.getStorage('owner'); check();
      const keys = await store.getStorageKeys(); check();
      if (marker !== null && marker !== owner || marker !== owner && keys.keys.length || keys.keys.some(name => !['owner', 'value'].includes(name))) {
        throw error('STORAGE_ERROR', '这份示例中存在其他内容，不能覆盖');
      }
      return await work(store);
    } finally {
      await close(store); if (owned === store) owned = undefined;
    }
  }
  function text(input: string): string {
    if (typeof input !== 'string' || !input.trim()) throw error('INVALID_ARGUMENT', '请先输入一段示例文字');
    if (input.length > 8192) throw error('RESOURCE_EXHAUSTED', '示例文字过长');
    return input;
  }
  async function storedValue(store: EncryptedStorage): Promise<string | null> {
    const raw = await store.getStorage<{ message: string; version: number }>('value'); check();
    if (raw === null) return null;
    // The previous walkthrough used version 2 for its changed example.
    if (!raw || typeof raw !== 'object' || typeof raw.message !== 'string' || ![1, 2].includes(raw.version) || raw.message.length > 8192) {
      throw error('STORAGE_ERROR', '示例内容无法读取');
    }
    return raw.message;
  }
  async function ownedValue(store: EncryptedStorage): Promise<string | null> {
    const marker = await store.getStorage('owner'); check();
    if (marker !== owner) throw error('STORAGE_ERROR', '这份内容不是本演示创建的，不能恢复');
    return storedValue(store);
  }
  function capacity(value: EncryptedStorageMaintenanceInfo) {
    if (value.generationCount >= state.capabilities!.maxGenerations) throw error('RESOURCE_EXHAUSTED', '本机恢复体验次数已用完，仍可读取已保存的示例');
  }
  function ownBackup(value: EncryptedStorageMaintenanceInfo) {
    if (!backupToken || !value.backups.some(row => row.token === backupToken)) throw error('STORAGE_ERROR', '本次备份没有找到，请重新查看示例状态');
    if (state.blockedByExistingBackup) throw error('RESOURCE_EXHAUSTED', '还有其他未完成的示例备份，请保留原内容');
  }
  return {
    initialize: () => task(() => initializeInside(), true),
    getState: snapshot,
    prepare: (input: string) => task(async mutation => {
      const message = text(input); await supported(); const current = await info();
      if (backupToken || current.backups.length) throw error('RESOURCE_EXHAUSTED', '已有尚未完成的示例备份，请保留原内容');
      capacity(current);
      const result = await withStore(async store => {
        mutation(); await store.setStorage('owner', owner); check();
        mutation(); await store.setStorage('value', { message, version: 1 }); check();
        const value = await storedValue(store);
        if (value !== message) throw error('STORAGE_ERROR', '保存后的示例没有确认');
        return value;
      }); check();
      Object.assign(state, { prepared: true, backedUp: false, modified: false, restored: false, value: result, backupValue: null, backupAvailable: false });
      return result;
    }),
    backup: () => task(async mutation => {
      await supported();
      if (!state.prepared || state.backedUp || state.modified || state.restored) throw error('INVALID_ARGUMENT', '请先保存一份新的示例');
      const current = await info(); capacity(current);
      if (current.backups.length >= state.capabilities!.maxBackups || current.backups.length) throw error('RESOURCE_EXHAUSTED', '已有尚未完成的示例备份，请保留原内容');
      const value = await withStore(storedValue); check();
      if (value !== state.value) throw error('STORAGE_ERROR', '示例内容已经变化，请重新查看');
      mutation(); const receipt = await api.createEncryptedStorageBackup({ id, key, expectedRevision: current.revision });
      backupToken = receipt.token; state.backupAvailable = true;
      state.existingBackups = [...state.existingBackups, { token: receipt.token, revision: receipt.revision, bytes: receipt.bytes, createdAt: receipt.createdAt }]; check();
      state.backedUp = true; state.backupValue = value;
      return { ...receipt, value } as EncryptedStorageBackupReceipt & { value: string | null };
    }),
    modify: (input: string) => task(async mutation => {
      const message = text(input); await supported();
      if (!state.backedUp || state.modified || state.restored) throw error('INVALID_ARGUMENT', '请先完成备份，再改写示例');
      const current = await info(); ownBackup(current); capacity(current);
      if (message === state.backupValue) throw error('INVALID_ARGUMENT', '换一段不同的文字，恢复后更容易看出变化');
      const result = await withStore(async store => {
        if (await storedValue(store) !== state.value) throw error('STORAGE_ERROR', '示例内容已经变化，请重新查看');
        mutation(); await store.setStorage('value', { message, version: 1 }); check();
        const value = await storedValue(store);
        if (value !== message) throw error('STORAGE_ERROR', '改写后的示例没有确认');
        return value;
      }); check();
      state.value = result; state.modified = true;
      return result;
    }),
    restore: () => task(async mutation => {
      await supported();
      if (!state.modified || state.restored) throw error('INVALID_ARGUMENT', '请先把当前示例改成另一段文字');
      const current = await info(); ownBackup(current); capacity(current);
      const token = backupToken!;
      mutation(); await api.restoreEncryptedStorageBackup({ id, key, token, expectedRevision: current.revision }); check();
      const value = await withStore(storedValue); check();
      if (value !== state.backupValue) throw error('STORAGE_ERROR', '恢复后的文字与备份不一致，已保留本次备份');
      state.value = value; state.restored = true;
      const restored = await info(); ownBackup(restored);
      mutation(); await api.releaseEncryptedStorageBackup({ id, token, expectedRevision: restored.revision });
      backupToken = undefined; state.backupAvailable = false;
      state.existingBackups = state.existingBackups.filter(row => row.token !== token); check();
      await info();
      return value;
    }),
    restorePrevious: (token: string) => task(async mutation => {
      await supported();
      if (typeof token !== 'string' || !token || token.length > 128) throw error('INVALID_ARGUMENT', '请选择一份已显示的示例备份');
      if (backupToken) throw error('INVALID_ARGUMENT', '本次体验尚未结束，请先完成本次恢复');
      // The user explicitly selects this previous token. Slot ownership is
      // checked before restore; a list entry alone never authorizes replacing
      // foreign content or cleaning any other prior backup.
      await withStore(ownedValue); check();
      const current = await info(); capacity(current);
      if (!current.backups.some(row => row.token === token)) throw error('INVALID_ARGUMENT', '所选备份不在这份示例中，请刷新后重新选择');
      mutation(); await api.restoreEncryptedStorageBackup({ id, key, token, expectedRevision: current.revision });
      backupToken = token; state.backupAvailable = true; check();
      const value = await withStore(ownedValue); check();
      if (value === null) throw error('STORAGE_ERROR', '备份中没有可读取的示例文字，已保留该备份');
      // Its original text was unknown before restoration. Report only the
      // actual owner-checked readback, never an invented equality assertion.
      Object.assign(state, { prepared: true, backedUp: true, modified: false, restored: true, value, backupValue: value });
      const restored = await info();
      if (!restored.backups.some(row => row.token === token)) throw error('STORAGE_ERROR', '所选备份状态已经变化，请保留当前内容');
      mutation(); await api.releaseEncryptedStorageBackup({ id, token, expectedRevision: restored.revision });
      backupToken = undefined; state.backupAvailable = false;
      state.existingBackups = state.existingBackups.filter(row => row.token !== token); check();
      await info();
      return value;
    }),
    read: () => task(async () => {
      await supported(); const value = await withStore(storedValue); check(); state.value = value; return value;
    }, true),
    async dispose() {
      if (retired) return;
      retired = true;
      const pending = opening;
      if (owned) await close(owned);
      if (pending) { try { await close(await pending); } catch { /* The opening task retains its own failure. */ } }
    },
  };
}
