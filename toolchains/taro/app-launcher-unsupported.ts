// Taro-only current native protocol has no actual provider.
// Exact facade, input validation and owner retirement; no OS calls/permissions.
import { MizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
import type { MizarAdapter, MizarErrorCode } from '../../packages/core/src/types.ts';
/** Build authoring only. Native hosts read a verified packaged table, never a JS/remote replacement. */
export interface AppLauncherTarget { key: string; android?: { packageName: string; url?: string }; ios?: { url: string }; harmony?: { url: string } | { bundleName: string; abilityName: string } }
export type AppLauncherSource = 'android-app-launcher' | 'ios-app-launcher' | 'harmony-app-launcher';
export interface AppLauncherCapabilities { configured: boolean; targets: { key: string; canQuery: boolean; canLaunch: boolean }[]; source: AppLauncherSource }
export interface AppOpenAvailability { target: string; available: boolean | null; reason: 'handler' | 'no-handler' | 'query-unavailable' | 'not-configured'; source: AppLauncherSource }
export interface AppLauncherAPI {
  getAppLauncherCapabilities(): Promise<AppLauncherCapabilities>;
  canOpenApp(options: { target: string }): Promise<AppOpenAvailability>;
  /** OS request acceptance only; not target-app business completion. */
  launchApp(options: { target: string }): Promise<{ target: string; accepted: true; source: AppLauncherSource }>;
}
export interface AppLauncherPort { getAppLauncherCapabilities?(): Promise<unknown>; canOpenApp?(options: { target: string }): Promise<unknown>; launchApp?(options: { target: string }): Promise<unknown> }
export const appLauncherOperations = ['getAppLauncherCapabilities', 'canOpenApp', 'launchApp'] as const;
function fields(value: unknown, keys: string[], code: MizarErrorCode) { try { return sandboxFields(value, keys); } catch { throw new MizarError(code, 'Invalid configured app-launcher fields'); } }
function key(value: unknown, code: MizarErrorCode): string { if (typeof value !== 'string' || !/^[A-Za-z][A-Za-z0-9_.-]{0,63}$/.test(value)) throw new MizarError(code, 'A compiled app target key is required'); return value; }
function source(value: unknown): AppLauncherSource { if (typeof value !== 'string' || !['android-app-launcher', 'ios-app-launcher', 'harmony-app-launcher'].includes(value)) throw new MizarError('SYSTEM_ERROR', 'Invalid configured app-launcher OS source'); return value as AppLauncherSource; }
export function validateAppLauncherCapabilities(value: unknown): AppLauncherCapabilities {
  const raw = fields(value, ['configured', 'targets', 'source'], 'SYSTEM_ERROR');
  if (typeof raw.configured !== 'boolean' || !Array.isArray(raw.targets) || raw.targets.length > 16) throw new MizarError('SYSTEM_ERROR', 'Invalid bounded app-launcher declaration');
  const targets: AppLauncherCapabilities['targets'] = [];
  for (let index = 0; index < raw.targets.length; index++) { const descriptor = Object.getOwnPropertyDescriptor(raw.targets, String(index)); const item = fields(descriptor && 'value' in descriptor ? descriptor.value : undefined, ['key', 'canQuery', 'canLaunch'], 'SYSTEM_ERROR');
    const targetKey = key(item.key, 'SYSTEM_ERROR'); if (typeof item.canQuery !== 'boolean' || typeof item.canLaunch !== 'boolean' || targets.some(item => item.key === targetKey)) throw new MizarError('SYSTEM_ERROR', 'Invalid or duplicate app-launcher target'); targets.push({ key: targetKey, canQuery: item.canQuery, canLaunch: item.canLaunch }); }
  if (!raw.configured && targets.some(item => item.canQuery || item.canLaunch)) throw new MizarError('SYSTEM_ERROR', 'Unconfigured app targets cannot claim launch/query support');
  return { configured: raw.configured, targets, source: source(raw.source) };
}
export function validateAppOpenAvailability(value: unknown, target: string): AppOpenAvailability {
  const raw = fields(value, ['target', 'available', 'reason', 'source'], 'SYSTEM_ERROR');
  if (raw.target !== target || !(raw.available === true && raw.reason === 'handler' || raw.available === false && raw.reason === 'no-handler' || raw.available === null && typeof raw.reason === 'string' && ['query-unavailable', 'not-configured'].includes(raw.reason))) throw new MizarError('SYSTEM_ERROR', 'App query did not preserve visibility uncertainty or target identity');
  return { target, available: raw.available as boolean | null, reason: raw.reason as AppOpenAvailability['reason'], source: source(raw.source) };
}
export function validateAppLaunch(value: unknown, target: string) { const raw = fields(value, ['target', 'accepted', 'source'], 'SYSTEM_ERROR'); if (raw.target !== target || raw.accepted !== true) throw new MizarError('SYSTEM_ERROR', 'The OS did not confirm this configured app launch'); return { target, accepted: true as const, source: source(raw.source) }; }
type Runner = <T>(operation: string, code: MizarErrorCode, work: () => T | Promise<T>) => Promise<T>;
export function createAppLauncherAPI(_adapter:MizarAdapter|undefined,run:Runner,assertActive:()=>void):AppLauncherAPI{
  const unavailable=()=>{assertActive();throw new MizarError('UNSUPPORTED','This target has no configured native app launcher');};
  return {getAppLauncherCapabilities:()=>run('getAppLauncherCapabilities','SYSTEM_ERROR',unavailable),
    async canOpenApp(input){assertActive();key(fields(input,['target'],'INVALID_ARGUMENT').target,'INVALID_ARGUMENT');return run('canOpenApp','SYSTEM_ERROR',unavailable);},
    async launchApp(input){assertActive();key(fields(input,['target'],'INVALID_ARGUMENT').target,'INVALID_ARGUMENT');return run('launchApp','SYSTEM_ERROR',unavailable);}};
}

