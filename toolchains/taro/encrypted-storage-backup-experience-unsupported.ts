import { MizarError } from '../../packages/core/src/errors.ts';
import type { Mizar } from '../../packages/core/src/types.ts';
import type { EncryptedStorageBackupExperienceState } from '../../src/components/demo/encrypted-storage-backup-experience.ts';

/** This target has encrypted CRUD, but no native local backup provider. */
export function createEncryptedStorageBackupExperience(api: Pick<Mizar, 'getEncryptedStorageMaintenanceCapabilities'>, active: () => void) {
  let retired = false;
  const check = () => { active(); if (retired) throw new MizarError('CANCELLED', '体验已结束'); };
  const unavailable = async () => { check(); throw new MizarError('UNSUPPORTED', '本机备份与恢复请在 App 中体验'); };
  const getState = (): EncryptedStorageBackupExperienceState => ({ prepared: false, backedUp: false, modified: false, restored: false,
    value: null, backupValue: null, remainingRestores: null, capabilities: null, existingBackups: [],
    backupAvailable: false, blockedByExistingBackup: false, locked: false, busy: false });
  return {
    async initialize() { check(); await api.getEncryptedStorageMaintenanceCapabilities(); check(); return null; },
    getState, prepare: unavailable, backup: unavailable, modify: unavailable, restore: unavailable, restorePrevious: unavailable, read: unavailable,
    async dispose() { retired = true; },
  };
}
