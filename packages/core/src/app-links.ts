import { MizarError } from './errors.ts';
import { sandboxFields } from './sandbox-files.mjs';
import type { AppEnterAPI, AppEnterSnapshot } from './app-enter.ts';
import { validateAppEnter } from './app-enter-validation.mjs';
export interface AppLinkFilter { schemes?: readonly string[]; httpsHosts?: readonly string[]; pathPrefix?: string }
export interface IncomingAppLink { kind: 'launch' | 'reenter'; source: 'android-activity' | 'ios-scene' | 'harmony-ability'; url: string; scheme: string; host: string; path: string; sequence: number; timestamp: number; trusted: false }
export interface AppLinkCapabilities { incoming: boolean; coldStart: boolean; warmStart: boolean; requiresOSRegistration: true; domainVerification: 'application-managed' }
export const appLinkOperations = ['getAppLinkCapabilities', 'getLaunchLink', 'onAppLink'] as const;
function filter(input: AppLinkFilter): AppLinkFilter {
  const raw = sandboxFields(input, ['schemes', 'httpsHosts', 'pathPrefix']);
  const list = (value: unknown, expression: RegExp, maxLength:number): readonly string[] => {
    if (value === undefined) return [];
    if (!Array.isArray(value) || value.length > 16) throw new MizarError('INVALID_ARGUMENT', 'App link filters use exact schemes and hosts, never wildcards');
    const output:string[]=[];for(let index=0;index<value.length;index++){const item=Object.getOwnPropertyDescriptor(value,String(index))?.value;if(typeof item!=='string'||item.length>maxLength||!expression.test(item))throw new MizarError('INVALID_ARGUMENT','App link filters use exact schemes and hosts, never wildcards');output.push(item.toLowerCase());}
    return Object.freeze([...new Set(output)]);
  };
  const schemes = list(raw.schemes, /^[a-z][a-z0-9+.-]{1,63}$/i,64), httpsHosts = list(raw.httpsHosts, /^(?:[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?\.)+[a-z]{2,63}$/i,253);
  if (schemes.some(value => ['http', 'https', 'javascript', 'data', 'file', 'content', 'about', 'intent'].includes(value)) || !schemes.length && !httpsHosts.length) throw new MizarError('INVALID_ARGUMENT', 'Choose custom application schemes or exact HTTPS hosts');
  const pathPrefix = raw.pathPrefix ?? '/';
  if (typeof pathPrefix !== 'string' || pathPrefix.length > 1024 || !pathPrefix.startsWith('/') || /[?#\u0000-\u0020\u007f-\u009f\\]/.test(pathPrefix)) throw new MizarError('INVALID_ARGUMENT', 'Invalid app link path prefix');
  return { schemes, httpsHosts, pathPrefix };
}
export function matchAppLink(entry: AppEnterSnapshot, options: AppLinkFilter): IncomingAppLink | null {
  try { entry=validateAppEnter(entry); } catch { return null; }
  if (!['android-activity', 'ios-scene', 'harmony-ability'].includes(entry.source) || !entry.url || entry.url.length > 8192 || /[\u0000-\u0020\u007f-\u009f\\]/.test(entry.url)) return null;
  const match = /^([a-z][a-z0-9+.-]*):\/\/([a-z0-9.-]*)(\/[^?#]*)?(?:[?#].*)?$/i.exec(entry.url);
  if (!match) return null;
  const scheme = match[1]!.toLowerCase(), host = match[2]!.toLowerCase(), path = match[3] || '/';
  // Do not let malformed escapes, encoded separators/controls or traversal be
  // mistaken for a literal allowed native route. Query data remains untrusted.
  let decoded:string;try{decoded=decodeURIComponent(path);}catch{return null;}
  if(/[\u0000-\u0020\u007f-\u009f\\?#%]/.test(decoded)||/%(?:2f|5c)/i.test(path)||decoded.split('/').some(part=>part==='.'||part==='..'))return null;
  if (scheme === 'https' ? !options.httpsHosts?.includes(host) : !options.schemes?.includes(scheme)) return null;
  if (!path.startsWith(options.pathPrefix || '/')) return null;
  return Object.freeze({ kind: entry.kind, source: entry.source as IncomingAppLink['source'], url: entry.url, scheme, host, path, sequence: entry.sequence, timestamp: entry.timestamp, trusted: false });
}
/** Incoming URL is untrusted input, not a command. Never auto-navigate or upload it. */
export function createAppLinkAPI(entry: AppEnterAPI, declared: () => boolean, assertActive: () => void) {
  return {
    async getAppLinkCapabilities(): Promise<AppLinkCapabilities> { assertActive();let available=true;try{await entry.getEnterOptions();}catch(error){if(error instanceof MizarError&&error.code==='UNSUPPORTED')available=false;else throw error;} assertActive(); const incoming = available&&declared(); return { incoming, coldStart: incoming, warmStart: incoming, requiresOSRegistration: true, domainVerification: 'application-managed' }; },
    async getLaunchLink(input: AppLinkFilter): Promise<IncomingAppLink | null> { assertActive(); const options = filter(input), launch = await entry.getLaunchOptions(); assertActive(); if (!declared()) throw new MizarError('UNSUPPORTED', 'Incoming native links are not declared'); return matchAppLink(launch, options); },
    async onAppLink(input: AppLinkFilter, listener: (value: IncomingAppLink) => void | Promise<void>): Promise<() => void> { assertActive(); const options = filter(input); if (typeof listener !== 'function') throw new MizarError('INVALID_ARGUMENT', 'An app link listener is required'); await entry.getEnterOptions(); assertActive(); if (!declared()) throw new MizarError('UNSUPPORTED', 'Incoming native links are not declared'); return entry.onAppEnter(value => { const link = matchAppLink(value, options); if (link) return listener(link); }); },
  };
}
export type AppLinkAPI = ReturnType<typeof createAppLinkAPI>;
