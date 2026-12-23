import type { SystemPreferencesSnapshot } from './system-preferences.ts';
export function validateSystemPreferences(input: unknown): SystemPreferencesSnapshot;
export function systemPreferencesKey(value: SystemPreferencesSnapshot): string;
export function systemPreferencesInput(action: string, input: unknown): { subscriptionId?: string };
