import { MizarError } from '../../core/src/index.ts';
import { createTaroSandboxFiles } from './taro-sandbox.ts';
import type { DeviceInfo, ManagedFile, ManagedMedia, ManagedImage, MizarAdapter, NetworkInfo, SystemAPI, SystemOperation, WindowInfo } from '../../core/src/index.ts';
import type { TaroRuntime } from './taro.ts';
import { systemOperations } from '../../core/src/system.ts';
import { createNetworkSubscription } from '../../core/src/network.ts';
import { createTaroLocation } from './taro-location.ts';
import { createTaroTransfers } from './taro-transfer.ts';
import { createTaroCapture } from './taro-capture.ts';
import { createTaroFilePicker } from './taro-file-picker.ts';
import { createTaroDocumentShare } from './taro-document-share.ts';
import { createTaroAudioPort } from './taro-audio.ts';
import type { TaroAudioRuntime } from './taro-audio.ts';
import type { AudioPort } from '../../core/src/audio.ts';
import type { DocumentSharePort } from '../../core/src/document-share.ts';
import { createTaroImages } from './taro-image.ts';
import { createTaroOwnedFiles } from './taro-owned-files.ts';
import { createTaroSvgaAudioFiles } from './taro-svga-audio-files.ts';
import { createTaroCameraViews } from './taro-camera.ts';
import { createTaroVideoPlayer } from './taro-video-player.ts';
import { createTaroFaceDetector } from './taro-face.ts';
import { createTaroPermissions } from './taro-permissions.ts';
import { validateOpenURL, validatePhoneCall, validateComposeEmail, validateSystemSettings, validateKeepScreenOn } from '../../core/src/system-validation.mjs';
import { validateVibrateShort, validateScreenBrightness, validateFeedbackNoArgs, validateNotificationFeedback } from '../../core/src/haptic-validation.mjs';
import { sandboxDecodeBytes, validManagedReadBudget } from '../../core/src/sandbox-files.mjs';
import { svgaBase64 } from './svga-codec.mjs';
import { managedFileWriteInput } from './managed-file-write.ts';
import { createTaroKeyboard } from './taro-keyboard.ts';
import { taroHostPlatform, isAlipayRuntime } from './taro-platform.ts';

// Mini-program pickers can return the same OS temporary path to different
// runtime owners. A release must not erase another owner's live resource.
const pathOwners = new Map<string, Set<ManagedFile>>();
const deletingPaths = new Set<string>();
function text(value: unknown): string | null { return typeof value === 'string' && value ? value : null; }
function failure(error: unknown, operation: string): never {
  if (error instanceof MizarError) throw error;
  if ((error as { code?: string })?.code === 'INVALID_ARGUMENT') throw new MizarError('INVALID_ARGUMENT', String((error as Error).message), { operation, cause: error });
  const message = String((error as { errMsg?: string; errorMessage?: string })?.errMsg ?? (error as { errorMessage?: string })?.errorMessage ?? error);
  throw new MizarError(/cancel/i.test(message) ? 'CANCELLED' : /auth|deny|denied|permission/i.test(message) ? 'PERMISSION_DENIED' : /not support|not implemented/i.test(message) ? 'UNSUPPORTED' : /Media|Image/.test(operation) ? 'MEDIA_ERROR' : 'SYSTEM_ERROR', message, { operation, cause: error });
}
export function createTaroSystem(taro: TaroRuntime, getWindowInfo: (() => WindowInfo) | undefined): Pick<MizarAdapter, Exclude<keyof SystemAPI, 'getStorageKeys' | 'getStorageInfo' | 'flushStorage' | 'trimStorage' | 'getStorageBackendInfo'>> & DocumentSharePort & { audio: AudioPort; videoPlayer: NonNullable<MizarAdapter['videoPlayer']>; documentShareCapabilities(): { openDocument: boolean; share: false }; capabilities: Record<SystemOperation, boolean>; getImageCompositionCapabilities: NonNullable<MizarAdapter['getImageCompositionCapabilities']>; compositionCapabilitiesAvailable(): boolean; subscribeKeyboard: NonNullable<MizarAdapter['subscribeKeyboard']>; keyboardCapabilities(): { read: boolean; subscribe: boolean }; readManagedFile: NonNullable<MizarAdapter['readManagedFile']>; writeManagedFile: NonNullable<MizarAdapter['writeManagedFile']>; createSvgaAudioFiles: NonNullable<MizarAdapter['createSvgaAudioFiles']>; createCameraView: NonNullable<MizarAdapter['createCameraView']>; cameraAvailable(): boolean; managedReadAvailable(): boolean; managedWriteAvailable(): boolean; dispose(): void } {
  let disposed = false; let sequence = 0; let audioPins = 0;
  const managedReaders = new Map<string, () => Promise<void>>();
  let managedWrites = 0;
  const location = createTaroLocation(taro);
  const owner = `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
  const keyboard = createTaroKeyboard(taro, getWindowInfo);
  const managed = new Map<string, ManagedFile>();
  const held = new Map<string, number>();
  const previewPins = new Map<string, () => void>();
  const reservations = new Map<object, number>();
  const released = new Set<string>();
  const releases = new Map<string, Promise<void>>();
  const active = () => { if (disposed) throw new MizarError('CANCELLED', 'Taro system adapter was disposed'); };
  const permissions = createTaroPermissions(taro, active);
  const feedbackAvailable=(name:'vibrateShort'|'vibrateLong'|'getScreenBrightness')=>typeof taro[name]==='function'&&taro.canIUse?.(name)===true;
  const hapticTypes=()=>feedbackAvailable('vibrateShort')?(['light','medium','heavy'] as const).filter(type=>type==='medium'||taro.canIUse?.(`vibrateShort.object.type.${type}`)===true):[];
  const checkQuota = (size: number) => { if (managed.size + reservations.size >= 128 || [...managed.values()].reduce((sum, file) => sum + file.size, size) + [...reservations.values()].reduce((sum, value) => sum + value, 0) > 256 * 1024 * 1024) throw new MizarError('RESOURCE_EXHAUSTED', 'Owned temporary file quota exceeded'); };
  const reserve = (size: number) => { active(); checkQuota(size); const token = {}; reservations.set(token, size); return token; };
  const ownedFiles = createTaroOwnedFiles(taro, owner, { active, reserve, release: token => { reservations.delete(token); }, restore: (token, size) => { reservations.set(token, size); }, isQuiescent: () => held.size === 0 && managedReaders.size === 0 && managedWrites === 0 && audioPins === 0, reservationSize: token => reservations.get(token) });
  const registerFile = <T extends ManagedFile>(file: T): T => {
    active(); checkQuota(file.size);
    if (deletingPaths.has(file.path)) throw new MizarError('RESOURCE_EXHAUSTED', 'The platform reused a temporary file currently being released');
    const owners = pathOwners.get(file.path) ?? new Set<ManagedFile>(); owners.add(file); pathOwners.set(file.path, owners); managed.set(file.id, file); return file;
  };
  const forgetFile = (id: string) => { const file = managed.get(id); if (file) { const owners = pathOwners.get(file.path); owners?.delete(file); if (!owners?.size) pathOwners.delete(file.path); } managed.delete(id); released.delete(id); };
  const acquire = (id: string) => {
      active(); const file = managed.get(id); if (!file || released.has(id)) throw new MizarError('INVALID_ARGUMENT', 'Operation requires a live fileId owned by this runtime');
      held.set(id, (held.get(id) ?? 0) + 1); let ended = false;
      return { file, release() { if (ended) return; ended = true; const count = held.get(id)! - 1; if (count) held.set(id, count); else held.delete(id); if (released.has(id)) void unlink(id).catch(() => {}); } };
  };
  const transfers = createTaroTransfers(taro, {
    supported: ownedFiles.supported,
    async register(source, size, check) {
      const path = await ownedFiles.copy(source, size, undefined, check);
      try { check(); return ownedFiles.commit(path, () => registerFile({ id: `taro-file-${owner}-${++sequence}`, path, size })); }
      catch (error) { await ownedFiles.remove(path).catch(() => {}); throw error; }
    },
    async release(ids) { for (const id of ids) await unlink(id); },
    acquire,
  });
  const normalizeNetwork = (networkType: string, connected?: boolean): NetworkInfo => ({
    networkType: connected === false || networkType === 'none' ? 'none' : networkType === 'wifi' ? 'wifi' : /^[2-5]g$/.test(networkType) ? 'cellular' : 'unknown',
    isConnected: typeof connected === 'boolean' ? connected : networkType === 'none' ? false : networkType === 'unknown' ? null : true,
    ...(connected !== false && (networkType === '2g' || networkType === '3g') ? { slowConnection: true } : {}),
  });
  let stopNetwork: (() => void) | undefined;
  const network = createNetworkSubscription(async listener => {
    active();
    if (!taro.onNetworkStatusChange || !taro.offNetworkStatusChange || !taro.getNetworkType) throw new MizarError('UNSUPPORTED', 'Taro network events require on/offNetworkStatusChange and getNetworkType');
    let stopped = false; let revision = 0;
    const changed = (value: { networkType: string; isConnected: boolean }) => {
      if (stopped || disposed) return;
      revision++; listener(normalizeNetwork(value.networkType, value.isConnected));
    };
    const stop = () => { if (stopped) return; stopped = true; if (stopNetwork === stop) stopNetwork = undefined; taro.offNetworkStatusChange!(changed); };
    stopNetwork = stop;
    try {
      taro.onNetworkStatusChange(changed);
      const before = revision;
      const initial = await taro.getNetworkType({});
      // An event observed after the read began is newer than a delayed snapshot.
      if (!stopped && !disposed && before === revision) listener(normalizeNetwork(initial.networkType));
      if (stopped || disposed) { stop(); active(); }
      return stop;
    } catch (error) { stop(); return failure(error, 'onNetworkStatusChange'); }
  });
  // Do not confuse a mini-program's own authorization panel with OS settings
  // for its host. Taro may export placeholder methods that the client lacks.
  const alipayHost = isAlipayRuntime(taro) ? (taro as TaroRuntime & { miniGlobal?: {
    canIUse?(name: string): boolean;
    openSetting?(options: { success(): void; fail(error: unknown): void }): void;
  } }).miniGlobal : undefined;
  const miniSettingsAvailable = () => {
    try {
      if (isAlipayRuntime(taro)) return typeof alipayHost?.openSetting === 'function' && alipayHost.canIUse?.('openSetting') !== false;
      return typeof taro.openSetting === 'function' && taro.canIUse?.('openSetting') === true;
    } catch { return false; }
  };
  const supported: Partial<Record<SystemOperation, boolean>> = {
    getHostAppInfo: typeof taro.getAccountInfoSync === 'function',
    getHapticCapabilities: true,
    vibrateShort: feedbackAvailable('vibrateShort'), vibrateLong: feedbackAvailable('vibrateLong'),
    selectionFeedback: false, notificationFeedback: false,
    getScreenBrightness: feedbackAvailable('getScreenBrightness'), setScreenBrightness:false, restoreScreenBrightness:false,
    // Taro exports stubs for absent APIs. Require the platform's declaration.
    openURL: false, composeEmail: false, composeSMS: false, setKeepScreenOn: false,
    makePhoneCall: typeof taro.makePhoneCall === 'function' && taro.canIUse?.('makePhoneCall') === true,
    getBatteryInfo: typeof taro.getBatteryInfo === 'function' && taro.canIUse?.('getBatteryInfo') === true,
    openSystemSettings: typeof taro.openAppAuthorizeSetting === 'function' && taro.canIUse?.('openAppAuthorizeSetting') === true || typeof taro.openSystemBluetoothSetting === 'function' && taro.canIUse?.('openSystemBluetoothSetting') === true,
    ...transfers.supported,
    ...location.capabilities,
    getDeviceInfo: !!taro.getDeviceInfo, getSystemInfo: !!taro.getDeviceInfo && !!getWindowInfo,
    getNetworkType: !!taro.getNetworkType, getClipboardData: !!taro.getClipboardData,
    setClipboardData: typeof taro.setClipboardData === 'function' && (isAlipayRuntime(taro) || taro.canIUse?.('setClipboardData') !== false),
    onNetworkStatusChange: !!taro.onNetworkStatusChange && !!taro.offNetworkStatusChange && !!taro.getNetworkType,
    getPermissionCapabilities: true, checkPermission: permissions.checkAvailable(), requestPermission: permissions.requestAvailable(),
    openAppSettings: typeof taro.openAppAuthorizeSetting === 'function' && taro.canIUse?.('openAppAuthorizeSetting') === true,
    openMiniProgramSettings: miniSettingsAvailable(),
    chooseMedia: !!taro.chooseMedia && ownedFiles.supported, scanCode: !!taro.scanCode, previewImage: !!taro.previewImage, releaseMedia: ownedFiles.supported,
    chooseFile: typeof taro.chooseMessageFile === 'function' && taro.canIUse?.('chooseMessageFile') === true && ownedFiles.supported,
    hideKeyboard: !!taro.hideKeyboard, getKeyboardInfo: keyboard.queryAvailable(),
  };
  const run = async <T>(operation: SystemOperation, work: () => T | Promise<T>): Promise<T> => {
    active(); if (!supported[operation]) throw new MizarError('UNSUPPORTED', `${operation} is unavailable in this Taro runtime`, { operation });
    try { return await work(); } catch (error) { return failure(error, operation); }
  };
  const device = (): DeviceInfo => { const value = taro.getDeviceInfo!(); return { brand: text(value.brand), model: text(value.model), platform: text(value.platform), systemVersion: text(value.system) }; };
  const unlink = async (id: string) => {
    if (!managed.has(id)) return;
    released.add(id); if (held.has(id)) return;
    const pending = releases.get(id); if (pending) return pending;
    const filePath = managed.get(id)?.path; if (!filePath) return;
    // Some mini-program pickers reuse the same temporary path across selections.
    // Removing one id must not delete bytes still owned/leased by another id.
    if ((pathOwners.get(filePath)?.size ?? 0) > 1) { forgetFile(id); return; }
    if (!ownedFiles.owns(filePath)) throw new MizarError('MEDIA_ERROR', 'Owned file path is not tracked by this runtime');
    deletingPaths.add(filePath);
    const task = ownedFiles.remove(filePath);
    releases.set(id, task);
    try { await task; forgetFile(id); } finally { releases.delete(id); deletingPaths.delete(filePath); }
  };
  const discard = async (paths: string[]) => {
      for (const filePath of new Set(paths)) {
        if (pathOwners.has(filePath) || deletingPaths.has(filePath)) continue;
        await ownedFiles.remove(filePath);
      }
  };
  const capture = createTaroCapture(taro, {
    async register(file, check) {
      const path = await ownedFiles.copy(file.path, file.size, undefined, check);
      try { check(); return ownedFiles.commit(path, () => registerFile({ ...file, path, id: `taro-media-${owner}-${++sequence}` })); }
      catch (error) { await ownedFiles.remove(path).catch(() => {}); throw error; }
    },
    async release(ids) { for (const id of ids) await unlink(id); },
    discard,
  });
  const filePicker = createTaroFilePicker(taro, {
    async register(file, check) {
      // 微信临时路径可能没有后缀，上传文件名则取自受管副本。
      const path = await ownedFiles.copy(file.path, file.size, undefined, check, /\.pdf$/i.test(file.name ?? '') ? 'pdf' : undefined);
      try { check(); return ownedFiles.commit(path, () => registerFile({ ...file, path, id: `taro-file-${owner}-${++sequence}` })); }
      catch (error) { await ownedFiles.remove(path).catch(() => {}); throw error; }
    },
    async release(ids) {
      // Attempt every owned file even if one unlink fails; failed records remain
      // in the existing registry for retry/dispose rather than being forgotten.
      const results = await Promise.all(ids.map(id => unlink(id).then(value => ({status:'fulfilled' as const,value}), reason => ({status:'rejected' as const,reason}))));
      const failed = results.find(result => result.status === 'rejected');
      if (failed?.status === 'rejected') throw failed.reason;
    },
  });
  const images = createTaroImages(taro, {
    acquire, discard, supported: ownedFiles.supported,
    temporary: ownedFiles.temporary,
    reserve,
    unreserve(token) { if (!ownedFiles.retains(token)) reservations.delete(token); },
    async register(file, token, check) {
      // 上传文件名取自路径，使用已校验的 Canvas 输出格式，不依赖临时路径后缀。
      const suffix = file.mimeType === 'image/jpeg' ? 'jpg' : file.mimeType === 'image/png' ? 'png' : undefined;
      const path = await ownedFiles.copy(file.path, file.size, token, check, suffix);
      try { check(); return ownedFiles.commit(path, () => registerFile({ ...file, path, id: `taro-image-${owner}-${++sequence}` } as ManagedImage)); }
      catch (error) { await ownedFiles.remove(path).catch(() => {}); throw error; }
    },
    async release(ids) { for (const id of ids) await unlink(id); },
  });
  Object.assign(supported, images.supported);
  const faces = createTaroFaceDetector(taro, { acquire, temporary: ownedFiles.temporary, discard });
  supported.detectFaces = faces.available();
  const cameras = createTaroCameraViews(taro, {
    async register(file, check) {
      const path = await ownedFiles.copy(file.path, file.size, undefined, check);
      try { check(); return ownedFiles.commit(path, () => registerFile({ ...file, path, id: `taro-camera-${owner}-${++sequence}` } as ManagedMedia)); }
      catch (error) { await ownedFiles.remove(path).catch(() => {}); throw error; }
    },
    async release(ids) { for (const id of ids) await unlink(id); },
    resize(fileId, limits) { return images.compressImage({ fileId, ...limits, format: 'jpeg' }); },
  }, { faceAvailable: faces.available });
  const sandbox = createTaroSandboxFiles(taro);
  const videoPlayer = createTaroVideoPlayer(taro, { acquire });
  const documentShare = createTaroDocumentShare(taro, { acquire, active });
  const audio = createTaroAudioPort(taro as unknown as TaroAudioRuntime, {
    supported: ownedFiles.supported, acquire, release: unlink,
    async register(source, size, check) {
      const path = await ownedFiles.copy(source, size, undefined, check);
      try { check(); return ownedFiles.commit(path, () => registerFile({ id: `taro-audio-${owner}-${++sequence}`, path, size })); }
      catch (error) { await ownedFiles.remove(path).catch(() => {}); throw error; }
    },
    size: source => new Promise((resolveSize, reject) => { const fs = taro.getFileSystemManager?.(); if (fs?.getFileInfo) fs.getFileInfo({ filePath: source, success: value => resolveSize(value.size), fail: reject }); else if (fs?.stat) fs.stat({ path: source, recursive: false, success: value => resolveSize(value.stats.size), fail: reject }); else reject(new MizarError('UNSUPPORTED', 'Recorder files require real size metadata')); }),
  });
  Object.assign(supported, sandbox.supported);
  return {
    audio, videoPlayer,
    openDocument: input => documentShare.openDocument!(input),
    share: input => documentShare.share!(input),
    documentShareCapabilities: documentShare.capabilities,
    managedReadAvailable() { try { const fs = taro.getFileSystemManager?.(); return !disposed && typeof fs?.open === 'function' && typeof fs.read === 'function' && typeof fs.close === 'function'; } catch { return false; } },
    managedWriteAvailable() { try { const fs = taro.getFileSystemManager?.(); return !disposed && ownedFiles.supported && typeof fs?.writeFile === 'function' && (typeof fs.getFileInfo === 'function' || typeof fs.stat === 'function'); } catch { return false; } },
    async writeManagedFile(input: { data: string; encoding: 'base64' }) {
      active(); const { data, size } = managedFileWriteInput(input);
      const fs = taro.getFileSystemManager?.();
      if (!ownedFiles.supported || typeof fs?.writeFile !== 'function' || (typeof fs.getFileInfo !== 'function' && typeof fs.stat !== 'function')) throw new MizarError('UNSUPPORTED', 'Owned byte registration requires private write/stat/unlink support');
      if (managedWrites >= 4) throw new MizarError('RESOURCE_EXHAUSTED', 'Owned byte writers are busy');
      managedWrites++; let path: string | undefined;
      try {
        path = await ownedFiles.temporary(sandboxDecodeBytes(data), 'bin', active);
        await ownedFiles.verifySize(path, size, active); active();
        const target = path;
        return ownedFiles.commit(target, () => registerFile({ id: `taro-file-${owner}-${++sequence}`, path: target, size }));
      } catch (error) {
        if (path) await ownedFiles.remove(path).catch(() => {});
        if (error instanceof MizarError) throw error;
        const detail = String((error as { errMsg?: string; message?: string })?.errMsg ?? (error as Error)?.message ?? '');
        throw new MizarError(/maximum size|storage.*limit|no space|quota|ENOSPC|disk.*full/i.test(detail) ? 'RESOURCE_EXHAUSTED' : /permission|denied/i.test(detail) ? 'PERMISSION_DENIED' : 'MEDIA_ERROR', 'Owned byte registration did not complete');
      } finally { managedWrites--; }
    },
    createSvgaAudioFiles: () => createTaroSvgaAudioFiles(ownedFiles, active, () => {
      active(); audioPins++; let held = true;
      return () => { if (!held) return; held = false; audioPins--; };
    }),
    createCameraView: viewId => cameras.createView(viewId),
    cameraAvailable: cameras.available,
    detectFaces: faces.detectFaces,
    async readManagedFile(options: { fileId: string; maxBytes: number; purpose?: 'svga' }) {
      active();
      const fs = taro.getFileSystemManager?.();
      if (!fs?.open || !fs?.read || !fs?.close) throw new MizarError('UNSUPPORTED', 'Bounded managed-file reads require open/read/close');
      if (!validManagedReadBudget(options)) throw new MizarError('INVALID_ARGUMENT', 'Invalid managed-file read');
      for (const close of [...managedReaders.values()]) await close(); active();
      const lease = acquire(options.fileId); let descriptor: string | undefined, close: (() => Promise<void>) | undefined;
      try {
        if (lease.file.size > options.maxBytes) throw new MizarError('RESOURCE_EXHAUSTED', 'Managed input exceeds its byte budget');
        descriptor = await new Promise<string>((resolve, reject) => fs.open({ filePath: lease.file.path, flag: 'r', success: value => resolve(value.fd), fail: reject }));
        let closing: Promise<void> | undefined; const owned = descriptor;
        close = () => closing ??= new Promise<void>((resolve, reject) => fs.close({ fd: owned, success: () => resolve(), fail: reject })).then(() => { managedReaders.delete(owned); lease.release(); }).catch(error => { managedReaders.set(owned, close!); throw error; }).finally(() => { closing = undefined; });
        const buffer = new ArrayBuffer(lease.file.size + 1);
        const read = await new Promise<number>((resolve, reject) => fs.read({ fd: descriptor!, arrayBuffer: buffer, position: 0, length: buffer.byteLength, success: value => { const count = Number(value.bytesRead); if (Number.isInteger(count) && count >= 0 && count <= buffer.byteLength) resolve(count); else reject(new MizarError('MEDIA_ERROR', 'Invalid managed byte read count')); }, fail: reject }));
        active(); if (read > options.maxBytes) throw new MizarError('RESOURCE_EXHAUSTED', 'Managed input exceeds its byte budget');
        if (read !== lease.file.size) throw new MizarError('MEDIA_ERROR', 'Managed file changed during reading');
        return { base64: svgaBase64(new Uint8Array(buffer, 0, read)), size: read };
      } finally { if (close) await close(); else lease.release(); }
    },
    capabilities: Object.fromEntries(systemOperations.map(operation => [operation, !!supported[operation]])) as Record<SystemOperation, boolean>,
    ...sandbox.methods,
    getHapticCapabilities: (input?:unknown) => run('getHapticCapabilities',()=>{
      validateFeedbackNoArgs(input);const shortTypes=hapticTypes();
      return{platform:taroHostPlatform(taro),vibrateShort:shortTypes.length>0,vibrateLong:feedbackAvailable('vibrateLong'),shortTypes,intensityControl:shortTypes.some(type=>type!=='medium'),hardware:null,selectionFeedback:false,notificationFeedback:false,notificationTypes:[]};
    }),
    vibrateShort: input => {
      const {type}=validateVibrateShort(input);
      return run('vibrateShort',async()=>{
        if(!hapticTypes().includes(type))throw new MizarError('UNSUPPORTED','Requested haptic type is unavailable in this mini-program');
        const result=await taro.vibrateShort!(type==='medium'?{}:{type});active();
        if(!isAlipayRuntime(taro)&&(!result||typeof result.errMsg!=='string'||!/^vibrateShort:ok(?:\s|$)/.test(result.errMsg)))throw new MizarError('SYSTEM_ERROR','Mini-program did not acknowledge the short vibration request');
      });
    },
    vibrateLong: (input?:unknown) => {
      validateFeedbackNoArgs(input);return run('vibrateLong',async()=>{
        const result=await taro.vibrateLong!({});active();
        if(!isAlipayRuntime(taro)&&(!result||typeof result.errMsg!=='string'||!/^vibrateLong:ok(?:\s|$)/.test(result.errMsg)))throw new MizarError('SYSTEM_ERROR','Mini-program did not acknowledge the long vibration request');
      });
    },
    selectionFeedback: (input?:unknown) => { validateFeedbackNoArgs(input); return run('selectionFeedback', () => { throw new MizarError('UNSUPPORTED', 'Mini-program impact vibration is not semantic selection feedback'); }); },
    notificationFeedback: input => { validateNotificationFeedback(input); return run('notificationFeedback', () => { throw new MizarError('UNSUPPORTED', 'Mini-program impact vibration is not semantic notification feedback'); }); },
    getScreenBrightness: (input?:unknown) => {
      validateFeedbackNoArgs(input);return run('getScreenBrightness',async()=>{
        const result=await taro.getScreenBrightness!({});active();
        if(typeof result?.value!=='number'||!Number.isFinite(result.value)||result.value<0||result.value>1)throw new MizarError('SYSTEM_ERROR','Invalid screen brightness readback');
        // OS configuration snapshot, not measured emitted light or real-time auto brightness.
        return{value:result.value,scope:'screen' as const,mode:'system' as const};
      });
    },
    setScreenBrightness: input => {validateScreenBrightness(input);return run('setScreenBrightness',()=>{throw new MizarError('UNSUPPORTED','Mini-program brightness overrides cannot safely preserve external owners');});},
    restoreScreenBrightness: (input?:unknown) => {validateFeedbackNoArgs(input);return run('restoreScreenBrightness',()=>{throw new MizarError('UNSUPPORTED','Mini-program brightness overrides cannot safely preserve external owners');});},
    getHostAppInfo: () => run('getHostAppInfo', () => {
      const result = taro.getAccountInfoSync!();
      if (!result?.miniProgram || typeof result.miniProgram !== 'object') throw new MizarError('SYSTEM_ERROR', 'Mini-program account information is unavailable');
      return { platform: taroHostPlatform(taro), appId: text(result.miniProgram.appId), appName: null,
        appVersion: text(result.miniProgram.version), appVersionCode: null };
    }),
    getDeviceInfo: () => run('getDeviceInfo', device),
    getKeyboardInfo: () => run('getKeyboardInfo', () => keyboard.getKeyboardInfo()),
    subscribeKeyboard: publish => keyboard.subscribeKeyboard(publish),
    keyboardCapabilities: () => keyboard.capabilities(),
    hideKeyboard: () => run('hideKeyboard', async () => { await taro.hideKeyboard!({}); }),
    openURL: options => run('openURL', () => { validateOpenURL(options); throw new MizarError('UNSUPPORTED', 'Mini-programs cannot open arbitrary external URLs or App Schemes'); }),
    composeEmail: options => run('composeEmail', () => { validateComposeEmail(options); throw new MizarError('UNSUPPORTED', 'Mini-programs cannot open a system email composer'); }),
    setKeepScreenOn: options => run('setKeepScreenOn', () => { validateKeepScreenOn(options); throw new MizarError('UNSUPPORTED', 'The mini-program global screen flag cannot safely preserve external owners'); }),
    makePhoneCall: options => run('makePhoneCall', async () => { await taro.makePhoneCall!(validatePhoneCall(options)); return { opened: true }; }),
    getBatteryInfo: () => run('getBatteryInfo', async () => {
      const value = await taro.getBatteryInfo!({});
      return { level: typeof value?.level === 'number' && Number.isFinite(value.level) && value.level >= 0 && value.level <= 100 ? value.level / 100 : null, isCharging: typeof value?.isCharging === 'boolean' ? value.isCharging : null };
    }),
    openSystemSettings: options => run('openSystemSettings', async () => {
      const { section } = validateSystemSettings(options);
      if (section === 'app' && typeof taro.openAppAuthorizeSetting === 'function' && taro.canIUse?.('openAppAuthorizeSetting') === true) await taro.openAppAuthorizeSetting({});
      else if (section === 'bluetooth' && typeof taro.openSystemBluetoothSetting === 'function' && taro.canIUse?.('openSystemBluetoothSetting') === true) await taro.openSystemBluetoothSetting({});
      else throw new MizarError('UNSUPPORTED', `The mini-program cannot open system settings section ${section}`);
      return { opened: true, section };
    }),
    getSystemInfo: () => run('getSystemInfo', () => ({ ...device(), ...getWindowInfo!(), language: text(taro.getAppBaseInfo?.().language) })),
    getNetworkType: () => run('getNetworkType', async () => normalizeNetwork((await taro.getNetworkType!({})).networkType)),
    onNetworkStatusChange: listener => run('onNetworkStatusChange', () => network.subscribe(listener)),
    getLocation: options => location.getLocation(options),
    watchLocation: (listener, options) => location.watchLocation(listener, options),
    downloadFile: options => transfers.downloadFile(options),
    uploadFile: options => transfers.uploadFile(options),
    releaseFiles: options => run('releaseFiles', async () => { for (const id of options.ids) await unlink(id); await ownedFiles.retryCleanup(); }),
    setClipboardData: ({ data }) => run('setClipboardData', async () => {
      const result = await taro.setClipboardData!({ data });
      active();
      if (isAlipayRuntime(taro)) return;
      if (typeof result?.errMsg === 'string' && result.errMsg.startsWith('setClipboardData:fail')) failure(result, 'setClipboardData');
      if (typeof result?.errMsg !== 'string' || !/^setClipboardData:ok(?:\s|$)/.test(result.errMsg)) {
        throw new MizarError('SYSTEM_ERROR', 'Mini-program did not acknowledge the clipboard write', { operation: 'setClipboardData' });
      }
    }),
    getClipboardData: () => run('getClipboardData', async () => ({ data: (await taro.getClipboardData!({})).data })),
    getPermissionCapabilities: () => run('getPermissionCapabilities', () => permissions.getPermissionCapabilities()),
    checkPermission: options => run('checkPermission', () => permissions.checkPermission(options)),
    requestPermission: options => run('requestPermission', () => permissions.requestPermission(options)),
    openAppSettings: () => run('openAppSettings', async () => { await taro.openAppAuthorizeSetting!({}); }),
    openMiniProgramSettings: () => run('openMiniProgramSettings', async () => {
      if (alipayHost) {
        await new Promise<void>((resolve, reject) => alipayHost.openSetting!({ success: () => resolve(), fail: reject }));
      } else {
        await taro.openSetting!({});
      }
    }),
    chooseMedia: options => run('chooseMedia', () => capture.chooseMedia(options)),
    chooseFile: options => run('chooseFile', () => filePicker.chooseFile(options)),
    scanCode: options => run('scanCode', () => capture.scanCode(options)),
    getImageInfo: options => images.getImageInfo(options),
    getImageCompositionCapabilities: () => images.getImageCompositionCapabilities(),
    compositionCapabilitiesAvailable: () => !disposed && images.supported.getImageCompositionCapabilities,
    composeImage: options => images.composeImage(options),
    scanImage: options => images.scanImage(options),
    saveImageToPhotosAlbum: options => images.saveImageToPhotosAlbum(options),
    compressImage: options => images.compressImage(options),
    cropImage: options => images.cropImage(options),
    previewImage: options => run('previewImage', async () => {
      // Official success is not a close acknowledgement. Bound pins by the
      // shared resource quota and release them only at runtime disposal.
      const added: string[] = [];
      try {
        for (const [id, file] of managed) if (options.urls.includes(file.path) && !previewPins.has(id)) { const lease = acquire(id); previewPins.set(id, lease.release); added.push(id); }
        await taro.previewImage!({ urls: options.urls, current: options.urls[options.current ?? 0], showmenu: true });
      } catch (error) { for (const id of added) { previewPins.get(id)?.(); previewPins.delete(id); } throw error; }
    }),
    releaseMedia: options => run('releaseMedia', async () => { for (const id of options.ids) await unlink(id); await ownedFiles.retryCleanup(); }),
    dispose() { if (disposed) return; disposed = true; videoPlayer.dispose(); audio.dispose(); documentShare.dispose(); permissions.dispose(); for (const close of managedReaders.values()) void close().catch(() => {}); faces.dispose(); cameras.dispose(); sandbox.dispose(); capture.dispose(); filePicker.dispose(); images.dispose(); transfers.dispose(); location.dispose(); network.dispose(); stopNetwork?.(); keyboard.dispose(); for (const release of previewPins.values()) release(); previewPins.clear(); for (const id of managed.keys()) void unlink(id).catch(() => { /* Keep failed deletions tracked; private user-data files do not auto-expire. */ }); ownedFiles.dispose(); void ownedFiles.retryCleanup().catch(() => {}); },
  };
}
