import { MizarError } from '../../packages/core/src/errors.ts';
// Build aliases replace complete private implementations. No platform objects,
// threads, subscriptions, encoders or SDK imports are created by these boundaries.
const fail = () => { throw new MizarError('UNSUPPORTED', 'This capability is not included in this build'); };
const reject = async () => fail();
const dispose = () => {};
const unavailable = () => false;
const prepare = async () => {};
const audioCapabilities = () => ({ playback: false, recording: false, recorderPause: false, interruption: false, routeChange: false, foregroundOnly: true });
export function createLynxAudioPort() { return { available: unavailable, prepare, capabilities: audioCapabilities, create: reject, command: reject, close: reject, subscribe: () => dispose, dispose }; }
export const createTaroAudioPort = createLynxAudioPort;
export function createWebAudioRuntime() { return { operations: [], invoke: reject, dispose }; }
export const audioRoutingNativeOperations = [];
const routingCapabilities = () => ({ source: null, inputQuery: false, inputSelection: false, routeEvents: false, interruptionEnd: false, foregroundOnly: true, selectionScope: null });
export function createLynxAudioRouting() { return { available: unavailable, prepare, getCapabilitiesSnapshot: routingCapabilities, getAudioRoutingCapabilities: async () => routingCapabilities(), getAudioInputDevices: reject, setAudioInput: reject, subscribeAudioRouting: reject, dispose }; }
export function createLynxVideoPlayer() { return { available: unavailable, embeddedAvailable: unavailable, embeddedFullscreenAvailable: unavailable, prepare, createVideoPlayer: reject, controlVideoPlayer: reject, closeVideoPlayer: reject, dispose }; }
export const createWebVideoPlayer = createLynxVideoPlayer;
export const createTaroVideoPlayer = createLynxVideoPlayer;
export function createLynxVideoProcessing() { return { prepare, capabilities: () => ({ getVideoInfo: false, getVideoThumbnail: false, compressVideo: false }), getVideoInfo: reject, getVideoThumbnail: reject, compressVideo: reject, dispose }; }
export const cameraControlOperations = [];
export const cameraOperations = [];
export function createLynxCameraViews() { return { available: unavailable, createView: fail, dispose }; }
export const createTaroCameraViews = createLynxCameraViews;
export function installWebCameraElement() {}
export function createWebCameraRuntime() { return { supported: false, start: reject, stop: reject, takePhoto: reject, invoke: reject, dispose }; }
export function createLynxImagePixels() { return { capabilities: () => ({ getImagePixelCapabilities: false, readImagePixels: false, writeImagePixels: false }), getImagePixelCapabilities: reject, readImagePixels: reject, writeImagePixels: reject, dispose }; }
export function createLynxNativeTasks() { return { available: unavailable, executeDatabase: reject, getDatabaseVersion: reject, migrateDatabase: reject, closeDatabase: reject, runNativeTask: reject, getNativeTaskStats: reject, dispose }; }
export function createTaroFaceDetector() { return { available: unavailable, detectFaces: reject, dispose }; }
export const taroQrDecoderAvailable = unavailable;
export const loadTaroQrDecoder = reject;
