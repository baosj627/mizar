import type { VideoPlayerPort } from '../../core/src/video-player.ts';
export function createWebVideoPlayer(browser: any, resources: { acquire(id: string): { file: Blob; release(): void } }, options?: { getCameraRoot?(): unknown }): VideoPlayerPort & { dispose(): void };
export function installWebVideoElement(browser: any): void;
