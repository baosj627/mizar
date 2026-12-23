import { MizarError } from './errors.ts';
import { sandboxFields, sandboxUtf8Size } from './sandbox-files.mjs';
export interface WifiLocalOptions { ssid: string; security: 'open' | 'wpa2-personal'; passphrase?: string; timeout?: number; signal?: AbortSignal }
export interface NormalizedWifiLocalOptions extends WifiLocalOptions { requestId: string; timeout: number }
/** Shared strict input leaf; optional targets never import native socket/context implementation. */
export function snapshotWifiLocalOptions(value: WifiLocalOptions): Omit<NormalizedWifiLocalOptions, 'requestId'> {
  const fail=()=>new MizarError('INVALID_ARGUMENT','Invalid app-local Wi-Fi options');let raw:Record<string,unknown>;
  try{raw=sandboxFields(value,['ssid','security','passphrase','timeout','signal']);if(typeof raw.ssid!=='string'||!raw.ssid||sandboxUtf8Size(raw.ssid)>32||/[\x00-\x1f\x7f-\x9f\u2028\u2029]/.test(raw.ssid))throw fail();}catch{throw fail();}
  if(!['open','wpa2-personal'].includes(String(raw.security))||raw.security==='open'&&Object.prototype.hasOwnProperty.call(raw,'passphrase')||raw.security==='wpa2-personal'&&(typeof raw.passphrase!=='string'||!/^[\x20-\x7e]{8,63}$/.test(raw.passphrase)))throw fail();
  const timeout=raw.timeout??120000;if(!Number.isInteger(timeout)||Number(timeout)<1||Number(timeout)>300000)throw fail();
  const signal=raw.signal as AbortSignal|undefined;if(signal!==undefined&&(!signal||typeof signal.aborted!=='boolean'||typeof signal.addEventListener!=='function'||typeof signal.removeEventListener!=='function'))throw fail();
  return Object.freeze({ssid:raw.ssid as string,security:raw.security as 'open'|'wpa2-personal',...(raw.passphrase===undefined?{}:{passphrase:raw.passphrase as string}),timeout:timeout as number,...(signal?{signal}:{})});
}
