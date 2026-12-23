import type { AppUpdateResult, CheckAppUpdateOptions } from './types.ts';
export const UPDATE_MANIFEST_BYTES: number;
export function parseUpdateVersion(value: unknown): { numbers: string[]; prerelease: string[] };
export function compareUpdateVersions(left: string, right: string): number;
export function checkAppUpdateOptions(input: unknown): Required<Pick<CheckAppUpdateOptions, 'url' | 'timeout'>> & Pick<CheckAppUpdateOptions, 'currentVersion' | 'signal'>;
export function appUpdateManifest(input: unknown, appId: string, environment: string, currentVersion: string): AppUpdateResult;
