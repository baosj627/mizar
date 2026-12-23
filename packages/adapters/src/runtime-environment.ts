/** Startup identity injected by the installed native host before the bundle runs. */
export interface HostRuntimeOwner { appId: string; environment: string }
declare const lynx: { __globalProps?: { mizarRuntimeOwner?: unknown } } | undefined;

export function getHostRuntimeOwner(): Readonly<HostRuntimeOwner> | null {
  const host = typeof lynx === 'undefined' ? undefined : lynx;
  const value = host?.__globalProps?.mizarRuntimeOwner as Partial<HostRuntimeOwner> | undefined;
  if (!value || typeof value !== 'object' || Array.isArray(value)
      || typeof value.appId !== 'string' || !value.appId || value.appId.length > 256
      || typeof value.environment !== 'string' || !value.environment || value.environment.length > 64) return null;
  return Object.freeze({ appId: value.appId, environment: value.environment });
}
