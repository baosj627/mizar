// Taro-only current native protocol has no actual provider.
// Exact facade, input validation and owner retirement; no OS calls/permissions.
import { MizarError, normalizeMizarError } from '../../packages/core/src/errors.ts';
import { sandboxFields } from '../../packages/core/src/sandbox-files.mjs';
export type MemoryWarningSource = 'android-component-callbacks' | 'ios-uikit' | 'harmony-ability';
export type MemoryWarningLevel = 'moderate' | 'low' | 'critical';
export interface MemoryWarning { source: MemoryWarningSource; level: MemoryWarningLevel | null; rawLevel: number | null; sequence: number; timestamp: number }
export interface MemoryWarningCapabilities { subscribe: boolean; source: MemoryWarningSource | null }
export type MemoryWarningUnsubscribe = () => Promise<void>;
/** Private root-wrapper capture. Not an extra public business argument. */
export interface CapturedMemoryWarning { deadline: number; signal?: AbortSignal }
export interface MemoryWarningPort {
  getMemoryWarningCapabilities?(): Promise<MemoryWarningCapabilities> | MemoryWarningCapabilities;
  subscribeMemoryWarning?(publish: (value: MemoryWarning) => void): Promise<MemoryWarningUnsubscribe> | MemoryWarningUnsubscribe;
}
const sources = ['android-component-callbacks', 'ios-uikit', 'harmony-ability'];
function fields(value: unknown, allowed: string[], count: number): Record<string, unknown> {
  try { const raw = sandboxFields(value, allowed); if (Object.keys(raw).length !== count) throw new Error(); return raw; }
  catch { throw new MizarError('SYSTEM_ERROR', 'Invalid memory-warning receipt'); }
}
export function validateMemoryWarningCapabilities(value: unknown): MemoryWarningCapabilities {
  const raw = fields(value, ['subscribe', 'source'], 2);
  if (typeof raw.subscribe !== 'boolean' || (raw.subscribe ? typeof raw.source !== 'string' || !sources.includes(raw.source) : raw.source !== null)) throw new MizarError('SYSTEM_ERROR', 'Unknown memory-warning source');
  return Object.freeze({ subscribe: raw.subscribe, source: raw.source as MemoryWarningSource | null });
}
export function validateMemoryWarning(value: unknown): MemoryWarning {
  const raw = fields(value, ['source', 'level', 'rawLevel', 'sequence', 'timestamp'], 5);
  if (typeof raw.source !== 'string' || !sources.includes(raw.source) || !Number.isSafeInteger(raw.sequence) || (raw.sequence as number) < 1 || !Number.isSafeInteger(raw.timestamp) || (raw.timestamp as number) < 0) throw new MizarError('SYSTEM_ERROR', 'Invalid memory-warning identity');
  let expected: MemoryWarningLevel | null = null;
  if (raw.source === 'ios-uikit') { if (raw.rawLevel !== null) throw new MizarError('SYSTEM_ERROR', 'UIKit does not report a trim level'); }
  else if (raw.source === 'android-component-callbacks') {
    if (raw.rawLevel !== null) {
      if (typeof raw.rawLevel !== 'number' || !Number.isSafeInteger(raw.rawLevel) || raw.rawLevel < 5 || raw.rawLevel >= 20) throw new MizarError('SYSTEM_ERROR', 'Background transitions are not memory warnings');
      expected = raw.rawLevel >= 15 ? 'critical' : raw.rawLevel >= 10 ? 'low' : 'moderate';
    }
  } else {
    if (raw.rawLevel !== 0 && raw.rawLevel !== 1 && raw.rawLevel !== 2) throw new MizarError('SYSTEM_ERROR', 'Unknown Ability memory level');
    expected = raw.rawLevel === 2 ? 'critical' : raw.rawLevel === 1 ? 'low' : 'moderate';
  }
  if (raw.level !== expected) throw new MizarError('SYSTEM_ERROR', 'Memory warning level does not match its real source');
  return Object.freeze({ source: raw.source as MemoryWarningSource, level: expected, rawLevel: raw.rawLevel as number | null, sequence: raw.sequence as number, timestamp: raw.timestamp as number });
}
type Consumer = { active: boolean; waiting: boolean; failure?: MizarError; listener: (value: MemoryWarning) => void | Promise<void>; cancel(error: MizarError): void; check(): boolean; cleanup(): void };
type Event = { value: MemoryWarning; recipients: Consumer[] };
type Session = { entries: Set<Consumer>; ready: Promise<void>; stop?: MemoryWarningUnsubscribe; closing?: Promise<void>; failure?: MizarError; started: boolean; dead: boolean; acknowledged: boolean; publishing: boolean; queue: Event[]; sequence: number; source?: MemoryWarningSource };
/** A warning is an event, not a replayable snapshot. Logical disposal must not
 * repay the original asynchronous registration/OS observer retirement slot. */
export function createMemoryWarningAPI(_port: MemoryWarningPort | undefined) {
  let disposed=false;const active=()=>{if(disposed)throw new MizarError('CANCELLED','Memory-warning owner retired');};
  return {async getMemoryWarningCapabilities():Promise<MemoryWarningCapabilities>{active();return {subscribe:false,source:null};},
    async onMemoryWarning(listener:(value:MemoryWarning)=>void|Promise<void>,captured?:CapturedMemoryWarning):Promise<MemoryWarningUnsubscribe>{active();if(typeof listener!=='function')throw new MizarError('INVALID_ARGUMENT','Memory-warning listener must be a function');
      if(captured!==undefined){let raw:Record<string,unknown>;try{raw=sandboxFields(captured,['deadline','signal']);if(typeof raw.deadline!=='number'||!Number.isSafeInteger(raw.deadline)||raw.deadline<0)throw 0;const signal=raw.signal as AbortSignal|undefined;if(signal!==undefined&&(!signal||typeof signal!=='object'||typeof signal.aborted!=='boolean'||typeof signal.addEventListener!=='function'||typeof signal.removeEventListener!=='function'))throw 0;}catch{throw new MizarError('INVALID_ARGUMENT','Invalid captured memory-warning boundary');}if((raw.signal as AbortSignal|undefined)?.aborted)throw new MizarError('CANCELLED','Memory-warning startup aborted');if(Date.now()>=Number(raw.deadline))throw new MizarError('TIMEOUT','Memory-warning startup expired');}
      throw new MizarError('UNSUPPORTED','This native memory-warning protocol has no mini-program provider');},
    async dispose():Promise<void>{disposed=true;}};
}

