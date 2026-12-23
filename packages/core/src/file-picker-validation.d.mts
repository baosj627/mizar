import type { ChooseFileOptions, ChooseFileResult } from './types.ts';
export type NormalizedChooseFileOptions = ChooseFileOptions & { count: number; maxBytes: number; timeout: number };
export function chooseFileOptions(options?: ChooseFileOptions): NormalizedChooseFileOptions;
export function chooseFileResult(value: unknown, options: NormalizedChooseFileOptions): ChooseFileResult;
export function filePickerIds(value: unknown): string[];
