export const hash: (fd: number, size: number) => Promise<string | undefined>;
export const transform: (op: number, inputs: string[], target: string, limit: number) => Promise<number | undefined>;
export const prefix: (state: ArrayBuffer, data: ArrayBuffer, length: number) => boolean;
