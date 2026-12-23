import type { ImageOperation } from '../../core/src/image-processing.ts';
export function acquireImageTaskLease(owner: object): { release(): void };
export function createImageTaskRuntime(owner: object, work: (operation: ImageOperation, input: any, check: () => void) => Promise<any>, release: (value: any) => unknown): { run(operation: ImageOperation, input: any): Promise<any>; cancel(id: string): void; dispose(): void };
