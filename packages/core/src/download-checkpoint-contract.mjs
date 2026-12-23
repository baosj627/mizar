// App-only checkpoint wire policy. Portable validation is not OS authentication
// and never grants access to a file, legacy resume journal, or another runtime.
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
import { CHECKPOINT_DEFAULT_TTL, CHECKPOINT_MAX_TTL, checkpointToken } from './download-checkpoint-options.mjs';
export { CHECKPOINT_DEFAULT_TTL, CHECKPOINT_MAX_TTL, checkpointBindingId, checkpointToken, checkpointSignal, snapshotSaveDownloadCheckpointOptions, snapshotReleaseDownloadCheckpointOptions, checkpointHasCredentials, checkpointNonCredentialHeaders, checkpointRestoreEnvelope } from './download-checkpoint-options.mjs';
export const CHECKPOINT_FILES = 16;
export const CHECKPOINT_FILE_BYTES = 50 * 1024 * 1024;
export const CHECKPOINT_METADATA_BYTES = 16 * 1024;
export const CHECKPOINT_PHYSICAL_TASKS = 4;
export const CHECKPOINT_SOURCES = ['android-owned-checkpoint', 'ios-owned-checkpoint', 'harmony-owned-checkpoint'];
export const checkpointOperations = ['getDownloadCheckpointCapabilities', 'saveDownloadCheckpoint', 'restoreDownloadCheckpoint', 'releaseDownloadCheckpoint', 'cancelDownloadCheckpointOperation'];
export const checkpointProtectedFields = ['format', 'checkpointId', 'namespaceHash', 'productHash', 'ownerId', 'resourceId', 'bindingHash', 'urlHash', 'headersHash', 'hadCredentials', 'maximumBytes', 'receivedBytes', 'totalBytes', 'strongETag', 'prefixHash', 'fileInode', 'fileDevice', 'createdAt', 'expiresAt', 'chargedBytes', 'tokenHash', 'state', 'claimEpoch', 'claimOwnerId', 'claimResourceId', 'revision'];
const fail = (code, message = 'Invalid bounded owned download checkpoint data') => { throw Object.assign(new Error(message), { code }); };
const own = (value, names, code = 'INVALID_ARGUMENT') => { try { return sandboxFields(value, names); } catch { return fail(code); } };
function exact(value, names, code) { const result = own(value, names, code); if (Reflect.ownKeys(result).length !== names.length || names.some(name => !Object.prototype.hasOwnProperty.call(result, name))) fail(code); return result; }
const integer = (value, low, high, code = 'INVALID_ARGUMENT') => { if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < low || value > high) fail(code); return value; };
export function checkpointRequestId(input, code = 'INVALID_ARGUMENT') { if (typeof input !== 'string' || !/^[A-Za-z0-9_.:-]{1,160}$/.test(input)) fail(code); return input; }
export function validateDownloadCheckpointCapabilities(input) {
  const keys = ['version', 'save', 'restore', 'release', 'source', 'scope', 'authentication', 'background', 'maxCheckpoints', 'maxFileBytes', 'metadataReservationBytes', 'defaultTtlMs', 'maxTtlMs', 'maxPhysicalTasks'];
  const raw = exact(input, keys, 'SYSTEM_ERROR');
  if (raw.version !== 1 || !CHECKPOINT_SOURCES.includes(raw.source) || raw.scope !== 'process-restart' || raw.authentication !== 'os-vault' || raw.background !== false || ['save', 'restore', 'release'].some(key => typeof raw[key] !== 'boolean')
    || raw.maxCheckpoints !== CHECKPOINT_FILES || raw.maxFileBytes !== CHECKPOINT_FILE_BYTES || raw.metadataReservationBytes !== CHECKPOINT_METADATA_BYTES || raw.defaultTtlMs !== CHECKPOINT_DEFAULT_TTL || raw.maxTtlMs !== CHECKPOINT_MAX_TTL || raw.maxPhysicalTasks !== CHECKPOINT_PHYSICAL_TASKS) fail('SYSTEM_ERROR');
  return Object.freeze({ ...raw });
}
export function validateDownloadCheckpointReceipt(input, source, now = Date.now()) {
  const keys = ['token', 'expiresAt', 'receivedBytes', 'totalBytes', 'maxBytes', 'source']; const raw = exact(input, keys, 'NETWORK_ERROR');
  if (!CHECKPOINT_SOURCES.includes(source) || raw.source !== source) fail('NETWORK_ERROR'); checkpointToken(raw.token, 'NETWORK_ERROR');
  integer(raw.maxBytes, 1, CHECKPOINT_FILE_BYTES, 'NETWORK_ERROR'); integer(raw.receivedBytes, 1, raw.maxBytes - 1, 'NETWORK_ERROR'); integer(raw.totalBytes, raw.receivedBytes + 1, raw.maxBytes, 'NETWORK_ERROR'); integer(raw.expiresAt, 1, Number.MAX_SAFE_INTEGER, 'NETWORK_ERROR');
  if (typeof now !== 'number' || !Number.isSafeInteger(now) || raw.expiresAt <= now || raw.expiresAt - now > CHECKPOINT_MAX_TTL) fail('NETWORK_ERROR');
  return Object.freeze({ ...raw });
}
export function validateProtectedDownloadCheckpoint(input) {
  const raw = exact(input, checkpointProtectedFields, 'STORAGE_ERROR');
  const uuid = value => typeof value === 'string' && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/.test(value), hash = value => typeof value === 'string' && /^[0-9a-f]{64}$/.test(value), identity = value => typeof value === 'string' && /^(?:0|[1-9][0-9]{0,19})$/.test(value);
  if (raw.format !== 'MIZAR-DOWNLOAD-CHECKPOINT-2' || !uuid(raw.checkpointId) || raw.resourceId !== raw.checkpointId || !uuid(raw.ownerId) || ['namespaceHash', 'productHash', 'bindingHash', 'urlHash', 'headersHash', 'prefixHash', 'tokenHash'].some(key => !hash(raw[key])) || typeof raw.hadCredentials !== 'boolean'
    || !identity(raw.fileInode) || raw.fileInode === '0' || !(raw.fileDevice === null || identity(raw.fileDevice)) || !['preparing', 'ready', 'claimed', 'retiring'].includes(raw.state)) fail('STORAGE_ERROR');
  integer(raw.maximumBytes, 1, CHECKPOINT_FILE_BYTES, 'STORAGE_ERROR'); integer(raw.receivedBytes, 1, raw.maximumBytes - 1, 'STORAGE_ERROR'); integer(raw.totalBytes, raw.receivedBytes + 1, raw.maximumBytes, 'STORAGE_ERROR');
  integer(raw.createdAt, 1, Number.MAX_SAFE_INTEGER, 'STORAGE_ERROR'); integer(raw.expiresAt, raw.createdAt + 1000, raw.createdAt + CHECKPOINT_MAX_TTL, 'STORAGE_ERROR'); integer(raw.revision, 0, Number.MAX_SAFE_INTEGER, 'STORAGE_ERROR');
  if (raw.chargedBytes !== raw.maximumBytes + CHECKPOINT_METADATA_BYTES || typeof raw.strongETag !== 'string' || !/^"[^"\u0000-\u0020\u007f]*"$/.test(raw.strongETag)) fail('STORAGE_ERROR');
  try { if (sandboxUtf8Size(raw.strongETag) > 2048) fail('STORAGE_ERROR'); } catch { fail('STORAGE_ERROR'); }
  const claims = [raw.claimEpoch, raw.claimOwnerId, raw.claimResourceId], none = claims.every(value => value === null), complete = claims.every(uuid);
  if (raw.state === 'claimed' ? !complete : raw.state === 'retiring' ? !none && !complete : !none) fail('STORAGE_ERROR');
  return Object.freeze({ ...raw });
}
