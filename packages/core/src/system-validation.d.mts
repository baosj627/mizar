import type { OpenURLOptions, MakePhoneCallOptions, ComposeEmailOptions, ComposeSMSOptions, OpenSystemSettingsOptions, KeepScreenOnOptions } from './types.ts';
export function validateComposeSMS(options: unknown): ComposeSMSOptions;
export function validateOpenURL(options: unknown): OpenURLOptions;
export function validatePhoneCall(options: unknown): MakePhoneCallOptions;
export function validateComposeEmail(options: unknown): ComposeEmailOptions;
export function composeEmailURI(options: unknown): string;
export function validateSystemSettings(options: unknown): OpenSystemSettingsOptions;
export function validateKeepScreenOn(options: unknown): KeepScreenOnOptions;
export const permissionNames: readonly import('./types.ts').PermissionName[];
