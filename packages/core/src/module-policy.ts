import catalog from '../modules.json' with { type: 'json' };
import { MizarError } from './errors.ts';
import type { Mizar, MizarAdapter, MizarCapabilities } from './types.ts';
import { chooseMediaOptions } from './capture.ts';
import { unavailableAudioRoutingCapabilities } from './audio-routing.ts';

export type MizarModuleName = keyof typeof catalog;
export type MizarModuleFlags = Readonly<Record<MizarModuleName, boolean>>;
declare const __MIZAR_MODULES__: MizarModuleFlags | undefined;
const names = Object.keys(catalog) as MizarModuleName[];
const asynchronous = new Set(['detectFaces', 'chooseLocation', 'openLocation', 'createMapContext', 'executeDatabase', 'getDatabaseVersion', 'migrateDatabase', 'closeDatabase', 'runNativeTask', 'hashManagedFile', 'transformManagedFile', 'getNativeTaskStats', 'getAudioInputDevices', 'setAudioInput', 'onAudioRoutingChange', 'createVideoContext', 'getVideoInfo', 'getVideoThumbnail', 'compressVideo', 'scanCode', 'scanImage', 'compressImage', 'cropImage', 'composeImage', 'renderSignature', 'getImagePixelCapabilities', 'readImagePixels', 'writeImagePixels', 'createImageEditorContext']);

/** Bootstrap may further restrict a packaged module, never add a compiled-out implementation. */
export function runtimeModuleFlags(restrictions?: Partial<MizarModuleFlags>): MizarModuleFlags {
  const bundled = typeof __MIZAR_MODULES__ === 'undefined' ? undefined : __MIZAR_MODULES__;
  for (const input of [bundled, restrictions]) {
    if (input === undefined) continue;
    if (!input || typeof input !== 'object' || Array.isArray(input) || ![Object.prototype, null].includes(Object.getPrototypeOf(input))) throw new MizarError('INVALID_ARGUMENT', 'Invalid Mizar module flags');
    for (const key of Reflect.ownKeys(input)) {
      const descriptor = Object.getOwnPropertyDescriptor(input, key);
      if (!names.includes(key as MizarModuleName) || !descriptor || !('value' in descriptor) || typeof descriptor.value !== 'boolean') throw new MizarError('INVALID_ARGUMENT', 'Unknown or non-boolean Mizar module flag');
    }
  }
  const owns = (input: object, name: string) => Object.prototype.hasOwnProperty.call(input, name);
  const enabled = (input: Partial<MizarModuleFlags> | undefined, name: MizarModuleName) => !input || (!owns(input, name) || input[name] !== false)
    && !(name === 'database' && !owns(input, 'database') && owns(input, 'nativeTasks') && input.nativeTasks === false);
  return Object.freeze(Object.fromEntries(names.map(name => [name, enabled(bundled, name) && enabled(restrictions, name)])) as Record<MizarModuleName, boolean>);
}
function allFalse(value: unknown): unknown {
  if (typeof value === 'boolean') return false;
  if (Array.isArray(value)) return value.map(allFalse);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, item]) => [key, allFalse(item)]));
  return value;
}

/** Shared envelopes (limits, formats and foreground-only constraints) remain valid. */
function restrictCapabilities<T extends object>(input: T, flags: MizarModuleFlags): T {
  const fields = { ...input } as Record<string, unknown>;
  if (fields.operations) fields.operations = { ...fields.operations as object };
  if (fields.features) fields.features = { ...fields.features as object };
  for (const name of names) {
    if (flags[name]) continue;
    const declaration = catalog[name];
    for (const field of declaration.capabilities) if (field in fields) fields[field] = allFalse(fields[field]);
    for (const method of declaration.methods) if (fields.operations && method in (fields.operations as object)) (fields.operations as Record<string, boolean>)[method] = false;
    if ('features' in declaration) for (const feature of declaration.features) if (fields.features) (fields.features as Record<string, boolean>)[feature] = false;
  }
  if (!flags.audio && fields.audio) fields.audio = { ...fields.audio as object, foregroundOnly: true };
  if (fields.capture) {
    const capture = { ...fields.capture as object } as Record<string, unknown>;
    if (!flags.camera) Object.assign(capture, { photo: false, video: false, embeddedPreview: false });
    if (!flags.scan) capture.scan = false;
    fields.capture = capture;
  }
  if (!flags.imageProcessing && fields.canvasContext) fields.canvasContext = allFalse(fields.canvasContext);
  return fields as T;
}

/** Restrict ports before contexts are constructed: internal calls must not bypass mz policy. */
export function moduleAdapter(adapter: MizarAdapter | undefined, flags: MizarModuleFlags): MizarAdapter | undefined {
  if (!adapter || names.every(name => flags[name])) return adapter;
  // Keep the original receiver, including class adapters with private fields.
  // A prototype child would call inherited methods/accessors with the wrong this.
  const restricted = Object.create(null) as MizarAdapter;
  const copied = new Set<PropertyKey>();
  for (let owner: object | null = adapter; owner && owner !== Object.prototype; owner = Object.getPrototypeOf(owner)) {
    for (const key of Reflect.ownKeys(owner)) {
      if (key === 'constructor' || copied.has(key)) continue;
      copied.add(key);
      const descriptor = Object.getOwnPropertyDescriptor(owner, key)!;
      const bind = (value: unknown) => typeof value === 'function' ? value.bind(adapter) : value;
      Object.defineProperty(restricted, key, 'value' in descriptor
        ? { value: bind(descriptor.value), configurable: true, enumerable: descriptor.enumerable, writable: true }
        : { get: () => bind(descriptor.get?.call(adapter)), configurable: true, enumerable: descriptor.enumerable });
    }
  }
  const mutable = restricted as unknown as Record<string, unknown>;
  const hide = (name: string) => Object.defineProperty(mutable, name, { value: undefined, configurable: true, enumerable: true });
  const replace = (name: string, value: unknown) => Object.defineProperty(mutable, name, { value, configurable: true, enumerable: true });
  for (const name of names) if (!flags[name]) for (const method of catalog[name].methods) hide(method);
  if (!flags.audio) { hide('audio'); hide('audioRouting'); }
  if (!flags.videoPlayer) hide('videoPlayer');
  if (!flags.videoProcessing) hide('videoProcessing');
  if (!flags.imageProcessing) hide('filterImagePixels');
  if (!flags.camera) {
    hide('createCameraView');
    if (adapter.chooseMedia) replace('chooseMedia', async (input: Parameters<NonNullable<MizarAdapter['chooseMedia']>>[0]) => {
      const options = chooseMediaOptions(input);
      if (options.sourceType.includes('camera')) throw new MizarError('UNSUPPORTED', 'Camera capture is disabled in this build', { operation: 'chooseMedia' });
      return adapter.chooseMedia!(options);
    });
  }
  if (adapter.getCapabilities) replace('getCapabilities', () => restrictCapabilities(adapter.getCapabilities!(), flags));
  if (!flags.imageProcessing && adapter.getImageCompositionCapabilities) replace('getImageCompositionCapabilities', async () => {
    const caps = await adapter.getImageCompositionCapabilities!();
    return { ...allFalse(caps) as object, measureText: (caps as { measureText?: boolean }).measureText === true };
  });
  return restricted;
}

/** Keep the stable mz facade, with typed failures instead of missing functions or fake support. */
export function installModulePolicy(api: Mizar, flags: MizarModuleFlags, assertActive: () => void): void {
  const disabledMethods = new Set<string>();
  const mutable = api as unknown as Record<string, unknown>;
  for (const name of names) {
    if (flags[name]) continue;
    const declaration = catalog[name];
    for (const method of declaration.methods) {
      disabledMethods.add(method);
      const fail = () => { assertActive(); throw new MizarError('UNSUPPORTED', `${method} requires the disabled ${name} module; enable it in mizar.modules.json and rebuild`, { operation: method }); };
      mutable[method] = asynchronous.has(method) ? async () => fail() : fail;
    }
  }
  const originalQuery = api.canIUse.bind(api);
  api.canIUse = query => { assertActive(); return typeof query === 'string' && !disabledMethods.has(query.split('.')[0]) && originalQuery(query); };
  const originalCapabilities = api.getCapabilities.bind(api);
  api.getCapabilities = () => {
    const capabilities = originalCapabilities();
    return { ...restrictCapabilities(capabilities, flags), modules: { ...flags } } as MizarCapabilities;
  };
  if (!flags.map) {
    const read = api.getMapCapabilities.bind(api);
    api.getMapCapabilities = () => { assertActive(); return allFalse(read()) as ReturnType<Mizar['getMapCapabilities']>; };
  }
  if (!flags.audio) api.getAudioRoutingCapabilities = async () => { assertActive(); return unavailableAudioRoutingCapabilities(); };
}
