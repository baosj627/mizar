import type { AppEnterSnapshot } from './app-enter.ts';
export function validateAppEnter(value: unknown): AppEnterSnapshot;
export function copyAppEnter(value: AppEnterSnapshot): AppEnterSnapshot;
export function appEnterKey(value: AppEnterSnapshot): string;
export function appEnterInput(action: string, input: unknown): { subscriptionId?: string };
export function projectAppEnterParameters(value: unknown): Pick<AppEnterSnapshot, 'parameters' | 'parametersComplete'>;
