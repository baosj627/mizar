// Self-contained H5 boundary: copied as the disabled private media entry file.
// It deliberately has no SDK imports and creates no browser media resources.
const reject = async () => { throw Object.assign(new Error('Capability is disabled in this build'), { code: 'UNSUPPORTED' }); };
const dispose = () => {};
export function createWebAudioRuntime() { return { operations: [], invoke: reject, dispose }; }
export function createWebVideoPlayer() { return { available: () => false, createVideoPlayer: reject, controlVideoPlayer: reject, closeVideoPlayer: reject, dispose }; }
export function installWebCameraElement() {}
export function createWebCameraRuntime() { return { supported: false, start: reject, stop: reject, takePhoto: reject, invoke: reject, dispose }; }
