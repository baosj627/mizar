import { MizarError } from '../../core/src/errors.ts';
import { sandboxFields } from '../../core/src/sandbox-files.mjs';
import { encryptedStorageMaintenanceOperations } from '../../core/src/encrypted-storage-maintenance.ts';
import type { EncryptedStorageMaintenanceOperation, EncryptedStorageMaintenancePort } from '../../core/src/encrypted-storage-maintenance.ts';
import type { MizarRuntimeBridge } from './shared.ts';
const codes = ['NOT_INITIALIZED','UNSUPPORTED','INVALID_ARGUMENT','TIMEOUT','CANCELLED','STORAGE_ERROR','SYSTEM_ERROR','PERMISSION_DENIED','RESOURCE_EXHAUSTED'];
type ActualJob = { encoded: string; done: boolean; dispatched: boolean; cancelUndispatched?: () => void; detach?: () => void };
// Original captured bridge, not adapter/runtime identity, owns physical quota.
const ledgers = new WeakMap<MizarRuntimeBridge, Set<ActualJob>>();
const sources = new WeakMap<MizarRuntimeBridge, string>();
const failure = (code: MizarError['code'] = 'STORAGE_ERROR') => new MizarError(code,'The original native local maintenance did not complete; existing data retained');
export function createLynxEncryptedStorageMaintenance(bridge: MizarRuntimeBridge | null | undefined, ready: Promise<void>, operations: Set<string>): EncryptedStorageMaintenancePort & { dispose(): Promise<void>; retirementComplete(): boolean } {
  const originalInvoke = bridge?.invoke;
  let disposed = false, ledger = bridge ? ledgers.get(bridge) : undefined;
  const owned = new Set<ActualJob>(), waiters = new Set<() => void>();
  if (bridge && !ledger) { ledger = new Set(); ledgers.set(bridge, ledger); }
  const completeCatalog = () => encryptedStorageMaintenanceOperations.slice(0,5).every(name => operations.has(name));
  const available = (operation: EncryptedStorageMaintenanceOperation) => !disposed && typeof originalInvoke === 'function' && completeCatalog() && operations.has(operation);
  return {
    available,
    invoke(operation, wire, guard) {
      if (disposed) return Promise.reject(failure('CANCELLED'));
      if (typeof originalInvoke !== 'function' || !bridge || !ledger) return operation === 'getEncryptedStorageMaintenanceCapabilities' ? Promise.resolve(null) : Promise.reject(failure('UNSUPPORTED'));
      if (ledger.size >= 4) return Promise.reject(failure('RESOURCE_EXHAUSTED'));
      // Snapshot before handshake; callers immediately drop their secret field.
      let encoded: string, deadline = Infinity;
      try {
        const query = operation === 'getEncryptedStorageMaintenanceCapabilities' || operation === 'getEncryptedStorageMaintenanceInfo';
        const raw = sandboxFields(wire, operation === 'getEncryptedStorageMaintenanceCapabilities' ? ['namespace','requestId','timeout'] : operation === 'getEncryptedStorageMaintenanceInfo' ? ['namespace','id','requestId','timeout'] : ['namespace','id','key','oldKey','newKey','currentKey','token','expectedRevision','requestId','timeout']);
        if (guard) deadline = guard.deadline;
        else if (typeof raw.timeout === 'number' && Number.isSafeInteger(raw.timeout) && raw.timeout >= 1 && raw.timeout <= 120000) deadline = Date.now() + raw.timeout;
        if (query) { delete raw.requestId; delete raw.timeout; } encoded = JSON.stringify(raw);
      } catch { return Promise.reject(failure('INVALID_ARGUMENT')); }
      const job: ActualJob = { encoded, done: false, dispatched: false }; ledger.add(job); owned.add(job);
      const finish = () => { if (job.done) return; job.done = true; job.encoded = ''; try { job.detach?.(); } catch {} job.detach = undefined; ledger!.delete(job); owned.delete(job); if (!owned.size) { for (const resolve of waiters) resolve(); waiters.clear(); } };
      return new Promise((resolve, reject) => {
        job.cancelUndispatched = () => { if (!job.done && !job.dispatched) { finish(); reject(failure('CANCELLED')); } };
        if (guard) { try { job.detach = guard.onRetire(job.cancelUndispatched); } catch { finish(); reject(failure('CANCELLED')); return; } }
        void Promise.resolve(ready).then(() => {
          if (job.done) return;
          if (disposed) { finish(); reject(failure('CANCELLED')); return; }
          if (!available(operation)) { finish(); if (operation === 'getEncryptedStorageMaintenanceCapabilities') resolve(null); else reject(failure('UNSUPPORTED')); return; }
          // Handshake waiting is part of the caller's original deadline. A
          // logical cancellation can retire only this still-undispatched job.
          if (Date.now() >= deadline) { finish(); reject(failure('TIMEOUT')); return; }
          if (guard) { try { if (!guard.active()) { finish(); reject(failure('CANCELLED')); return; } } catch { finish(); reject(failure('CANCELLED')); return; } }
          if (job.done || disposed) { finish(); reject(failure('CANCELLED')); return; }
          if (Number.isFinite(deadline)) {
            // The native worker gets the remaining original budget, not a new
            // full timeout starting after a possibly slow handshake.
            const remaining = Math.ceil(deadline - Date.now());
            if (remaining < 1) { finish(); reject(failure('TIMEOUT')); return; }
            const bounded = JSON.parse(job.encoded);
            if (Object.prototype.hasOwnProperty.call(bounded, 'timeout')) bounded.timeout = remaining;
            job.encoded = JSON.stringify(bounded); for (const secret of ['key','oldKey','newKey','currentKey']) delete bounded[secret];
          }
          job.dispatched = true;
          try { originalInvoke.call(bridge, operation, job.encoded, packet => {
            if (job.done) return;
            try {
              const raw = sandboxFields(packet,['data','error','maintenancePhysicalComplete']);
              // Neither default bridge timer nor owner disposal nor an unknown
              // close can fabricate a completion/refund. Native's isolated
              // maintenance branch explicitly supplies this private field.
              if (raw.maintenancePhysicalComplete !== true) return;
              if (raw.error !== undefined && raw.error !== null) {
                const error = sandboxFields(raw.error,['code','message']);
                if (typeof error.code !== 'string' || !codes.includes(error.code)) return;
                finish(); reject(failure(error.code as MizarError['code'])); return;
              }
              if (!Object.prototype.hasOwnProperty.call(raw,'data')) return;
              // A replacement runtime on the same original native bridge
              // cannot relabel that bridge as a different platform. Read only
              // own data descriptors; public Core still validates all fields.
              if (!(raw.data === null && operation === 'getEncryptedStorageMaintenanceCapabilities')) {
                let receipt = raw.data;
                if (operation === 'createEncryptedStorageBackup') receipt = receipt && typeof receipt === 'object' ? Object.getOwnPropertyDescriptor(receipt, 'backup')?.value : undefined;
                const source = receipt && typeof receipt === 'object' ? Object.getOwnPropertyDescriptor(receipt, 'source') : undefined;
                const scope = receipt && typeof receipt === 'object' ? Object.getOwnPropertyDescriptor(receipt, 'scope') : undefined;
                const authentication = receipt && typeof receipt === 'object' ? Object.getOwnPropertyDescriptor(receipt, 'authentication') : undefined;
                const platform = source && 'value' in source ? source.value : undefined;
                if (!['android-owned-encrypted-storage','ios-owned-encrypted-storage','harmony-owned-encrypted-storage'].includes(platform) || scope?.value !== 'same-install' || authentication?.value !== 'os-vault' || sources.has(bridge) && sources.get(bridge) !== platform) {
                  finish(); reject(failure()); return;
                }
                sources.set(bridge, platform);
              }
              finish(); if (disposed) reject(failure('CANCELLED')); else resolve(raw.data);
            } catch { /* Original unknown callback remains charged and retained. */ }
          }); } catch { /* Invoke may have entered native work: do not refund/retry. */ }
          finally { job.encoded = ''; /* Only the physical obligation remains; drop the JS wire/key reference. */ }
        }, () => { if (job.done) return; finish(); reject(failure('UNSUPPORTED')); });
      });
    },
    retirementComplete: () => owned.size === 0,
    dispose() { disposed = true; for (const job of owned) job.cancelUndispatched?.(); if (!owned.size) return Promise.resolve(); return new Promise<void>(resolve => waiters.add(resolve)); },
  };
}
